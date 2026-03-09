import { chatStream } from '../services/openai.js';
import { transcribeOnce, isConfident } from '../services/deepgram.js';
import { synthesize, synthesizeStream } from '../services/elevenlabs.js';
import { detectIntent, shouldEscalate } from '../services/intentDetector.js';
import {
    getOrCreateSession, addTurn, getHistory, getState,
    updateState, incrementFailureCount, resetFailureCount, mergeSlots,
} from '../services/conversationManager.js';
import { buildConversationPrompt } from '../services/promptEngine.js';
import { getSystemPrompt, getMode } from '../services/sessionConfig.js';
import { queryKB } from '../services/knowledgeBase.js';
import { getAllSchemas } from '../tools/schemas.js';
import { executeToolCalls, formatToolMessages, hasEscalation } from '../tools/orchestrator.js';
import { truncateForVoice } from './optimization.js';
import { handleSTTFallback, handleIntentFallback, handleToolFallback } from './fallback.js';
import { logEvent } from '../utils/analytics.js';
import { config } from '../../config/index.js';
import { logger } from '../utils/logger.js';
import { PROMPTS } from '../prompts/library.js';

/**
 * Process a complete voice turn end-to-end.
 *
 * Supports two input modes:
 *   - 'audio': Pass audioBuffer → STT → LLM → TTS
 *   - 'text':  Pass transcript directly → LLM → TTS (dev/testing mode)
 *
 * @param {object} params
 * @param {string}  params.callId
 * @param {Buffer}  [params.audioBuffer]   - Raw audio from caller
 * @param {string}  [params.transcript]    - Pre-transcribed text (text mode)
 * @param {'audio'|'text'} params.mode
 * @param {function} [params.onAudioChunk] - Called with each audio Buffer chunk (streaming TTS)
 * @param {function} [params.onText]       - Called with final response text
 * @returns {Promise<PipelineResult>}
 */
