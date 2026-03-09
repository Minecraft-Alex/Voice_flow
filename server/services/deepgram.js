import { createClient, LiveTranscriptionEvents } from '@deepgram/sdk';
import { config } from '../../config/index.js';
import { logger } from '../utils/logger.js';

const deepgram = createClient(config.deepgram.apiKey);

/**
 * Transcribe a single audio buffer (REST API — for uploaded audio chunks)
 * @param {Buffer} audioBuffer
 * @param {string} [mimeType='audio/webm']
 * @returns {Promise<{ transcript: string, confidence: number, words: Array }>}
 */
export async function transcribeOnce(audioBuffer, mimeType = 'audio/webm') {
    const start = Date.now();
    try {
        const { result, error } = await deepgram.listen.prerecorded.transcribeFile(
            audioBuffer,
            {
                model: config.deepgram.model,
                language: config.deepgram.language,
                smart_format: true,
                punctuate: true,
                diarize: false,
                utterances: false,
            }
        );

        if (error) throw error;

        const channel = result?.results?.channels?.[0];
        const alternative = channel?.alternatives?.[0];
        const transcript = alternative?.transcript || '';
        const confidence = alternative?.confidence || 0;
        const words = alternative?.words || [];

        logger.info('deepgram.transcribeOnce', {
            latency_ms: Date.now() - start,
            confidence,
            word_count: words.length,
        });

        return { transcript, confidence, words };
    } catch (err) {
        logger.error('deepgram.transcribeOnce.error', { error: err.message });
        throw err;
    }
}

/**
 * Open a real-time streaming transcription session.
 * Returns an object with send(audioChunk) and close() methods,
 * plus an onTranscript(cb) callback registration.
 *
 * @param {object} options
 * @param {function} options.onTranscript  - Called with { transcript, confidence, isFinal }
 * @param {function} [options.onError]     - Called on error
 * @param {string}   [options.language]    - Override language
 * @returns {{ send: function, close: function }}
 */
export function createStreamingSession({ onTranscript, onError, language }) {
    const connection = deepgram.listen.live({
        model: config.deepgram.model,
        language: language || config.deepgram.language,
        smart_format: true,
        punctuate: true,
        interim_results: true,
        utterance_end_ms: 1000,
        vad_events: true,
        endpointing: config.deepgram.endpointingMs,
    });

    connection.on(LiveTranscriptionEvents.Open, () => {
        logger.debug('deepgram.streaming.open');
    });

    connection.on(LiveTranscriptionEvents.Transcript, (data) => {
        const alt = data?.channel?.alternatives?.[0];
        if (!alt) return;

        const transcript = alt.transcript?.trim();
        const confidence = alt.confidence || 0;
        const isFinal = data.is_final || false;

        if (transcript) {
            onTranscript({ transcript, confidence, isFinal });
        }
    });

    connection.on(LiveTranscriptionEvents.UtteranceEnd, () => {
        logger.debug('deepgram.streaming.utterance_end');
    });

    connection.on(LiveTranscriptionEvents.Error, (err) => {
        logger.error('deepgram.streaming.error', { error: err?.message });
        if (onError) onError(err);
    });

    connection.on(LiveTranscriptionEvents.Close, () => {
        logger.debug('deepgram.streaming.closed');
    });

    return {
        send: (audioChunk) => {
            if (connection.getReadyState() === 1) {
                connection.send(audioChunk);
            }
        },
        close: () => {
            connection.requestClose();
        },
    };
}

/**
 * Check if STT result meets confidence threshold
 * @param {number} confidence
 * @returns {boolean}
 */
export function isConfident(confidence) {
    return confidence >= config.deepgram.confidenceThreshold;
}
