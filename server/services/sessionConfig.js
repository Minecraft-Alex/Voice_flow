/**
 * sessionConfig.js
 *
 * In-memory store for named configuration profiles.
 * Each profile holds:
 *   - systemPrompt: string | null  (user-defined agent personality)
 *
 * Knowledge base chunks are stored separately in knowledgeBase.js.
 * The "mode" is derived here based on what's available.
 */

import { hasKB } from './knowledgeBase.js';
import { logger } from '../utils/logger.js';

// Map<profileId, { systemPrompt: string|null }>
const profileStore = new Map();

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Save or update the system prompt for a profile.
 * Passing null or empty string clears the prompt.
 * @param {string} profileId
 * @param {string|null} text
 */
export function setSystemPrompt(profileId, text) {
    const existing = profileStore.get(profileId) || {};
    const prompt = text?.trim() || null;
    profileStore.set(profileId, { ...existing, systemPrompt: prompt });
    logger.info('sessionConfig.prompt.set', { profileId, length: prompt?.length ?? 0 });
}

/**
 * Get the system prompt for a profile.
 * @param {string} profileId
 * @returns {string|null}
 */
export function getSystemPrompt(profileId) {
    return profileStore.get(profileId)?.systemPrompt ?? null;
}

/**
 * Derive the agent mode for a profile:
 *   'general'  — system prompt only (or nothing)
 *   'ir'       — knowledge base only
 *   'hybrid'   — both system prompt AND knowledge base
 *
 * @param {string} profileId
 * @returns {'general'|'ir'|'hybrid'}
 */
export function getMode(profileId) {
    const hasPrompt = !!(profileStore.get(profileId)?.systemPrompt);
    const hasKb = hasKB(profileId);

    if (hasPrompt && hasKb) return 'hybrid';
    if (hasKb) return 'ir';
    return 'general';
}

/**
 * Get a summary of the profile state (for the API response).
 * @param {string} profileId
 * @returns {{ profileId, hasSystemPrompt, mode }}
 */
export function getProfileSummary(profileId) {
    return {
        profileId,
        hasSystemPrompt: !!(profileStore.get(profileId)?.systemPrompt),
        systemPromptPreview: profileStore.get(profileId)?.systemPrompt?.slice(0, 120) ?? null,
        mode: getMode(profileId),
    };
}

/**
 * Delete a profile entirely.
 * @param {string} profileId
 */
export function deleteProfile(profileId) {
    profileStore.delete(profileId);
    logger.info('sessionConfig.profile.deleted', { profileId });
}
