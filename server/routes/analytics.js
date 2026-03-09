import express from 'express';
import { getCallLog, computeMetrics } from '../utils/analytics.js';
import { getState, getHistory } from '../services/conversationManager.js';

const router = express.Router();

/**
 * GET /conversation-history/:callId
 * Returns full event log + computed metrics for a call.
 */
router.get('/conversation-history/:callId', async (req, res) => {
    try {
        const { callId } = req.params;
        const [events, metrics, session] = await Promise.all([
            getCallLog(callId),
            computeMetrics(callId),
            getState(callId),
        ]);

        // Friendly transcript view
        const transcript = (session?.history || []).map(t => ({
            role: t.role,
            content: t.content,
            timestamp: t.timestamp,
            intent: t.intent || null,
        }));

        res.json({
            success: true,
            call_id: callId,
            transcript,
            metrics,
            raw_events: events,
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * GET /analytics/summary
 * Returns a summary across all logged calls (from log files).
 */
router.get('/analytics/summary', async (req, res) => {
    try {
        const { readdir } = await import('fs/promises');
        const { config } = await import('../../config/index.js');
        const { existsSync } = await import('fs');

        if (!existsSync(config.analytics.logDir)) {
            return res.json({ success: true, total_calls: 0, calls: [] });
        }

        const files = await readdir(config.analytics.logDir);
        const callFiles = files.filter(f => f.startsWith('call_') && f.endsWith('.jsonl'));

        const metrics = await Promise.all(
            callFiles.map(async f => {
                const callId = f.replace('call_', '').replace('.jsonl', '');
                return computeMetrics(callId);
            })
        );

        const summary = {
            total_calls: metrics.length,
            avg_latency_ms: Math.round(metrics.reduce((s, m) => s + m.avg_latency_ms, 0) / (metrics.length || 1)),
            avg_turns: Math.round(metrics.reduce((s, m) => s + m.total_turns, 0) / (metrics.length || 1)),
            escalation_rate: metrics.length
                ? (metrics.filter(m => m.escalated).length / metrics.length * 100).toFixed(1) + '%'
                : '0%',
            calls: metrics,
        };

        res.json({ success: true, ...summary });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

export default router;
