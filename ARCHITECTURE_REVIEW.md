# Voiceflow 1.0 - Comprehensive Architecture Review

**Date:** March 9, 2026  
**Version:** 1.0.0  
**Purpose:** Complete technical analysis for feature integration and system scaling

---

## Executive Summary

Your Voice AI system is a **production-grade conversational pipeline** built around real-time voice streaming, stateful session management, and intelligent LLM inference. The architecture elegantly separates concerns into distinct layers (WebSocket transport, voice processing, LLM orchestration, and persistence), enabling reliable hand-offs between STT → LLM → TTS components.

**Key Strengths:**
- Modular service-based architecture with clear separation of concerns
- Redis-backed session state with graceful in-memory fallback
- Streaming-first approach to minimize latency (both LLM and TTS)
- Comprehensive error handling and escalation logic
- Multi-mode agent system (general, information retrieval, hybrid)

---

## 1. STATE MANAGEMENT

### Overview
Your session state is **Redis-first with in-memory fallback**, providing distributed persistence for production deployments while remaining functional in development environments.

### State Storage Architecture

#### 1.1 Redis Configuration
**File:** [config/index.js](config/index.js)  
**Settings:**
```javascript
REDIS_URL: 'redis://localhost:6379'
REDIS_SESSION_TTL_SECONDS: 3600  // Sessions auto-expire after 1 hour
```

#### 1.2 Session Data Structure
**File:** [server/services/redis.js](server/services/redis.js)  
**Dual-mode persistence:**
- **Redis (primary):** Key format `session:{callId}` stored with 1-hour TTL
- **In-memory fallback:** JavaScript `Map()` used when Redis unavailable
- **Key-Value Pattern:** Each session serialized as JSON with auto-timestamp

