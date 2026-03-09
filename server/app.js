import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { v4 as uuidv4 } from 'uuid';
import 'dotenv/config';

import { config } from '../config/index.js';
import { initRedis, closeRedis } from './services/redis.js';
import { logger } from './utils/logger.js';
import { processVoiceTurn } from './voice/pipeline.js';
import { handleBargeIn, handleSilence } from './voice/fallback.js';
import { detectBargeIn } from './voice/optimization.js';
import { getOrCreateSession, closeSession, updateState } from './services/conversationManager.js';
import { logEvent } from './utils/analytics.js';
import { PROMPTS } from './prompts/library.js';

// Routes
import callRoutes from './routes/calls.js';
import voiceRoutes from './routes/voice.js';
import analyticsRoutes from './routes/analytics.js';
import configRoutes from './routes/config.js';

// ── Express App ───────────────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: '10mb' }));

// ── CORS — allow the frontend (served on any port) to call this API ───────────
app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
});

// Health check
app.get('/health', (_req, res) => res.json({
    status: 'ok',
    version: '1.0.0',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
}));

// API routes
app.use('/', callRoutes);
app.use('/', voiceRoutes);
app.use('/', analyticsRoutes);
app.use('/', configRoutes);

// 404 handler
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

// Global error handler
app.use((err, _req, res, _next) => {
    logger.error('app.unhandled_error', { error: err.message, stack: err.stack });
    res.status(500).json({ error: 'Internal server error' });
});

// ── HTTP + WebSocket Server ───────────────────────────────────────────────────
const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws/call' });

/**
 * WebSocket handler for real-time voice streaming.
 *
 * Client message protocol (JSON):
 *   { type: 'start', call_id?, language? }
 *   { type: 'audio', data: '<base64 PCM>' }
 *   { type: 'transcript', text: '<string>' }
 *   { type: 'barge_in' }
 *   { type: 'end' }
 *
 * Server message protocol (JSON):
 *   { type: 'session_ready', call_id, greeting }
 *   { type: 'response', text, intent, sentiment, action, latency_ms }
 *   { type: 'audio_chunk', data: '<base64 audio>' }
 *   { type: 'error', message }
 *   { type: 'closed', metrics }
 */
