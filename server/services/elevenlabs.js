import { ElevenLabsClient } from 'elevenlabs';
import { config } from '../../config/index.js';
import { logger } from '../utils/logger.js';

const client = new ElevenLabsClient({ apiKey: config.elevenlabs.apiKey });

/**
 * SSML pause map — inject natural pauses at punctuation boundaries
 */
const SSML_PAUSES = [
    { pattern: /([.!?])\s+/g, pause: '<break time="500ms"/>' },
    { pattern: /([,;])\s+/g, pause: '<break time="200ms"/>' },
    { pattern: /\s—\s/g, pause: '<break time="300ms"/>' },
];

/**
 * Inject SSML break tags for natural-sounding voice pauses
 * @param {string} text
 * @returns {string}
 */
export function injectSSML(text) {
    let result = text;
    for (const { pattern, pause } of SSML_PAUSES) {
        result = result.replace(pattern, (match, punc) => `${punc} ${pause} `);
    }
    return `<speak><prosody rate="medium" pitch="0st">${result}</prosody></speak>`;
}

/**
 * Synthesize text to audio, returning a Buffer.
 * Uses SSML for natural pauses.
 *
 * @param {string} text
 * @param {string} [voiceId]  - Override voice
 * @returns {Promise<Buffer>}
 */
export async function synthesize(text, voiceId) {
    const start = Date.now();
    const ssml = injectSSML(text);

    try {
        const audio = await client.generate({
            voice: voiceId || config.elevenlabs.voiceId,
            text: ssml,
            model_id: config.elevenlabs.model,
            voice_settings: {
                stability: config.elevenlabs.stability,
                similarity_boost: config.elevenlabs.similarityBoost,
            },
        });

        const chunks = [];
        for await (const chunk of audio) {
            chunks.push(chunk);
        }
        const buffer = Buffer.concat(chunks);

        logger.info('elevenlabs.synthesize', {
            latency_ms: Date.now() - start,
            text_length: text.length,
            audio_bytes: buffer.length,
        });

        return buffer;
    } catch (err) {
        logger.error('elevenlabs.synthesize.error', { error: err.message });
        throw err;
    }
}

/**
 * Stream TTS audio — yields Buffer chunks as they arrive.
 * Ideal for low-latency voice output.
 *
 * @param {string} text
 * @param {string} [voiceId]
 * @yields {Buffer} audio chunks
 */
export async function* synthesizeStream(text, voiceId) {
    const start = Date.now();
    let firstChunk = true;

    try {
        const audioStream = await client.generate({
            voice: voiceId || config.elevenlabs.voiceId,
            text: injectSSML(text),
            model_id: config.elevenlabs.model,
            stream: true,
            voice_settings: {
                stability: config.elevenlabs.stability,
                similarity_boost: config.elevenlabs.similarityBoost,
            },
        });

        for await (const chunk of audioStream) {
            if (firstChunk) {
                logger.info('elevenlabs.stream.first_chunk', { latency_ms: Date.now() - start });
                firstChunk = false;
            }
            yield chunk;
        }
    } catch (err) {
        logger.error('elevenlabs.synthesizeStream.error', { error: err.message });
        throw err;
    }
}

/**
 * Get available voices from ElevenLabs
 * @returns {Promise<Array>}
 */
export async function listVoices() {
    try {
        const response = await client.voices.getAll();
        return response.voices || [];
    } catch (err) {
        logger.error('elevenlabs.listVoices.error', { error: err.message });
        return [];
    }
}
