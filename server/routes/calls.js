import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import {
    getOrCreateSession, closeSession, getState,
} from '../services/conversationManager.js';
import { logEvent, computeMetrics } from '../utils/analytics.js';
import { logger } from '../utils/logger.js';
import { PROMPTS } from '../prompts/library.js';

const router = express.Router();

/**
 * POST /start-call
 * Initialize a new voice call session.
 *
 * Body: { caller_id?, channel?, language? }
 * Returns: { call_id, greeting, session }
 */
router.post('/start-call', async (req, res) => {
    try {
        const callId = uuidv4();
        const { caller_id, channel = 'web', language = 'en' } = req.body;

        const session = await getOrCreateSession(callId, {
            callerId: caller_id,
            channel,
            language,
        });

        await logEvent(callId, 'call_start', { channel, language, caller_id });

        const greeting = PROMPTS.greeting.standard;

        logger.info('call.start', { callId, channel, language });

        res.json({
            success: true,
            call_id: callId,
            greeting,
            session: {
                call_id: session.callId,
                created_at: session.createdAt,
                channel: session.channel,
                language: session.language,
            },
        });
    } catch (err) {
        logger.error('call.start.error', { error: err.message });
        res.status(500).json({ success: false, error: 'Failed to start call session' });
    }
});

/**
 * POST /end-call
 * Close a call session and persist final log.
 *
 * Body: { call_id, resolution? }
 * Returns: { success, metrics }
 */
router.post('/end-call', async (req, res) => {
    try {
        const { call_id, resolution = 'completed' } = req.body;
        if (!call_id) return res.status(400).json({ error: 'call_id is required' });

        const session = await closeSession(call_id, resolution);
        const metrics = await computeMetrics(call_id);

        await logEvent(call_id, 'call_end', { resolution, ...metrics });

        logger.info('call.end', { callId: call_id, resolution, turns: metrics.total_turns });

        res.json({ success: true, resolution, metrics });
    } catch (err) {
        logger.error('call.end.error', { error: err.message });
        res.status(500).json({ success: false, error: 'Failed to end call session' });
    }
});

/**
 * GET /call-status/:callId
 * Get current session state (for debugging / dashboards).
 */
router.get('/call-status/:callId', async (req, res) => {
    try {
        const session = await getState(req.params.callId);
        if (!session) return res.status(404).json({ error: 'Session not found' });
        res.json({ success: true, session });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

export default router;
