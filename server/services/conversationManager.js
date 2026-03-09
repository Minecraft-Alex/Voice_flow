import { getSession, setSession } from './redis.js';
import { logger } from '../utils/logger.js';

/**
 * Maximum conversation history turns to retain in context
 */
const MAX_HISTORY_TURNS = 20;

/**
 * Initial session state factory
 */
function createSessionState(callId, metadata = {}) {
    return {
        callId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        channel: metadata.channel || 'web',
        callerId: metadata.callerId || null,
        language: metadata.language || 'en',
        history: [],           // Array of { role, content, timestamp, intent, metadata }
        currentIntent: null,
        slots: {},             // Collected slot values (name, email, account_id, etc.)
        failureCount: 0,       // STT / intent failures this session
        toolResults: [],       // Last tool call results
        isEscalated: false,
        resolution: null,      // 'resolved' | 'escalated' | 'abandoned'
        turnCount: 0,
    };
}

/**
 * Get or initialize a session.
 * @param {string} callId
 * @returns {Promise<object>} session state
 */
export async function getOrCreateSession(callId, metadata = {}) {
    let session = await getSession(callId);
    if (!session) {
        session = createSessionState(callId, metadata);
        await setSession(callId, session);
        logger.info('conversationManager.session.created', { callId });
    }
    return session;
}

/**
 * Add a conversation turn to history.
 * @param {string} callId
 * @param {'user'|'assistant'|'tool'} role
 * @param {string} content
 * @param {object} [metadata] - { intent, confidence, latency_ms, toolName }
 */
export async function addTurn(callId, role, content, metadata = {}) {
    const session = await getSession(callId);
    if (!session) {
        logger.warn('conversationManager.addTurn.no_session', { callId });
        return;
    }

    const turn = {
        role,
        content,
        timestamp: new Date().toISOString(),
        ...metadata,
    };

    session.history.push(turn);

    // Keep history bounded
    if (session.history.length > MAX_HISTORY_TURNS) {
        session.history = session.history.slice(-MAX_HISTORY_TURNS);
    }

    session.turnCount += 1;
    if (metadata.intent) session.currentIntent = metadata.intent;

    await setSession(callId, session);
}

/**
 * Get conversation history formatted for LLM messages array.
 * @param {string} callId
 * @param {number} [maxTurns]
 * @returns {Promise<Array<{role: string, content: string}>>}
 */
export async function getHistory(callId, maxTurns = 10) {
    const session = await getSession(callId);
    if (!session) return [];

    return session.history
        .slice(-maxTurns)
        .filter(t => t.role === 'user' || t.role === 'assistant')
        .map(t => ({ role: t.role, content: t.content }));
}

/**
 * Get current session state.
 * @param {string} callId
 * @returns {Promise<object|null>}
 */
export async function getState(callId) {
    return getSession(callId);
}

/**
 * Update specific state fields.
 * @param {string} callId
 * @param {object} updates
 */
export async function updateState(callId, updates) {
    const session = await getSession(callId);
    if (!session) return;
    await setSession(callId, { ...session, ...updates });
}

/**
 * Merge slot values (e.g., { email: 'x@y.com', account_id: '123' })
 * @param {string} callId
 * @param {object} newSlots
 */
export async function mergeSlots(callId, newSlots) {
    const session = await getSession(callId);
    if (!session) return;
    await setSession(callId, { ...session, slots: { ...session.slots, ...newSlots } });
}

/**
 * Increment the failure counter. Returns new count.
 * @param {string} callId
 * @returns {Promise<number>}
 */
export async function incrementFailureCount(callId) {
    const session = await getSession(callId);
    if (!session) return 0;
    const count = (session.failureCount || 0) + 1;
    await setSession(callId, { ...session, failureCount: count });
    return count;
}

/**
 * Reset the failure counter (after a successful turn).
 * @param {string} callId
 */
export async function resetFailureCount(callId) {
    await updateState(callId, { failureCount: 0 });
}

/**
 * Mark session as resolved/escalated/abandoned and log.
 * @param {string} callId
 * @param {'resolved'|'escalated'|'abandoned'} resolution
 */
export async function closeSession(callId, resolution) {
    const session = await getSession(callId);
    if (!session) return;
    const updated = {
        ...session,
        resolution,
        closedAt: new Date().toISOString(),
    };
    await setSession(callId, updated);
    logger.info('conversationManager.session.closed', { callId, resolution, turns: session.turnCount });
    return updated;
}

/**
 * Add tool result to session.
 * @param {string} callId
 * @param {object} result - { name, result }
 */
export async function addToolResult(callId, result) {
    const session = await getSession(callId);
    if (!session) return;
    const toolResults = [result, ...(session.toolResults || [])].slice(0, 5);
    await setSession(callId, { ...session, toolResults });
}
