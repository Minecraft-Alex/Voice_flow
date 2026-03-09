import { createClient } from 'redis';
import { config } from '../../config/index.js';
import { logger } from '../utils/logger.js';

// ── In-memory fallback store ──────────────────────────────────────────────
const memoryStore = new Map();

let redisClient = null;
let redisAvailable = false;

/**
 * Initialize the Redis connection (call once at startup).
 * Falls back to in-memory store if Redis is unavailable or disabled.
 */
export async function initRedis() {
    if (!config.features.redis) {
        logger.info('redis.disabled — using in-memory session store');
        return;
    }

    try {
        redisClient = createClient({ url: config.redis.url });

        redisClient.on('error', (err) => {
            logger.warn('redis.error', { error: err.message });
            redisAvailable = false;
        });

        redisClient.on('ready', () => {
            logger.info('redis.ready');
            redisAvailable = true;
        });

        await redisClient.connect();
    } catch (err) {
        logger.warn('redis.connect.failed — falling back to memory store', { error: err.message });
    }
}

/**
 * Get a session by callId.
 * @param {string} callId
 * @returns {Promise<object|null>}
 */
export async function getSession(callId) {
    if (redisAvailable && redisClient) {
        const raw = await redisClient.get(`session:${callId}`);
        return raw ? JSON.parse(raw) : null;
    }
    return memoryStore.get(callId) || null;
}

/**
 * Create or update a session.
 * @param {string} callId
 * @param {object} data
 */
export async function setSession(callId, data) {
    const payload = { ...data, updatedAt: new Date().toISOString() };
    if (redisAvailable && redisClient) {
        await redisClient.setEx(`session:${callId}`, config.redis.ttl, JSON.stringify(payload));
    } else {
        memoryStore.set(callId, payload);
    }
}

/**
 * Delete a session (call end cleanup).
 * @param {string} callId
 */
export async function deleteSession(callId) {
    if (redisAvailable && redisClient) {
        await redisClient.del(`session:${callId}`);
    } else {
        memoryStore.delete(callId);
    }
}

/**
 * List all active session IDs (memory only — for dev/debug).
 * @returns {string[]}
 */
export function listSessions() {
    return [...memoryStore.keys()];
}

/**
 * Gracefully close Redis connection.
 */
export async function closeRedis() {
    if (redisClient && redisAvailable) {
        await redisClient.quit();
    }
}