export async function processVoiceTurn({
    callId, audioBuffer, transcript: rawTranscript, mode = 'audio',
    onAudioChunk, onText,
}) {
    const pipelineStart = Date.now();
    const session = await getOrCreateSession(callId);

    await logEvent(callId, 'turn_start', { mode });

    // ── STEP 1: Speech-to-Text ─────────────────────────────────────────────
    let transcript = rawTranscript;
    let sttConfidence = mode === 'text' ? 1.0 : 0;

    if (mode === 'audio' && audioBuffer) {
        const sttStart = Date.now();
        try {
            const sttResult = await transcribeOnce(audioBuffer);
            transcript = sttResult.transcript;
            sttConfidence = sttResult.confidence;

            await logEvent(callId, 'stt_complete', {
                transcript,
                confidence: sttConfidence,
                latency_ms: Date.now() - sttStart,
            });
        } catch (err) {
            logger.error('pipeline.stt.error', { callId, error: err.message });
            const recovery = await handleSTTFallback(session);
            return buildResult({ callId, response: recovery.text, action: recovery.action, pipelineStart });
        }
    }

    // ── STEP 1b: STT Confidence Check ─────────────────────────────────────
    if (!isConfident(sttConfidence) || !transcript?.trim()) {
        const failCount = await incrementFailureCount(callId);
        const recovery = await handleSTTFallback(session, failCount);
        const audio = await synthesize(recovery.text);
        if (onAudioChunk) onAudioChunk(audio);
        return buildResult({ callId, response: recovery.text, action: recovery.action, pipelineStart, transcript });
    }

    // ── STEP 2: Log user turn ──────────────────────────────────────────────
    await addTurn(callId, 'user', transcript);

    // ── STEP 3: Intent Detection ───────────────────────────────────────────
    const history = await getHistory(callId, 6);
    const intentResult = await detectIntent(transcript, history);

    await logEvent(callId, 'intent_detected', {
        intent: intentResult.intent,
        confidence: intentResult.confidence,
        sentiment: intentResult.sentiment,
    });

    // ── STEP 3b: Escalation check ─────────────────────────────────────────
    if (shouldEscalate(intentResult, session.failureCount)) {
        const escalationSummary = history.map(h => `${h.role}: ${h.content}`).join('\n');
        // Trigger escalation tool automatically
        const escalationTool = [{
            id: 'auto_escalate',
            type: 'function',
            function: {
                name: 'escalate_to_human',
                arguments: JSON.stringify({
                    reason: intentResult.intent === 'escalation' ? 'User requested human agent' : 'Repeated failures',
                    priority: intentResult.sentiment === 'frustrated' ? 'high' : 'normal',
                    department: 'general',
                    summary: escalationSummary,
                }),
            },
        }];
        await executeToolCalls(escalationTool, callId);
        await updateState(callId, { isEscalated: true });

        const escalationText = PROMPTS.escalation.proactive;
        const audio = await synthesize(escalationText);
        if (onAudioChunk) onAudioChunk(audio);
        return buildResult({ callId, response: escalationText, action: 'escalate', pipelineStart, transcript, intentResult });
    }

    // ── STEP 3c: Unknown intent fallback ──────────────────────────────────
    if (intentResult.isLowConfidence && intentResult.intent === 'unknown') {
        const failCount = await incrementFailureCount(callId);
        const recovery = await handleIntentFallback(session, failCount);
        const audio = await synthesize(recovery.text);
        if (onAudioChunk) onAudioChunk(audio);
        return buildResult({ callId, response: recovery.text, action: recovery.action, pipelineStart, transcript, intentResult });
    }

    // ── STEP 4: Build LLM Prompt ───────────────────────────────────────────
    const updatedHistory = await getHistory(callId, 8);

    // Read per-session profile config (set during 'start' handshake)
    const profileId = session.profileId || 'default';
    const userSystemPrompt = getSystemPrompt(profileId);
    const agentMode = getMode(profileId);

    // RAG: query the knowledge base for relevant context
    let kbContext = '';
    if (agentMode === 'ir' || agentMode === 'hybrid') {
        try {
            kbContext = await queryKB(profileId, transcript);
        } catch (err) {
            logger.warn('pipeline.rag.error', { callId, profileId, error: err.message });
        }
    }

    await logEvent(callId, 'rag_query', { profileId, agentMode, hasContext: kbContext.length > 0 });

    const messages = buildConversationPrompt({
        history: updatedHistory.slice(0, -1), // Exclude current user turn (added separately)
        userTurn: transcript,
        intentResult,
        kbContext,
        userSystemPrompt,
        mode: agentMode,
    });

    // ── STEP 5: LLM Call (Streaming) ──────────────────────────────────────
    const llmStart = Date.now();
    let fullResponse = '';
    let toolCallsFromStream = [];
    let sentenceBuffer = '';

    try {
        const { fullContent, toolCalls } = await chatStream(messages, {
            tools: config.features.toolCalling ? getAllSchemas() : undefined,
            onContent: async (delta) => {
                fullResponse += delta;
                sentenceBuffer += delta;

                // Stream TTS sentence-by-sentence for minimal latency
                const match = sentenceBuffer.match(/([.!?]\s+)/);
                if (config.features.streamingTTS && onAudioChunk && match) {
                    const splitIdx = match.index + match[0].length;
                    const sentence = sentenceBuffer.substring(0, splitIdx).trim();
                    sentenceBuffer = sentenceBuffer.substring(splitIdx); // Keep the rest!
                    try {
                        const audio = await synthesize(sentence);
                        onAudioChunk(audio);
                    } catch { }
                }
            },
            onToolCall: (calls) => { toolCallsFromStream = calls; },
        });

        fullResponse = fullContent;
        toolCallsFromStream = toolCalls;

        await logEvent(callId, 'llm_complete', {
            latency_ms: Date.now() - llmStart,
            response_length: fullResponse.length,
            tool_calls: toolCallsFromStream.length,
        });
    } catch (err) {
        logger.error('pipeline.llm.error', { callId, error: err.message });
        const recovery = await handleToolFallback('llm', session);
        return buildResult({ callId, response: recovery.text, action: 'error', pipelineStart, transcript });
    }

    // ── STEP 6: Execute Tool Calls ─────────────────────────────────────────
    let toolResults = [];
    if (toolCallsFromStream.length > 0 && config.features.toolCalling) {
        try {
            toolResults = await executeToolCalls(toolCallsFromStream, callId);

            // If tools were called, do a second LLM pass to get the final response
            const toolMessages = formatToolMessages(toolResults);
            const messagesWithTools = [
                ...messages,
                {
                    role: 'assistant', content: null, tool_calls: toolCallsFromStream.map(tc => ({
                        id: tc.id, type: tc.type, function: { name: tc.function.name, arguments: tc.function.arguments }
                    }))
                },
                ...toolMessages,
            ];

            const secondPass = await chatStream(messagesWithTools, {
                onContent: (d) => { fullResponse = ''; fullResponse += d; },
            });
            fullResponse = secondPass.fullContent;

        } catch (err) {
            logger.error('pipeline.tools.error', { callId, error: err.message });
            const recovery = await handleToolFallback('tool_failure', session);
            fullResponse = recovery.text;
        }
    }

    // ── STEP 7: Post-Process Response ─────────────────────────────────────
    const voiceResponse = truncateForVoice(fullResponse);

    // Flush any remaining sentence buffer to TTS
    if (config.features.streamingTTS && onAudioChunk && sentenceBuffer.trim()) {
        try {
            const audio = await synthesize(sentenceBuffer.trim());
            onAudioChunk(audio);
        } catch { }
    }

    // If not streaming TTS, synthesize the full response now
    if (!config.features.streamingTTS || !onAudioChunk) {
        try {
            const audio = await synthesize(voiceResponse);
            if (onAudioChunk) onAudioChunk(audio);
        } catch (err) {
            logger.error('pipeline.tts.error', { callId, error: err.message });
        }
    }

    // ── STEP 8: Log assistant turn ────────────────────────────────────────
    await addTurn(callId, 'assistant', voiceResponse, {
        intent: intentResult.intent,
        latency_ms: Date.now() - pipelineStart,
    });

    await resetFailureCount(callId);

    if (onText) onText(voiceResponse);

    // ── STEP 9: Analytics ─────────────────────────────────────────────────
    await logEvent(callId, 'turn_complete', {
        total_latency_ms: Date.now() - pipelineStart,
        intent: intentResult.intent,
        response_words: voiceResponse.split(' ').length,
        tool_count: toolResults.length,
        escalated: hasEscalation(toolResults),
    });

    return buildResult({
        callId,
        response: voiceResponse,
        action: hasEscalation(toolResults) ? 'escalate' : 'continue',
        pipelineStart,
        transcript,
        intentResult,
        toolResults,
    });
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function buildResult({ callId, response, action, pipelineStart, transcript, intentResult, toolResults }) {
    return {
        callId,
        transcript,
        response,
        action: action || 'continue',
        intent: intentResult?.intent || null,
        sentiment: intentResult?.sentiment || null,
        toolsUsed: (toolResults || []).map(t => t.name),
        latency_ms: Date.now() - pipelineStart,
    };
}
