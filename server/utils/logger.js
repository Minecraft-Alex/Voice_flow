import { createLogger, format, transports } from 'winston';
import { config } from '../../config/index.js';

const { combine, timestamp, json, colorize, simple } = format;

// ── PII Masking ─────────────────────────────────────────────────────────────
const EMAIL_PATTERN = /\b[\w.+-]+@[\w-]+\.\w+\b/g;
const PHONE_PATTERN = /\b(\+?1?\s?)?(\(?\d{3}\)?[\s.-]?)(\d{3}[\s.-]?\d{4})\b/g;
const CARD_PATTERN = /\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g;

export function maskPII(text) {
    if (typeof text !== 'string') return text;
    return text
        .replace(EMAIL_PATTERN, '[EMAIL]')
        .replace(PHONE_PATTERN, '[PHONE]')
        .replace(CARD_PATTERN, '[CARD]');
}

// Custom format that masks PII in message and metadata
const piiMaskFormat = format((info) => {
    if (info.message) info.message = maskPII(String(info.message));
    if (info.transcript) info.transcript = maskPII(String(info.transcript));
    if (info.response) info.response = maskPII(String(info.response));
    return info;
})();

// ── Logger Instance ──────────────────────────────────────────────────────────
export const logger = createLogger({
    level: config.isDev ? 'debug' : 'info',
    format: combine(
        timestamp({ format: 'ISO' }),
        piiMaskFormat,
        json(),
    ),
    transports: [
        // Console transport
        new transports.Console({
            format: config.isDev
                ? combine(colorize(), simple())
                : combine(timestamp(), json()),
        }),
        // File transport for errors
        new transports.File({
            filename: `${config.analytics.logDir}/error.log`,
            level: 'error',
            maxsize: 10 * 1024 * 1024, // 10MB
            maxFiles: 5,
        }),
        // Combined log
        ...(config.analytics.enableFileLog
            ? [new transports.File({
                filename: `${config.analytics.logDir}/combined.log`,
                maxsize: 20 * 1024 * 1024,
                maxFiles: 10,
            })]
            : []),
    ],
    exceptionHandlers: [
        new transports.File({ filename: `${config.analytics.logDir}/exceptions.log` }),
    ],
    rejectionHandlers: [
        new transports.File({ filename: `${config.analytics.logDir}/rejections.log` }),
    ],
});