wss.on('connection', (ws, req) => {
    const wsId = uuidv4().slice(0, 8);
    logger.info('ws.connection', { wsId, ip: req.socket.remoteAddress });

    let callId = null;
    let silenceTimer = null;
    let isTTSPlaying = false;

    const send = (obj) => {
        if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(obj));
        }
    };

    const resetSilenceTimer = () => {
        clearTimeout(silenceTimer);
        silenceTimer = setTimeout(async () => {
            const recovery = handleSilence(config.voice.silenceTimeoutMs);
            send({ type: 'response', text: recovery.text, action: recovery.action });
            if (recovery.action === 'close' && callId) {
                await closeSession(callId, 'abandoned');
                ws.close();
            }
        }, config.voice.silenceTimeoutMs);
    };

    ws.on('message', async (rawMessage) => {
        let message;
        try {
            message = JSON.parse(rawMessage.toString());
        } catch {
            send({ type: 'error', message: 'Invalid JSON' });
            return;
        }

        switch (message.type) {
            case 'start': {
                callId = message.call_id || uuidv4();
                const lang = message.language || 'en';
                const profileId = message.profile_id || 'default';
                await getOrCreateSession(callId, { channel: 'websocket', language: lang });
                // Store profile config on the session so the pipeline can access it
                await updateState(callId, { profileId });
                await logEvent(callId, 'call_start', { channel: 'websocket', language: lang, profileId });

                const greetingStr = PROMPTS.greeting.standard;
                send({
                    type: 'session_ready',
                    call_id: callId,
                    greeting: greetingStr,
                });

                try {
                    const { synthesize } = await import('./services/elevenlabs.js');
                    const audio = await synthesize(greetingStr);
                    send({ type: 'audio_chunk', data: audio.toString('base64') });
                } catch (err) {
                    logger.error('ws.greeting.tts.error', { error: err.message });
                }

                resetSilenceTimer();
                logger.info('ws.session_ready', { wsId, callId, profileId });
                break;
            }

            case 'client_speaking': {
                // Client tells us they're recording, so don't hit the silence timeout yet
                resetSilenceTimer();
                break;
            }

            case 'audio': {
                if (!callId) { send({ type: 'error', message: 'Start session first' }); return; }
                resetSilenceTimer();

                const audioBuffer = Buffer.from(message.data, 'base64');

                // Barge-in detection — if user speaks while TTS is playing
                if (isTTSPlaying && detectBargeIn(audioBuffer)) {
                    const recovery = handleBargeIn();
                    send({ type: 'response', text: recovery.text, action: recovery.action });
                    isTTSPlaying = false;
                    return;
                }

                if (!ws.audioBufferQueue) ws.audioBufferQueue = [];
                ws.audioBufferQueue.push(audioBuffer);

                // Accumulate roughly ~1 second of 16kHz Int16 audio (32,000 bytes).
                let totalBytes = ws.audioBufferQueue.reduce((acc, b) => acc + b.length, 0);

                // If we haven't reached ~1 second of audio, keep buffering.
                if (totalBytes < 32000) return;

                const combinedAudioBuffer = Buffer.concat(ws.audioBufferQueue);
                ws.audioBufferQueue = []; // Reset queue

                isTTSPlaying = true;
                clearTimeout(silenceTimer); // Pause silence timer while AI thinks

                try {
                    const result = await processVoiceTurn({
                        callId,
                        audioBuffer: combinedAudioBuffer,
                        mode: 'audio',
                        onAudioChunk: (chunk) => {
                            send({ type: 'audio_chunk', data: chunk.toString('base64') });
                        },
                        onText: (text) => {
                            // Text is forwarded in the main response below
                        },
                    });

                    // Forward transcript back to frontend to display the user's message
                    send({
                        type: 'response',
                        transcript: result.transcript,
                        text: result.response,
                        intent: result.intent,
                        action: result.action
                    });

                } catch (err) {
                    logger.error('ws.audio.error', { callId, error: err.message });
                    send({ type: 'error', message: 'Processing error' });
                } finally {
                    isTTSPlaying = false;
                    resetSilenceTimer(); // Restart silence timer once AI finishes talking
                }
                break;
            }

            case 'transcript': {
                if (!callId) { send({ type: 'error', message: 'Start session first' }); return; }
                resetSilenceTimer();

                try {
                    const result = await processVoiceTurn({
                        callId,
                        transcript: message.text,
                        mode: 'text',
                        onAudioChunk: (chunk) => {
                            send({ type: 'audio_chunk', data: chunk.toString('base64') });
                        },
                    });

                    send({
                        type: 'response',
                        text: result.response,
                        intent: result.intent,
                        sentiment: result.sentiment,
                        action: result.action,
                        latency_ms: result.latency_ms,
                    });

                    if (result.action === 'escalate' || result.action === 'close') {
                        setTimeout(() => ws.close(), 2000);
                    }
                } catch (err) {
                    logger.error('ws.transcript.error', { callId, error: err.message });
                    send({ type: 'error', message: 'Processing error' });
                }
                break;
            }

            case 'barge_in': {
                isTTSPlaying = false;
                const recovery = handleBargeIn();
                send({ type: 'response', text: recovery.text, action: recovery.action });
                break;
            }

            case 'update_prompt': {
                if (!callId) return;
                resetSilenceTimer();
                isTTSPlaying = true;
                try {
                    const result = await processVoiceTurn({
                        callId,
                        transcript: "SYSTEM MESSAGE: The user has updated your system prompt. Please say a brief new greeting to introduce yourself in your new persona.",
                        mode: 'text',
                        onAudioChunk: (chunk) => {
                            send({ type: 'audio_chunk', data: chunk.toString('base64') });
                        },
                    });

                    send({
                        type: 'response',
                        transcript: "(Prompt updated)",
                        text: result.response,
                    });
                } catch (err) {
                    logger.error('ws.update_prompt.error', { callId, error: err.message });
                } finally {
                    isTTSPlaying = false;
                    resetSilenceTimer();
                }
                break;
            }

            case 'end': {
                clearTimeout(silenceTimer);
                if (callId) {
                    const { computeMetrics } = await import('./utils/analytics.js');
                    await closeSession(callId, 'completed');
                    const metrics = await computeMetrics(callId);
                    send({ type: 'closed', metrics });
                }
                ws.close();
                break;
            }

            default:
                send({ type: 'error', message: `Unknown message type: ${message.type}` });
        }
    });

    ws.on('close', async () => {
        clearTimeout(silenceTimer);
        if (callId) {
            await closeSession(callId, 'abandoned').catch(() => { });
        }
        logger.info('ws.disconnected', { wsId, callId });
    });

    ws.on('error', (err) => {
        logger.error('ws.error', { wsId, error: err.message });
    });
});

// ── Startup ───────────────────────────────────────────────────────────────────
async function start() {
    try {
        await initRedis();

        server.listen(config.port, () => {
            logger.info(`🎙️  Voice AI server running`, {
                port: config.port,
                env: config.nodeEnv,
                agent: config.persona.agentName,
                company: config.persona.companyName,
            });
            console.log(`\n🎙️  Voice AI System — ${config.persona.agentName} @ ${config.persona.companyName}`);
            console.log(`📡  HTTP API:    http://localhost:${config.port}`);
            console.log(`🔌  WebSocket:   ws://localhost:${config.port}/ws/call`);
            console.log(`❤️   Health:      http://localhost:${config.port}/health\n`);
        });
    } catch (err) {
        logger.error('server.start.error', { error: err.message });
        process.exit(1);
    }
}

// ── Graceful Shutdown ─────────────────────────────────────────────────────────
process.on('SIGTERM', async () => {
    logger.info('server.shutdown.sigterm');
    await closeRedis();
    server.close(() => process.exit(0));
});

process.on('SIGINT', async () => {
    logger.info('server.shutdown.sigint');
    await closeRedis();
    server.close(() => process.exit(0));
});

start();
