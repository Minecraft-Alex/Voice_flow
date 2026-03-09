# 🎙️ Voice AI System

A production-ready Voice AI conversational backend using **GPT-4o**, **Deepgram** (STT), **ElevenLabs** (TTS), and **Redis** for memory — built on **Node.js**, **Express**, and **WebSockets**.

---

## Project Structure

```
voice-ai-system/
├── server/
│   ├── app.js                    # Express + WebSocket entry point
│   ├── routes/
│   │   ├── calls.js              # POST /start-call, POST /end-call
│   │   ├── voice.js              # POST /voice-input, POST /tool-call
│   │   └── analytics.js          # GET /conversation-history, GET /analytics/summary
│   ├── services/
│   │   ├── deepgram.js           # Speech-to-Text (streaming + REST)
│   │   ├── elevenlabs.js         # Text-to-Speech (streaming + SSML)
│   │   ├── openai.js             # LLM chat, streaming, JSON mode, failover
│   │   ├── redis.js              # Session store (Redis + in-memory fallback)
│   │   ├── conversationManager.js# Session CRUD, turn history, slot tracking
│   │   ├── intentDetector.js     # LLM-based intent classification
│   │   └── promptEngine.js       # All prompt builder functions
│   ├── voice/
│   │   ├── pipeline.js           # End-to-end 9-step voice turn orchestrator
│   │   ├── fallback.js           # STT, intent, tool, silence, barge-in fallbacks
│   │   └── optimization.js       # Truncation, SSML, barge-in detection, formatters
│   ├── tools/
│   │   ├── schemas.js            # 6 OpenAI function calling schemas
│   │   ├── orchestrator.js       # Parallel tool execution with retry
│   │   └── handlers/
│   │       ├── orderStatus.js
│   │       ├── bookAppointment.js
│   │       ├── lookupCustomer.js
│   │       ├── searchKnowledgeBase.js
│   │       ├── sendSMS.js
│   │       └── escalateHuman.js
│   ├── prompts/
│   │   ├── system.js             # Master system prompt + factory
│   │   └── library.js            # 40+ voice prompt strings
│   └── utils/
│       ├── logger.js             # Winston structured logger + PII masking
│       └── analytics.js          # JSONL event logging + metrics
├── config/
│   └── index.js                  # Zod env validation + typed config
├── scripts/
│   ├── test-call.js              # End-to-end REST API test (5 steps)
│   └── seed-redis.js             # Seed test session into memory/Redis
├── logs/                         # Auto-created by logger
├── .env.example                  # All environment variables documented
├── package.json
└── README.md
```

---

## Quick Start

### 1. Install dependencies

```bash
cd e:\Voiceflow
npm install
```

### 2. Configure environment

```bash
copy .env.example .env
```

Edit `.env` and fill in your API keys (see below).

### 3. Start the server

```bash
# Development (auto-restart on changes)
npm run dev

# Production
npm start
```

Server starts at: `http://localhost:3000`

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | ✅ | OpenAI API key |
| `DEEPGRAM_API_KEY` | ✅ | Deepgram API key |
| `ELEVENLABS_API_KEY` | ✅ | ElevenLabs API key |
| `ELEVENLABS_VOICE_ID` | ✅ | ElevenLabs voice ID |
| `REDIS_URL` | — | Redis connection URL (defaults to `redis://localhost:6379`) |
| `AGENT_NAME` | — | AI agent name (default: `Aria`) |
| `COMPANY_NAME` | — | Company name in prompts |
| `MAX_RESPONSE_WORDS` | — | Word cap for voice responses (default: `60`) |
| `ENABLE_TOOL_CALLING` | — | Enable/disable LLM tool calls (default: `true`) |
| `ENABLE_REDIS` | — | Use Redis vs in-memory (default: `true`) |

Full list with descriptions in [`.env.example`](./.env.example).

---

## API Reference

### REST Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Health check |
| `POST` | `/start-call` | Create a new call session |
| `POST` | `/end-call` | Close a session + compute metrics |
| `GET` | `/call-status/:callId` | Get current session state |
| `POST` | `/voice-input` | Process a voice/text turn (full pipeline) |
| `POST` | `/tool-call` | Manually invoke a tool |
| `GET` | `/conversation-history/:callId` | Full transcript + metrics |
| `GET` | `/analytics/summary` | Aggregate metrics across all calls |

### WebSocket: `ws://localhost:PORT/ws/call`

**Client → Server:**
```json
{ "type": "start", "call_id": "optional-id", "language": "en" }
{ "type": "transcript", "text": "What is my account balance?" }
{ "type": "audio", "data": "<base64-encoded-PCM>" }
{ "type": "barge_in" }
{ "type": "end" }
```

