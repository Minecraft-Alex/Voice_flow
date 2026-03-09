import { appendFile, readFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { config } from '../../config/index.js';
import { logger } from './logger.js';

const LOG_DIR = config.analytics.logDir;

// Ensure log directory exists
async function ensureLogDir() {
    if (!existsSync(LOG_DIR)) {
        await mkdir(LOG_DIR, { recursive: true });
    }
}

/**
 * Log a structured event for a call session.
 * Appended as JSONL (one JSON object per line) to a per-call log file.
 *
 * @param {string} callId
 * @param {string} eventType  - e.g. 'turn_start', 'intent_detected', 'turn_complete'
 * @param {object} payload
 */
export async function logEvent(callId, eventType, payload = {}) {
    if (!config.features.analytics) return;

    const event = {
        call_id: callId,
        event_type: eventType,
        timestamp: new Date().toISOString(),
        ...payload,
    };

    try {
        await ensureLogDir();
        const filePath = path.join(LOG_DIR, `call_${callId}.jsonl`);
        await appendFile(filePath, JSON.stringify(event) + '\n', 'utf8');
    } catch (err) {
        logger.warn('analytics.logEvent.error', { error: err.message, eventType });
    }
}

/**
 * Read all events for a call session.
 * @param {string} callId
 * @returns {Promise<Array<object>>}
 */
export async function getCallLog(callId) {
    try {
        const filePath = path.join(LOG_DIR, `call_${callId}.jsonl`);
        const raw = await readFile(filePath, 'utf8');
        return raw
            .trim()
            .split('\n')
            .filter(Boolean)
            .map(line => JSON.parse(line));
    } catch {
        return [];
    }
}

/**
 * Compute summary metrics for a call session.
 * @param {string} callId
 * @returns {Promise<CallMetrics>}
 */
export async function computeMetrics(callId) {
    const events = await getCallLog(callId);

    const turns = events.filter(e => e.event_type === 'turn_complete');
    const intents = events.filter(e => e.event_type === 'intent_detected');
    const sttEvents = events.filter(e => e.event_type === 'stt_complete');

    const totalTurns = turns.length;
    const avgLatency = totalTurns > 0
        ? Math.round(turns.reduce((sum, t) => sum + (t.total_latency_ms || 0), 0) / totalTurns)
        : 0;

    const intentBreakdown = intents.reduce((acc, e) => {
        acc[e.intent] = (acc[e.intent] || 0) + 1;
        return acc;
    }, {});

    const avgSTTConfidence = sttEvents.length > 0
        ? (sttEvents.reduce((sum, e) => sum + (e.confidence || 0), 0) / sttEvents.length).toFixed(2)
        : null;

    const escalated = events.some(e => e.event_type === 'turn_complete' && e.escalated);
    const resolution = escalated ? 'escalated' : (totalTurns > 0 ? 'completed' : 'abandoned');

    const callStart = events[0]?.timestamp;
    const callEnd = events[events.length - 1]?.timestamp;
    const durationMs = callStart && callEnd
        ? new Date(callEnd) - new Date(callStart)
        : 0;

    return {
        call_id: callId,
        total_turns: totalTurns,
        avg_latency_ms: avgLatency,
        avg_stt_confidence: avgSTTConfidence,
        intent_breakdown: intentBreakdown,
        escalated,
        resolution,
        duration_ms: durationMs,
        duration_seconds: Math.round(durationMs / 1000),
        events_count: events.length,
    };
}

/**
 * Example conversation log (for README/testing reference)
 */
export const EXAMPLE_LOG = [
    { call_id: 'example', event_type: 'turn_start', timestamp: '2026-03-05T16:00:00Z', mode: 'text' },
    { call_id: 'example', event_type: 'intent_detected', timestamp: '2026-03-05T16:00:00.400Z', intent: 'question', confidence: 0.91, sentiment: 'neutral' },
    { call_id: 'example', event_type: 'llm_complete', timestamp: '2026-03-05T16:00:00.900Z', latency_ms: 500, response_length: 120, tool_calls: 1 },
    { call_id: 'example', event_type: 'turn_complete', timestamp: '2026-03-05T16:00:01.200Z', total_latency_ms: 1100, intent: 'question', response_words: 28, tool_count: 1, escalated: false },
];
