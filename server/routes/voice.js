import express from 'express';
import { processVoiceTurn } from '../voice/pipeline.js';
import { logger } from '../utils/logger.js';

const router = express.Router();

/**
 * POST /voice-input
 * Process a voice or text turn through the full pipeline.
 *
 * Body (text mode):
 *   { call_id, transcript, mode: "text" }
 *
 * Body (audio mode — multipart or base64):
 *   { call_id, audio_base64, mode: "audio" }
 *
 * Returns: { call_id, transcript, response, intent, sentiment, tools_used, latency_ms }
 */
router.post('/voice-input', async (req, res) => {
    const { call_id, transcript, audio_base64, mode = 'text' } = req.body;

    if (!call_id) {
        return res.status(400).json({ error: 'call_id is required' });
    }

    if (mode === 'text' && !transcript) {
        return res.status(400).json({ error: 'transcript is required for text mode' });
    }

    if (mode === 'audio' && !audio_base64) {
        return res.status(400).json({ error: 'audio_base64 is required for audio mode' });
    }

    try {
        const audioBuffer = mode === 'audio'
            ? Buffer.from(audio_base64, 'base64')
            : null;

        const result = await processVoiceTurn({
            callId: call_id,
            audioBuffer,
            transcript,
            mode,
            // Collect TTS audio into a buffer for the HTTP response
            onAudioChunk: (chunk) => {
                if (!res.headersSent) {
                    // Buffer is returned as base64 in JSON response
                    res._audioChunks = res._audioChunks || [];
                    res._audioChunks.push(chunk);
                }
            },
        });

        const audioChunks = res._audioChunks || [];
        const audioBase64 = audioChunks.length > 0
            ? Buffer.concat(audioChunks).toString('base64')
            : null;

        res.json({
            success: true,
            call_id: result.callId,
            transcript: result.transcript,
            response: result.response,
            intent: result.intent,
            sentiment: result.sentiment,
            action: result.action,
            tools_used: result.toolsUsed,
            latency_ms: result.latency_ms,
            audio_base64: audioBase64,
        });
    } catch (err) {
        logger.error('route.voice_input.error', { call_id, error: err.message });
        res.status(500).json({ success: false, error: 'Pipeline processing failed' });
    }
});

/**
 * POST /tool-call
 * Manually invoke a tool (for testing/admin).
 *
 * Body: { tool_name, arguments, call_id? }
 */
router.post('/tool-call', async (req, res) => {
    const { tool_name, arguments: args, call_id } = req.body;

    if (!tool_name || !args) {
        return res.status(400).json({ error: 'tool_name and arguments are required' });
    }

    try {
        const { executeToolCalls } = await import('../tools/orchestrator.js');
        const results = await executeToolCalls([{
            id: 'manual-' + Date.now(),
            type: 'function',
            function: { name: tool_name, arguments: JSON.stringify(args) },
        }], call_id || null);

        res.json({ success: true, results });
    } catch (err) {
        logger.error('route.tool_call.error', { tool_name, error: err.message });
        res.status(500).json({ success: false, error: err.message });
    }
});

export default router;
