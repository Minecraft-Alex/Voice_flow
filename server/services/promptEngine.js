import { config } from '../../config/index.js';
import { SYSTEM_PROMPT } from '../prompts/system.js';

// ── Neutral IR base prompt (used when KB only, no user system prompt) ─────────
const IR_BASE_PROMPT = `You are a precise information retrieval assistant.
Your ONLY job is to answer questions based on the provided knowledge base context.

RULES:
- Answer ONLY from the KNOWLEDGE BASE CONTEXT section below.
- If the answer is not in the context, say: "I don't have that information in my knowledge base."
- Never fabricate, infer, or add information not explicitly present in the context.
- Be factual, neutral, and concise.
- You are in a voice conversation — no bullet points or markdown.`;

/**
 * Build the full LLM messages array for a conversation turn.
 *
 * @param {object} params
 * @param {Array<{role,content}>} params.history          - Recent conversation turns
 * @param {string}                params.userTurn         - Current user transcript
 * @param {Array}                 [params.toolResults]    - Resolved tool outputs
 * @param {object}                [params.intentResult]   - Detected intent data
 * @param {string}                [params.kbContext]      - Retrieved knowledge base snippets
 * @param {object}                [params.systemOverride] - Partial system prompt overrides
 * @param {string}                [params.userSystemPrompt] - User-defined system prompt
 * @param {'general'|'ir'|'hybrid'} [params.mode]        - Agent operating mode
 * @returns {Array<{role, content}>}
 */
export function buildConversationPrompt({
    history = [],
    userTurn,
    toolResults = [],
    intentResult = null,
    kbContext = '',
    systemOverride = {},
    userSystemPrompt = null,
    mode = 'general',
}) {
    const messages = [];

    // ── SYSTEM ───────────────────────────────────────────────────────────────
    const systemContent = buildSystemContent({
        intentResult,
        kbContext,
        toolResults,
        overrides: systemOverride,
        userSystemPrompt,
        mode,
    });
    messages.push({ role: 'system', content: systemContent });

    // ── HISTORY ──────────────────────────────────────────────────────────────
    for (const turn of history) {
        messages.push({ role: turn.role, content: turn.content });
    }

    // ── USER TURN ────────────────────────────────────────────────────────────
    messages.push({ role: 'user', content: userTurn });

    return messages;
}

/**
 * Build intent detection prompt messages.
 * (Used by intentDetector.js — centralized here for consistency.)
 */
export function buildIntentPrompt(transcript, historyContext = '') {
    return [
        {
            role: 'system',
            content: `You are a voice AI intent classifier. Return ONLY valid JSON, no markdown, no explanation.`,
        },
        {
            role: 'user',
            content: `HISTORY:\n${historyContext || 'None'}\n\nUSER: "${transcript}"\n\nReturn JSON with: intent, confidence, entities, sentiment, requiresEscalation, summary`,
        },
    ];
}

/**
 * Build a clarification prompt when intent is ambiguous.
 */
export function buildClarificationPrompt({ candidates, userTurn, sessionContext }) {
    return [
        {
            role: 'system',
            content: `${SYSTEM_PROMPT}\n\nThe user's request is ambiguous. Top intent candidates: [${candidates.join(', ')}].
Ask ONE simple, closed question to clarify. Keep it under 15 words. Do not list options with numbers.`,
        },
        ...(sessionContext || []),
        { role: 'user', content: userTurn },
    ];
}

/**
 * Build an error recovery prompt.
 */
export function buildErrorRecoveryPrompt({ errorType, intent, failureCount, sessionContext }) {
    const escalate = failureCount >= 3;
    const instruction = escalate
        ? 'Gently offer to connect the user with a human team member. Be apologetic but brief.'
        : getRecoveryInstruction(errorType, failureCount);

    return [
        {
            role: 'system',
            content: `${SYSTEM_PROMPT}\n\n⚠ RECOVERY MODE: Error type: ${errorType}. Failure count: ${failureCount}/3.
${instruction}
Keep your response under 25 words. Speak naturally as if on a phone call.`,
        },
        ...(sessionContext || []),
    ];
}

/**
 * Build a closing prompt.
 */
export function buildClosingPrompt({ wasResolved, sessionContext }) {
    const instruction = wasResolved
        ? 'The issue has been resolved. Give a warm, brief goodbye. Offer to send a summary via email if relevant.'
        : 'The call is ending without full resolution. Be empathetic and let them know they can call back.';

    return [
        { role: 'system', content: `${SYSTEM_PROMPT}\n\n${instruction}` },
        ...(sessionContext || []),
    ];
}

// ── Private Helpers ──────────────────────────────────────────────────────────

/**
 * Build the system content string adapting to the three operating modes.
 *
 * Scenario A (general)  — system prompt only (user-defined or default)
 * Scenario B (ir)       — KB only; neutral IR base + KB context; strict factual mode
 * Scenario C (hybrid)   — user's persona + KB context as primary source of truth
 */
function buildSystemContent({ intentResult, kbContext, toolResults, overrides, userSystemPrompt, mode }) {
    let base;

    if (mode === 'ir') {
        // Scenario B: KB-only — use neutral IR base, inject KB context inline
        base = IR_BASE_PROMPT;
    } else if (mode === 'hybrid' && userSystemPrompt) {
        // Scenario C: Hybrid — user persona + KB as primary truth
        base = `${userSystemPrompt}

IMPORTANT: When answering factual questions, use the KNOWLEDGE BASE CONTEXT as your primary and authoritative source.
If the knowledge base has a relevant answer, prefer it over your general training knowledge.
If the knowledge base has no relevant answer, rely on your persona and general knowledge.`;
    } else if (mode === 'general' && userSystemPrompt) {
        // Scenario A: System prompt only — replace default entirely
        base = userSystemPrompt;
    } else {
        // Fallback: default system prompt
        base = SYSTEM_PROMPT;
    }

    const parts = [base];

    // Inject KB context (Scenarios B and C)
    if (kbContext) {
        parts.push(`\nKNOWLEDGE BASE CONTEXT:\n${kbContext}`);
    }

    // Inject detected intent context
    if (intentResult && intentResult.intent !== 'unknown') {
        parts.push(`\nCURRENT INTENT: ${intentResult.intent} (confidence: ${intentResult.confidence?.toFixed(2)})
USER SENTIMENT: ${intentResult.sentiment}
INTENT SUMMARY: ${intentResult.summary}`);
    }

    // Inject tool results
    if (toolResults.length > 0) {
        const toolSummary = toolResults
            .map(t => `TOOL[${t.name}]: ${JSON.stringify(t.result || t.error)}`)
            .join('\n');
        parts.push(`\nTOOL RESULTS:\n${toolSummary}`);
    }

    // Apply overrides
    if (overrides.extraInstructions) {
        parts.push(`\nADDITIONAL INSTRUCTIONS:\n${overrides.extraInstructions}`);
    }

    return parts.join('\n');
}

function getRecoveryInstruction(errorType, failureCount) {
    const instructions = {
        stt_failure: 'Ask the user to repeat themselves, very briefly. Suggest simpler phrasing.',
        intent_unknown: 'Tell the user you want to help, and ask them to describe their need in one sentence.',
        tool_failure: 'Acknowledge the technical difficulty. Offer an alternative path or to call them back.',
        api_timeout: 'Apologize for the delay. Ask the user if it is okay to try again.',
    };
    return instructions[errorType] || 'Acknowledge the issue briefly and offer to help in a different way.';
}
