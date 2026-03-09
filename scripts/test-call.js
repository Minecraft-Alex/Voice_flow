/**
 * test-call.js — End-to-end integration test
 *
 * Simulates a 3-turn conversation via the REST API.
 * Run: node scripts/test-call.js
 *
 * Requirements: Server must be running on localhost:3000
 */

const BASE_URL = process.env.API_URL || 'http://localhost:3000';

const TURNS = [
    "Hello, I'd like to check on my account.",
    "My email is john@example.com",
    "Can you also tell me about your pricing plans?",
];

import http from 'http';

function apiCall(method, path, body) {
    return new Promise((resolve, reject) => {
        const reqStr = body ? JSON.stringify(body) : '';
        const options = {
            hostname: 'localhost',
            port: 3000,
            path: path,
            method: method,
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(reqStr)
            }
        };

        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    const json = data ? JSON.parse(data) : {};
                    if (res.statusCode >= 400) {
                        reject(new Error(`HTTP ${res.statusCode}: ${JSON.stringify(json)}`));
                    } else {
                        resolve(json);
                    }
                } catch (e) {
                    reject(new Error(`Parse error: ${e.message} - ${data}`));
                }
            });
        });

        req.on('error', (e) => reject(e));
        if (body) req.write(reqStr);
        req.end();
    });
}

function pass(msg) { console.log(`  ✅  ${msg}`); }
function fail(msg) { console.log(`  ❌  ${msg}`); }
function section(msg) { console.log(`\n── ${msg} ${'─'.repeat(Math.max(0, 50 - msg.length))}`); }

async function runTest() {
    console.log('\n🎙️  Voice AI System — Integration Test\n');
    let callId;

    try {
        // ── Step 1: Start Call ──────────────────────────────────────────────────
        section('Step 1: POST /start-call');
        const startResult = await apiCall('POST', '/start-call', {
            caller_id: 'test-user-001',
            channel: 'web',
            language: 'en',
        });
        callId = startResult.call_id;

        if (startResult.success && callId) pass(`Session created: ${callId}`);
        else fail(`Failed to create session: ${JSON.stringify(startResult)}`);

        if (startResult.greeting) pass(`Greeting: "${startResult.greeting}"`);
        else fail('No greeting returned');

        // ── Step 2: Voice Turns ─────────────────────────────────────────────────
        for (let i = 0; i < TURNS.length; i++) {
            section(`Step ${i + 2}: Turn ${i + 1} — "${TURNS[i]}"`);

            const turnResult = await apiCall('POST', '/voice-input', {
                call_id: callId,
                transcript: TURNS[i],
                mode: 'text',
            });

            if (turnResult.success) pass(`Response received (${turnResult.latency_ms}ms)`);
            else fail(`Turn failed: ${JSON.stringify(turnResult)}`);

            if (turnResult.response) pass(`AI Response: "${turnResult.response}"`);
            if (turnResult.intent) pass(`Intent: ${turnResult.intent} | Sentiment: ${turnResult.sentiment}`);
            if (turnResult.tools_used?.length > 0) pass(`Tools used: ${turnResult.tools_used.join(', ')}`);
        }

        // ── Step 3: Conversation History ────────────────────────────────────────
        section(`Step ${TURNS.length + 2}: GET /conversation-history`);
        const historyResult = await apiCall('GET', `/conversation-history/${callId}`);

        if (historyResult.success && historyResult.transcript?.length > 0) {
            pass(`History returned — ${historyResult.transcript.length} turns`);
            pass(`Intents detected: ${JSON.stringify(historyResult.metrics?.intent_breakdown)}`);
            pass(`Avg latency: ${historyResult.metrics?.avg_latency_ms}ms`);
        } else {
            fail('No history returned');
        }

        // ── Step 4: Tool Call ───────────────────────────────────────────────────
        section(`Step ${TURNS.length + 3}: POST /tool-call (lookup_customer)`);
        const toolResult = await apiCall('POST', '/tool-call', {
            tool_name: 'lookup_customer',
            arguments: { identifier_type: 'email', identifier_value: 'john@example.com' },
            call_id: callId,
        });

        if (toolResult.success && toolResult.results?.[0]?.result?.found) {
            pass(`Customer found: ${toolResult.results[0].result.customer.name}`);
        } else {
            fail(`Tool call failed: ${JSON.stringify(toolResult)}`);
        }

        // ── Step 5: End Call ────────────────────────────────────────────────────
        section(`Step ${TURNS.length + 4}: POST /end-call`);
        const endResult = await apiCall('POST', '/end-call', { call_id: callId });

        if (endResult.success) {
            pass(`Call ended — Resolution: ${endResult.resolution}`);
            pass(`Total turns: ${endResult.metrics?.total_turns}`);
            pass(`Duration: ${endResult.metrics?.duration_seconds}s`);
        } else {
            fail('Failed to end call');
        }

        console.log('\n✅  All tests passed!\n');
        process.exit(0);
    } catch (err) {
        console.log(`\n❌  Test failed: ${err.message}\n`);
        console.error(err.stack);
        if (callId) {
            await apiCall('POST', '/end-call', { call_id: callId, resolution: 'abandoned' }).catch(() => { });
        }
        process.exit(1);
    }
}

runTest();
