import { chatJSON } from './openai.js';
import { logger } from '../utils/logger.js';

/**
 * Valid intents the classifier can return
 */
export const INTENTS = {
    GREETING: 'greeting',
    QUESTION: 'question',
    TASK_REQUEST: 'task_request',
    COMPLAINT: 'complaint',
    ESCALATION: 'escalation',
    GOODBYE: 'goodbye',
    UNKNOWN: 'unknown',
};

const INTENT_SYSTEM_PROMPT = `You are a voice AI intent classifier.
Analyze the user's voice transcript and return ONLY a valid JSON object.
No explanation, no markdown, no extra text — pure JSON only.`;

const buildIntentPrompt = (transcript, historyContext) => [
    { role: 'system', content: INTENT_SYSTEM_PROMPT },
    {
        role: 'user',
        content: `CONVERSATION HISTORY (last 3 turns):
${historyContext || 'None'}

USER TRANSCRIPT:
"${transcript}"

CLASSIFY and return this exact JSON structure:
{
  "intent": "<one of: greeting, question, task_request, complaint, escalation, goodbye, unknown>",
  "confidence": <float 0.0 to 1.0>,
  "entities": {
    "<entity_name>": "<entity_value>"
  },
  "sentiment": "<one of: positive, neutral, negative, frustrated>",
  "requiresEscalation": <boolean>,
  "summary": "<one sentence summary of what the user wants>"
}

INTENT DEFINITIONS:
- greeting: User is saying hello or starting a conversation
- question: User is asking for information
- task_request: User wants to complete an action (book, cancel, update, check status)
- complaint: User is expressing frustration or reporting a problem
- escalation: User explicitly asks to speak with a human
- goodbye: User is ending the conversation
- unknown: Cannot determine intent`,
    },
];

/**
 * Detect the intent of a user's transcript.
 *
 * @param {string} transcript
 * @param {Array<{role, content}>} [history]   - Recent conversation history
 * @returns {Promise<IntentResult>}
 *
 * @typedef {object} IntentResult
 * @property {string}  intent
 * @property {number}  confidence
 * @property {object}  entities
 * @property {string}  sentiment
 * @property {boolean} requiresEscalation
 * @property {string}  summary
 * @property {boolean} isLowConfidence
 */
export async function detectIntent(transcript, history = []) {
    const start = Date.now();

    const historyContext = history
        .slice(-3)
        .map(t => `${t.role.toUpperCase()}: ${t.content}`)
        .join('\n');

    try {
        const messages = buildIntentPrompt(transcript, historyContext);
        const result = await chatJSON(messages);

        if (!result || !result.intent) {
            logger.warn('intentDetector.invalid_response', { transcript: transcript.slice(0, 60) });
            return makeUnknownIntent();
        }

        // Validate intent is a known value
        const validIntents = Object.values(INTENTS);
        if (!validIntents.includes(result.intent)) {
            result.intent = INTENTS.UNKNOWN;
            result.confidence = 0.4;
        }

        const intentResult = {
            intent: result.intent,
            confidence: result.confidence ?? 0.7,
            entities: result.entities || {},
            sentiment: result.sentiment || 'neutral',
            requiresEscalation: result.requiresEscalation || false,
            summary: result.summary || '',
            isLowConfidence: (result.confidence ?? 0.7) < 0.65,
        };

        logger.info('intentDetector.result', {
            latency_ms: Date.now() - start,
            intent: intentResult.intent,
            confidence: intentResult.confidence,
            sentiment: intentResult.sentiment,
        });

        return intentResult;
    } catch (err) {
        logger.error('intentDetector.error', { error: err.message });
        return makeUnknownIntent();
    }
}

/**
 * Factory for a safe unknown-intent result (used on error/fallback)
 */
function makeUnknownIntent() {
    return {
        intent: INTENTS.UNKNOWN,
        confidence: 0,
        entities: {},
        sentiment: 'neutral',
        requiresEscalation: false,
        summary: '',
        isLowConfidence: true,
    };
}

/**
 * Check if an intent result should trigger escalation.
 * @param {IntentResult} intentResult
 * @param {number} failureCount
 * @returns {boolean}
 */
export function shouldEscalate(intentResult, failureCount = 0) {
    return (
        intentResult.requiresEscalation ||
        intentResult.intent === INTENTS.ESCALATION ||
        (intentResult.sentiment === 'frustrated' && failureCount >= 2) ||
        failureCount >= 3
    );
}
