import { PROMPTS } from '../prompts/library.js';
import { config } from '../../config/index.js';
import { logger } from '../utils/logger.js';

/**
 * Handle STT failure — low confidence or empty transcript.
 *
 * @param {object} session
 * @param {number} [failCount]
 * @returns {{ text: string, action: string }}
 */
export function handleSTTFallback(session, failCount = 1) {
    logger.warn('fallback.stt', { callId: session.callId, failCount });

    if (failCount >= config.voice.maxFallbackAttempts) {
        return {
            text: PROMPTS.escalation.proactive,
            action: 'escalate',
        };
    }

    const text = failCount === 1
        ? PROMPTS.fallback.sttFirst
        : PROMPTS.fallback.sttSecond;

    return { text, action: 'retry_stt' };
}

/**
 * Handle unknown intent / low confidence classification.
 *
 * @param {object} session
 * @param {number} [failCount]
 * @returns {{ text: string, action: string }}
 */
export function handleIntentFallback(session, failCount = 1) {
    logger.warn('fallback.intent', { callId: session.callId, failCount });

    if (failCount >= config.voice.maxFallbackAttempts) {
        return {
            text: PROMPTS.escalation.proactive,
            action: 'escalate',
        };
    }

    return {
        text: PROMPTS.fallback.unknownIntent,
        action: 'retry_intent',
    };
}

/**
 * Handle external tool / API call failure.
 *
 * @param {string} toolName
 * @param {object} session
 * @returns {{ text: string, action: string }}
 */
export function handleToolFallback(toolName, session) {
    logger.warn('fallback.tool', { callId: session?.callId, toolName });

    if (toolName === 'llm') {
        return {
            text: "I'm having a little trouble processing that right now. Could you give me just a moment, or would you prefer I connect you with a team member?",
            action: 'retry_llm',
        };
    }

    return {
        text: PROMPTS.fallback.toolFailure,
        action: 'offer_callback',
    };
}

/**
 * Handle user barge-in (interruption during AI playback).
 * The TTS should already be stopped by the time this runs.
 *
 * @returns {{ text: string, action: string }}
 */
export function handleBargeIn() {
    logger.debug('fallback.barge_in');
    return {
        text: 'Of course — go ahead.',
        action: 'listen',
    };
}

/**
 * Handle caller silence timeout.
 *
 * @param {number} silenceMs - How long the caller has been silent
 * @returns {{ text: string, action: 'prompt'|'close' }}
 */
export function handleSilence(silenceMs) {
    if (silenceMs < 8000) {
        return { text: PROMPTS.closing.silenceCheck, action: 'prompt' };
    }
    return { text: PROMPTS.closing.silenceClose, action: 'close' };
}

/**
 * Handle out-of-scope / policy violation.
 * @returns {{ text: string, action: string }}
 */
export function handleOutOfScope() {
    return { text: PROMPTS.fallback.outOfScope, action: 'redirect' };
}