**Server → Client:**
```json
{ "type": "session_ready", "call_id": "...", "greeting": "Hi there!..." }
{ "type": "response", "text": "...", "intent": "question", "action": "continue", "latency_ms": 920 }
{ "type": "audio_chunk", "data": "<base64-audio>" }
{ "type": "closed", "metrics": { ... } }
{ "type": "error", "message": "..." }
```

---

## Example API Calls

```bash
# 1. Start a call
curl -X POST http://localhost:3000/start-call \
  -H "Content-Type: application/json" \
  -d '{"caller_id": "user-001", "channel": "web"}'

# 2. Send a voice turn (text mode)
curl -X POST http://localhost:3000/voice-input \
  -H "Content-Type: application/json" \
  -d '{"call_id": "<id>", "transcript": "What is my account balance?", "mode": "text"}'

# 3. Manual tool call
curl -X POST http://localhost:3000/tool-call \
  -H "Content-Type: application/json" \
  -d '{"tool_name": "lookup_customer", "arguments": {"identifier_type": "email", "identifier_value": "john@example.com"}}'

# 4. Get conversation history
curl http://localhost:3000/conversation-history/<call_id>

# 5. End call
curl -X POST http://localhost:3000/end-call \
  -H "Content-Type: application/json" \
  -d '{"call_id": "<id>", "resolution": "resolved"}'
```

---

## Run Integration Tests

```bash
# Terminal 1 — start server
npm run dev

# Terminal 2 — run tests (in a new terminal)
node scripts/test-call.js
```

Expected output:
```
🎙️  Voice AI System — Integration Test

── Step 1: POST /start-call ──────────────────────────────────────────
  ✅  Session created: <uuid>
  ✅  Greeting: "Hi there! You've reached..."
── Step 2: Turn 1 ──────────────────────────────────────────────────
  ✅  Response received (870ms)
  ✅  AI Response: "I'd be happy to help..."
  ✅  Intent: question | Sentiment: neutral
...
✅  All tests passed!
```

---

## Available Tools

| Tool | Description |
|---|---|
| `check_order_status` | Look up order by ID or email |
| `book_appointment` | Create a booking with confirmation |
| `lookup_customer` | Retrieve customer profile and account |
| `search_knowledge_base` | Search FAQs, troubleshooting, pricing |
| `send_sms` | Send SMS to customer (Twilio stub) |
| `escalate_to_human` | Transfer call to human agent |

> **Note:** Tool handlers in `server/tools/handlers/` contain mock data. Replace with real API calls for production.

---

## Conversation Analytics

Every turn is logged as JSONL to `logs/call_<callId>.jsonl`:

```json
{"call_id":"abc","event_type":"intent_detected","timestamp":"...","intent":"question","confidence":0.91,"sentiment":"neutral"}
{"call_id":"abc","event_type":"turn_complete","timestamp":"...","total_latency_ms":920,"tool_count":1,"escalated":false}
```

Metrics available via `GET /conversation-history/:callId`:
- Average latency per turn
- Intent breakdown
- STT confidence average
- Escalation status
- Call resolution and duration

---

## Deployment

### Docker (recommended)

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 3000
CMD ["node", "server/app.js"]
```

```bash
docker build -t voice-ai-system .
docker run -p 3000:3000 --env-file .env voice-ai-system
```

### Environment-based scaling

```bash
# Multiple instances behind a load balancer
# Use REDIS_URL to share session state between instances
REDIS_URL=redis://your-redis-cluster:6379

# Increase Node.js memory for high concurrency
NODE_OPTIONS=--max-old-space-size=512
```

### Cloud Deployment

| Platform | Command |
|---|---|
| **Railway** | `railway up` |
| **Render** | Connect GitHub repo, set env vars |
| **AWS ECS** | Push Docker image to ECR, deploy via ECS Fargate |
| **GCP Cloud Run** | `gcloud run deploy` |

> For WebSocket support on managed platforms, ensure the platform supports HTTP/1.1 Upgrade or configure WebSocket sticky sessions.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 20+ (ESM) |
| HTTP Framework | Express 4 |
| WebSockets | `ws` |
| LLM | OpenAI GPT-4o (+ fallback to GPT-4o-mini) |
| STT | Deepgram Nova-2 (streaming + REST) |
| TTS | ElevenLabs Turbo v2.5 (streaming + SSML) |
| Session Memory | Redis 4 (+ in-memory fallback) |
| Logging | Winston (structured JSON + PII masking) |
| Config Validation | Zod |

---

## Further Reading

For an in-depth technical analysis of the codebase architecture, state management, inference logic, and voice pipeline, see [ARCHITECTURE_REVIEW.md](./ARCHITECTURE_REVIEW.md) — this document is for developers integrating new features or scaling the system.

---

MIT
