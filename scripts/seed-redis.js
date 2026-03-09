/**
 * seed-redis.js — Seed a test session into the session store.
 * Run: node scripts/seed-redis.js
 *
 * Useful for testing analytics/history endpoints without running a call.
 */
import { setSession } from '../server/services/redis.js';
import { initRedis } from '../server/services/redis.js';
import { logEvent } from '../server/utils/analytics.js';

const TEST_CALL_ID = 'test-seeded-call-001';

async function seed() {
    await initRedis();

    const session = {
        callId: TEST_CALL_ID,
        createdAt: new Date(Date.now() - 120000).toISOString(),
        updatedAt: new Date().toISOString(),
        channel: 'web',
        callerId: 'seed-user',
        language: 'en',
        turnCount: 3,
        failureCount: 0,
        isEscalated: false,
        resolution: 'resolved',
        currentIntent: 'question',
        slots: { email: 'john@example.com' },
        toolResults: [
            { name: 'lookup_customer', result: { found: true, customer: { name: 'John Smith', plan: 'Pro' } } },
        ],
        history: [
            { role: 'assistant', content: "Hi there! You've reached Acme Corp support. I'm Aria. What can I help you with today?", timestamp: new Date(Date.now() - 100000).toISOString() },
            { role: 'user', content: 'I want to check my account balance.', timestamp: new Date(Date.now() - 90000).toISOString(), intent: 'question' },
            { role: 'assistant', content: "Sure — I'd be happy to pull that up. Can I get your account email?", timestamp: new Date(Date.now() - 85000).toISOString() },
            { role: 'user', content: 'john@example.com', timestamp: new Date(Date.now() - 75000).toISOString(), intent: 'task_request' },
            { role: 'assistant', content: "Your Pro plan is active. Your next invoice is due April 1st for $49. Is there anything else I can help you with?", timestamp: new Date(Date.now() - 70000).toISOString() },
            { role: 'user', content: "No, that's all. Thanks!", timestamp: new Date(Date.now() - 60000).toISOString(), intent: 'goodbye' },
        ],
    };

    await setSession(TEST_CALL_ID, session);

    // Seed some analytics events
    await logEvent(TEST_CALL_ID, 'call_start', { channel: 'web', language: 'en' });
    await logEvent(TEST_CALL_ID, 'stt_complete', { transcript: 'I want to check my account balance.', confidence: 0.94, latency_ms: 210 });
    await logEvent(TEST_CALL_ID, 'intent_detected', { intent: 'question', confidence: 0.91, sentiment: 'neutral' });
    await logEvent(TEST_CALL_ID, 'llm_complete', { latency_ms: 520, response_length: 85, tool_calls: 1 });
    await logEvent(TEST_CALL_ID, 'turn_complete', { total_latency_ms: 1050, intent: 'question', response_words: 22, tool_count: 1, escalated: false });
    await logEvent(TEST_CALL_ID, 'call_end', { resolution: 'resolved', total_turns: 3, duration_ms: 60000 });

    console.log(`✅  Seeded test session: ${TEST_CALL_ID}`);
    console.log(`   GET http://localhost:3000/conversation-history/${TEST_CALL_ID}`);
    process.exit(0);
}

seed().catch(err => {
    console.error('Seed failed:', err.message);
    process.exit(1);
});
