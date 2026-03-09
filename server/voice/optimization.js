import { config } from '../../config/index.js';

/**
 * Truncate AI response for voice delivery.
 * Caps at MAX_RESPONSE_WORDS words; offers to SMS remaining content.
 *
 * @param {string} text
 * @param {number} [maxWords]
 * @returns {string}
 */
export function truncateForVoice(text, maxWords) {
    if (!text) return '';
    const limit = maxWords || config.voice.maxResponseWords;
    const words = text.trim().split(/\s+/);

    if (words.length <= limit) return text.trim();

    const truncated = words.slice(0, limit).join(' ');
    // End cleanly at last sentence boundary within the window
    const lastPeriod = Math.max(
        truncated.lastIndexOf('. '),
        truncated.lastIndexOf('! '),
        truncated.lastIndexOf('? '),
    );

    const clean = lastPeriod > limit * 0.6
        ? truncated.slice(0, lastPeriod + 1)
        : truncated;

    return `${clean} I can send the full details to your email or phone if you'd like.`;
}

/**
 * Strip markdown formatting that is unnatural when spoken aloud.
 * @param {string} text
 * @returns {string}
 */
export function stripMarkdown(text) {
    return text
        .replace(/#{1,6}\s+/g, '')        // Headers
        .replace(/\*{1,2}([^*]+)\*{1,2}/g, '$1')  // Bold/italic
        .replace(/`[^`]+`/g, (m) => m.slice(1, -1)) // Inline code
        .replace(/^\s*[-*•]\s+/gm, '')    // Bullet points
        .replace(/^\s*\d+\.\s+/gm, '')    // Numbered lists
        .replace(/\n{2,}/g, '. ')         // Paragraph breaks → pause
        .replace(/\n/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/**
 * Detect if audio chunk amplitude suggests the user is speaking (barge-in detection).
 * Works on raw PCM 16-bit little-endian buffers.
 *
 * @param {Buffer} audioChunk
 * @returns {boolean}
 */
export function detectBargeIn(audioChunk) {
    if (!audioChunk || audioChunk.length < 2) return false;

    const threshold = config.voice.bargeInAmplitudeThreshold;
    const samples = audioChunk.length / 2;
    let sumSquares = 0;

    for (let i = 0; i < audioChunk.length - 1; i += 2) {
        const sample = audioChunk.readInt16LE(i) / 32768;
        sumSquares += sample * sample;
    }

    const rms = Math.sqrt(sumSquares / samples);
    return rms > threshold;
}

/**
 * Format a date string for natural voice delivery.
 * @param {string|Date} date
 * @returns {string}
 */
export function formatDateForVoice(date) {
    return new Date(date).toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
    });
}

/**
 * Format a currency amount for voice.
 * @param {number} amount
 * @param {string} [currency]
 * @returns {string}
 */
export function formatCurrencyForVoice(amount, currency = 'USD') {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
}

/**
 * Check if text contains content that should not be read aloud
 * (URLs, long reference numbers, etc.)
 *
 * @param {string} text
 * @returns {boolean}
 */
export function hasUnspokenContent(text) {
    const urlPattern = /https?:\/\/\S+/;
    const longNumberPattern = /\b\d{8,}\b/;
    return urlPattern.test(text) || longNumberPattern.test(text);
}