#### 1.3 Session State Schema
**File:** [server/services/conversationManager.js](server/services/conversationManager.js#L11-L26)

```javascript
{
  callId: string,
  createdAt: ISO timestamp,
  updatedAt: ISO timestamp,
  channel: 'web' | 'websocket' | 'phone',
  callerId: string | null,
  language: string,
  
  // Conversation context (max 20 turns)
  history: [{
    role: 'user' | 'assistant' | 'tool',
    content: string,
    timestamp: ISO,
    intent?: string,
    metadata?: object
  }],
  
  currentIntent: string | null,        // Last detected intent
  slots: { [key]: value },             // Collected data (name, email, account_id, etc.)
  failureCount: number,                // STT/intent failures (resets on success)
  toolResults: Array,                  // Last tool execution outputs
  isEscalated: boolean,                // Human escalation status
  resolution: 'resolved' | 'escalated' | 'abandoned' | null,
  turnCount: number,                   // Total turns in session
  profileId: string                    // Configuration profile reference
}
```

### State Lifecycle

1. **Creation** → `getOrCreateSession(callId, metadata)`
   - Called on WebSocket `start` message
   - Initializes fresh session in Redis with TTL

2. **Updates** → `updateState(callId, updates)` / `addTurn(callId, role, content, metadata)`
   - Incremental updates after each LLM turn
   - History bounded to last 20 turns (configurable `MAX_HISTORY_TURNS`)
   - Auto-updates `updatedAt` timestamp

3. **Closure** → `closeSession(callId, resolution)`
   - Called on call end or abandonment
   - Triggers analytics logging
   - Session remains in Redis until TTL expiry

### Data Flow
```
Client WebSocket → Session stored in Redis
                ↓
         On each turn: Read current state, add turn, update state
                ↓
         Intent detector references history
         LLM receives formatted history from state
                ↓
         Tool results appended to state.toolResults
                ↓
         Call end: Final metrics logged, session TTL countdown begins
```

---

## 2. INFERENCE LOGIC

### Overview
Your LLM inference pipeline is **multi-stage**, combining intent detection, context retrieval, and streaming completion with optional tool-calling support.

### 2.1 Core LLM Integration
**File:** [server/services/openai.js](server/services/openai.js)

**API Implementation:**
- **Model:** GPT-4o (primary) with GPT-4o-mini fallback
- **Configuration:**
  ```javascript
  model: 'gpt-4o'
  temperature: 0.5
  max_tokens: 300
  ```

**Two Modes:**

#### Mode A: Non-Streaming `chat()`
- Traditional request/response
- Blocks until completion token received
- Used for JSON-mode responses (intent detection)

#### Mode B: Streaming `chatStream()`
- Progressive token delivery via generator
- Callbacks: `onContent(delta)` and `onToolCall(calls)`
- **Real-time TTS:** Sentences streamed to ElevenLabs as soon as punctuation detected
- **First-token latency tracked** separately for performance monitoring

### 2.2 Message Formatting Pipeline
**File:** [server/services/promptEngine.js](server/services/promptEngine.js)

**`buildConversationPrompt()` constructs the full message array:**

```
System Message (context-aware)
    ↓
History (up to 8 recent turns, filtered to user/assistant only)
    ↓
Intent Metadata (injected as system context)
    ↓
Knowledge Base Context (if mode = 'ir' or 'hybrid')
    ↓
Current User Turn
    ↓
Optional: Tool Results (if tools called in previous turn)
```

**Message Structure:**
```javascript
[
  { role: 'system', content: buildSystemContent({ intentResult, kbContext, ... }) },
  { role: 'user', content: 'past user turn 1' },
  { role: 'assistant', content: 'past assistant response 1' },
  { role: 'user', content: 'past user turn 2' },
  { role: 'assistant', content: 'past assistant response 2' },
  // ... up to 8 turns (MAX_HISTORY = 20, but only 8 sent to LLM)
  { role: 'user', content: 'current user transcript' },
  // Optional if tools were used:
  { role: 'tool', tool_call_id: '...', content: '{"status": "..."}' }
]
```

### 2.3 Intent Detection
**File:** [server/services/intentDetector.js](server/services/intentDetector.js)

**Separate LLM Call (non-streaming):**
- Runs **in parallel with history retrieval** during pipeline startup
- Uses JSON mode for structured output
- Input: Current transcript + last 3 history turns

**Intent Classifications:**
```javascript
'greeting', 'question', 'task_request', 'complaint', 
'escalation', 'goodbye', 'unknown'
```

**Output:**
```javascript
{
  intent: string,
  confidence: 0.0-1.0,
  entities: { entity_name: value },
  sentiment: 'positive' | 'neutral' | 'negative' | 'frustrated',
  requiresEscalation: boolean,
  summary: string,
  isLowConfidence: boolean  // Computed: confidence < 0.7 or intent === 'unknown'
}
```

### 2.4 System Prompt Strategy
**Files:** [server/prompts/system.js](server/prompts/system.js), [server/services/sessionConfig.js](server/services/sessionConfig.js)

**Three Operating Modes:**

1. **General Mode** (default)
   - Base system prompt from `SYSTEM_PROMPT` constant
   - Persona: Agent name + role + company context
   - Constraints: Concise voice output, no markdown, natural conversational tone

2. **IR Mode** (Information Retrieval)
   - Neutral, factual instruction set (no personality)
   - Knowledge base context injected inline
   - Strict: "Answer only from provided context"

3. **Hybrid Mode** (User Personality + KB)
   - User's custom system prompt (from sessionConfig)
   - Knowledge base context as authoritative primary source
   - Falls back to general knowledge if KB empty

**System Prompt Components (General/Hybrid):**
```
- Persona (name, role, company)
- Voice constraints (1-3 sentences, no markdown, natural speech)
- Response rules (acknowledge → answer, ask 1 question at a time)
- Escalation triggers (frustrated after 2 failures, explicit request)
- Voice format guidelines (no URLs, lists via email, short pauses)
```

### 2.5 Knowledge Base Integration
**File:** [server/services/knowledgeBase.js](server/services/knowledgeBase.js)

**Query Flow:**
1. After intent detection, if mode = 'ir' or 'hybrid':
2. Call `queryKB(profileId, transcript)` with user text
3. Retrieval returns relevant document snippets
4. Context injected into system message

**Error Handling:** KB query failures logged but non-fatal — pipeline continues with empty context

### 2.6 Tool Calling
**Files:** [server/tools/schemas.js](server/tools/schemas.js), [server/tools/orchestrator.js](server/tools/orchestrator.js)

**If `config.features.toolCalling = true`:**
- Tool schemas passed to OpenAI in chat request
- LLM can emit tool calls in response
- Tools executed in parallel, results formatted as `tool` role messages
- Next LLM call includes tool results for synthesis

**Available Tools:**
- `check_order_status`
- `book_appointment`
- `lookup_customer`
- `search_knowledge_base`
- `send_sms`
- `escalate_to_human`

### 2.7 Inference Pipeline Diagram

```
User Audio/Text Input
    ↓
┌─────────────────────────────────┐
│  1. STT (if audio mode)         │  Deepgram transcription
│     + confidence check          │  Fallback on low confidence
└──────────────┬──────────────────┘
               ↓
        Save user turn to history
               ↓
┌──────────────────────────────────────┐
│  2. Parallel:                        │
│     - Intent detection (JSON call)   │  Separate non-streaming LLM
│     - History retrieval              │  Last 8 turns + context
│     - KB query (if ir/hybrid mode)   │
└──────────────┬──────────────────────┘
               ↓
      Check escalation conditions
      (low confidence OR frustration)
               ↓
┌──────────────────────────────────────┐
│  3. Build Conversation Prompt        │  System + history + current turn
│     - Select system prompt           │
│     - Inject intent metadata         │
│     - Add KB context                 │
│     - Add tool results (if any)      │
└──────────────┬──────────────────────┘
               ↓
┌──────────────────────────────────────┐
│  4. LLM Streaming Call               │  Streaming completions
│     - onContent: buffer text         │  + tool call handling
│     - onToolCall: collect tool refs  │
└──────────────┬──────────────────────┘
               ↓
        Full response accumulated
               ↓
┌──────────────────────────────────────┐
│  5. If Tool Calls Present:           │
│     - Parse tool arguments           │
│     - Execute in parallel            │
│     - Retry failed tools once        │
│     - Check for escalation           │
└──────────────┬──────────────────────┘
               ↓
        Format tool results as messages
               ↓
┌──────────────────────────────────────┐
│  6. Second LLM Call (if tools used)  │  Synthesis: "Given these results..."
│     Include tool messages in prompt  │
└──────────────┬──────────────────────┘
               ↓
    Truncate response for voice length
    (max 60 words configurable)
               ↓
    Save assistant turn to history
    ↓
    Return to caller
```

---

## 3. VOICE PIPELINE

### Overview
Your voice pipeline implements a **three-stage flow: Speech-to-Text → Language Model → Text-to-Speech**, with optimizations for real-time latency and user interruption handling.

### 3.1 Full Pipeline Entry Point
**File:** [server/voice/pipeline.js](server/voice/pipeline.js)

**Primary Function:** `processVoiceTurn({ callId, audioBuffer, transcript, mode, onAudioChunk, onText })`

**Input Modes:**
- `'audio'` → AudioBuffer → STT → LLM → TTS
- `'text'` → Pre-transcribed text → LLM → TTS (dev/testing)

**Output Channels:**
- `onAudioChunk(buffer)` → Streamed audio chunks (TTS)
- `onText(text)` → Final response text
- Return: `{ transcript, response, intent, sentiment, action, latency_ms }`

---

### 3.2 Stage 1: Speech-to-Text (STT)

**Provider:** Deepgram Nova-2  
**File:** [server/services/deepgram.js](server/services/deepgram.js)

**Configuration:**
```javascript
model: 'nova-2'
language: 'en' (configurable per session)
smart_format: true         // Punctuation + number formatting
punctuate: true
endpointing: 400ms         // Utterance end detection
confidence_threshold: 0.75  // Minimum STT confidence
```

**Function:** `transcribeOnce(audioBuffer)`

**Return:**
```javascript
{
  transcript: string,
  confidence: number (0.0-1.0),
  words: [{
    word: string,
    start: ms,
    end: ms,
    confidence: number
  }]
}
```

**Confidence Check:**
```javascript
if (confidence < 0.75 || !transcript.trim()) {
  // Increment failure counter
  // Fallback recovery: handleSTTFallback()
  // Return synthetic audio to user
}
```

**Error Recovery:**
- First failure: "I didn't catch that. Could you repeat?"
- Second: "I'm having trouble understanding. Please speak clearly."
- Third+: Escalate to human agent

---

### 3.3 Stage 2: Language Model Inference

See **Section 2 (Inference Logic)** for complete details.

**Key Handoff Points:**

**Receive from STT:**
- Transcript string + confidence score
- Audio buffer metadata (duration, sample rate implicit)

**Send to TTS:**
- Response text (truncated to 60 words max for voice)
- Streamed sentence-by-sentence if streaming TTS enabled

**Processing:**
1. Intent detection (parallel with KB query)
2. Escalation check (low confidence or repeated failures)
3. Conversation prompt assembly
4. Streaming LLM call with sentence buffering
5. Tool execution (optional)
6. Final synthesis call or audio chunk dispatch

---

### 3.4 Stage 3: Text-to-Speech (TTS)

**Provider:** ElevenLabs Turbo v2.5  
**File:** [server/services/elevenlabs.js](server/services/elevenlabs.js)

**Configuration:**
```javascript
model: 'eleven_turbo_v2_5'
voice_id: '21m00Tcm4TlvDq8ikWAM' (default)
stability: 0.5
similarity_boost: 0.75
```

**Two Synthesis Modes:**

#### Mode 1: Full Synthesis → `synthesize(text)`
```javascript
// Returns complete audio buffer
const audio = await synthesize("Your order is confirmed.");
// audio: Buffer (PCM audio data)
```

**Used for:**
- Error recovery messages
- Silence timeout fallback
- Short responses

#### Mode 2: Streaming Synthesis → `synthesizeStream(text)`
```javascript
// Yields chunks progressively
for await (const chunk of synthesizeStream(text)) {
  ws.send({ type: 'audio_chunk', data: chunk.toString('base64') });
}
```

**Used for:**
- LLM response streaming (minimum latency)
- Enables playback before response complete

**SSML Injection:**
- Automatic pause injection at punctuation
  ```
  . → 500ms break
  , ; → 200ms break
  — → 300ms break
  ```
- Prosody normalization (rate: medium, pitch: neutral)

---

### 3.5 Real-Time Handoff: LLM → TTS

**File:** [server/voice/pipeline.js](server/voice/pipeline.js#L173-L193)

**Streaming Architecture:**
```javascript
// During LLM streaming, buffer response by sentence
await chatStream(messages, {
  onContent: (delta) => {
    fullResponse += delta;
    sentenceBuffer += delta;
    
    // On sentence boundary (., !, ?):
    if (match = sentenceBuffer.match(/([.!?]\s+)/)) {
      const sentence = sentenceBuffer.substring(0, splitIdx).trim();
      
      // IMMEDIATE: Send sentence to ElevenLabs
      const audio = await synthesize(sentence);
      onAudioChunk(audio);  // → WebSocket sends to client
      
      sentenceBuffer = sentenceBuffer.substring(splitIdx);
    }
  }
});
```

**Latency Benefits:**
- First token from LLM triggers TTS immediately
- User hears response while AI still generating
- No "dead air" while waiting for full completion

**WebSocket Client Receives:**
1. `{ type: 'audio_chunk', data: base64 }` (real-time TTS)
2. `{ type: 'response', text: full_response }` (final text)

---

### 3.6 WebSocket Message Protocol

**File:** [server/app.js](server/app.js#L73-L110)

#### Client → Server

```javascript
// Start session
{ type: 'start', call_id?: string, profile_id?: string, language?: string }

// Send audio chunk (accumulated ~1s of 16kHz PCM)
{ type: 'audio', data: '<base64 encoded audio>' }

// Alternate: Send pre-transcribed text (dev mode)
{ type: 'transcript', text: '<user said this>' }

// User started speaking (barge-in detection)
{ type: 'client_speaking' }

// User interrupted AI (manual barge-in)
{ type: 'barge_in' }

// End call
{ type: 'end' }
```

#### Server → Client

```javascript
// Session initialized, greeting ready
{ type: 'session_ready', call_id: string, greeting: string }

// TTS audio streaming
{ type: 'audio_chunk', data: '<base64 encoded PCM>' }

// AI response complete
{
  type: 'response',
  transcript: string,        // What user said
  text: string,              // What AI said
  intent: string,            // Detected intent
  sentiment: string,         // Detected sentiment
  action: string,            // 'continue' | 'escalate' | 'close' | 'error'
  latency_ms: number
}

// Error occurred
{ type: 'error', message: string }

// Session closed (with final metrics)
{ type: 'closed', metrics: { ... } }
```

---

### 3.7 Barge-In Handling (User Interruption)

**Detection:** [server/voice/optimization.js](server/voice/optimization.js)

**Mechanism:**
- Monitor amplitude of incoming audio during TTS playback
- If amplitude exceeds `BARGE_IN_AMPLITUDE_THRESHOLD` (0.02):
  - Stop current TTS
  - Switch to user audio processing
  - Respond: "No problem, I'm listening."

**WebSocket Flow:**
```
AI: [playing TTS audio]
    ↓
User speaks (client detects via microphone)
    ↓
Client sends: { type: 'barge_in' }
    ↓
Server: isTTSPlaying = false
    ↓
Process new user audio instead
```

---

### 3.8 Silence Timeout (Abandonment Detection)

**File:** [server/app.js](server/app.js#L86-L98)

**Configuration:**
```javascript
SILENCE_TIMEOUT_MS: 5000  // 5 seconds
```

**Logic:**
1. Reset timer on each client event (`client_speaking`, audio, transcript)
2. If timeout fires:
   - Send recovery message: "Are you still there?"
   - Close session if second timeout
3. Handles abandoned calls gracefully

---

### 3.9 Voice Pipeline Error Recovery

**File:** [server/voice/fallback.js](server/voice/fallback.js)

**Three Fallback Scenarios:**

1. **STT Fallback** (low confidence / no transcript)
   ```
   Attempt 1: "I didn't catch that. Could you repeat?"
   Attempt 2: "I'm having trouble. Please speak clearly."
   Attempt 3+: Escalate to human
   ```

2. **Intent Fallback** (low-confidence classification)
   ```
   "I'm not sure what you need. Are you calling about [option A] or [option B]?"
   ```

3. **Tool Fallback** (tool execution error)
   ```
   "I wasn't able to look that up. Let me transfer you to an agent."
   ```

**Failure Counter:**
- Incremented per failure
- Reset after successful LLM turn
- Triggers escalation at `MAX_FALLBACK_ATTEMPTS = 3`

---

### 3.10 Complete Call Flow Diagram

```
CLIENT                          SERVER                          EXTERNAL
  │                               │                                │
  ├──── { start } ─────────────→ getOrCreateSession()            │
  │                          recordProfileId                     │
  │◀─ { session_ready } ──────────┤                              │
  │ + greeting audio              │                              │
  │                               ├────────────────────────────→ ElevenLabs
  │                               │                               (synthesize)
  │◀─ { audio_chunk } ────────────┤                              │
  │   (greeting audio)            │                              │
  │                               │                              │
  ├──── { audio } ───────────────→ Accumulate ~1s PCM            │
  │   (user speech)               │                              │
  │                               ├────────────────────────────→ Deepgram
  │                               │   (transcribeOnce)            (STT)
  │                               │◀──────────────────────────────┤
  │                               │ transcript + confidence      │
  │                               │                              │
  │                               ├─→ detectIntent()             │
  │                               │◀─→ queryKB()                 │
  │                               │ (parallel)                   │
  │                               │                              │
  │                               ├────────────────────────────→ OpenAI
  │                               │   (chatStream)               (LLM)
  │                               │                              │
  │◀─ { audio_chunk } ────────────┤  (per-sentence TTS)         │
  │   (streaming response)        ├────────────────────────────→ ElevenLabs
  │                               │   (synthesizeStream)         (TTS)
  │◀─ { audio_chunk } ───────────┤ ... more chunks ...          │
  │                               │                              │
  │                               │◀─────────────────────────────┤
  │                               │ (LLM completes)              │
  │                               │                              │
  │◀─ { response } ───────────────┤ (full text + intent)        │
  │ (final turn summary)          │                              │
  │                               │ saveToHistory()              │
  │                               │ updateState()                │
  │                               │                              │
  └── [Session continues or closes]                              │
```

---

## 4. INTEGRATION POINTS FOR FUTURE FEATURES

### Extension Hooks

1. **Custom System Prompts** → `sessionConfig.js`
   - Per-profile personality injection

2. **Knowledge Base Retrieval** → `knowledgeBase.js`
   - RAG system pluggable with any vector DB

3. **Tool Handlers** → `tools/handlers/`
   - Add new tool: define schema + handler, register in `TOOL_REGISTRY`

4. **Intent Classifications** → `intentDetector.js`
   - Extend `INTENTS` enum for custom classifications

5. **Voice Provider Swaps** → `services/deepgram.js`, `services/elevenlabs.js`
   - Compatible with OpenAI Whisper, Google Cloud STT, Azure Cognitive Services
   - Compatible with Amazon Polly, Google Cloud TTS, Azure Speech

6. **WebSocket Transports** → `app.js`
   - Protocol supports alternate transport layers (REST polling, gRPC)

---

## 5. CONFIGURATION SUMMARY

**Key Environment Variables** ([config/index.js](config/index.js))

```javascript
// Voice Models
OPENAI_MODEL: 'gpt-4o'
DEEPGRAM_MODEL: 'nova-2'
ELEVENLABS_MODEL: 'eleven_turbo_v2_5'

// Tuning
OPENAI_TEMPERATURE: 0.5
MAX_RESPONSE_WORDS: 60
SILENCE_TIMEOUT_MS: 5000
DEEPGRAM_STT_CONFIDENCE_THRESHOLD: 0.75

// Features (on/off toggles)
features.toolCalling: boolean
features.streamingTTS: boolean
features.redis: boolean
```

---

## 6. RECOMMENDATIONS FOR FEATURE INTEGRATION

### Before Adding New Features

1. ✅ **Profile-scoped configuration** already in place
   - Use `sessionConfig.js` for new agent behaviors
   
2. ✅ **Tool extensibility** ready
   - Add handlers to `tools/handlers/`
   
3. ✅ **State preservation** reliable
   - Session history bounded but comprehensive
   
4. ✅ **Error resilience** multi-layered
   - Fallback handlers for all critical paths

### Recommended Patterns

- **New LLM Features:** Extend system prompts via `sessionConfig` or `.js` prompt constants
- **New Tools:** Implement in `tools/handlers/`, register in `TOOL_REGISTRY`
- **New Intent Types:** Add to `INTENTS` enum, update intent classifier prompt
- **Voice Provider Swaps:** Implement same interface in `services/`
- **Session Hooks:** Add lifecycle methods to `conversationManager.js`

---

## Summary Table

| Component | Technology | Files | Key Functions |
|-----------|-----------|-------|----------------|
| **Session Storage** | Redis + Memory | `redis.js` | `getSession()`, `setSession()` |
| **Conversation State** | JavaScript Map | `conversationManager.js` | `addTurn()`, `getHistory()`, `updateState()` |
| **Intent Detection** | GPT-4o JSON mode | `intentDetector.js` | `detectIntent()` |
| **LLM Inference** | GPT-4o Streaming | `openai.js` | `chatStream()`, `chat()` |
| **Prompt Assembly** | Template composition | `promptEngine.js` | `buildConversationPrompt()` |
| **Speech-to-Text** | Deepgram Nova-2 | `deepgram.js` | `transcribeOnce()` |
| **Text-to-Speech** | ElevenLabs Turbo v2.5 | `elevenlabs.js` | `synthesizeStream()` |
| **Tool Orchestration** | Handler registry | `orchestrator.js` | `executeToolCalls()` |
| **WebSocket Transport** | Express + ws | `app.js` | Message routing |
| **Voice Pipeline** | Orchestrator | `voice/pipeline.js` | `processVoiceTurn()` |

---

**End of Architecture Review**
