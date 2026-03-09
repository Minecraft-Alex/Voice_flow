/**
 * config.js — REST routes for profile configuration management.
 *
 * POST   /api/config/prompt              — save system prompt for a profile
 * GET    /api/config/prompt/:profileId   — get profile summary + prompt preview
 * POST   /api/config/kb/upload           — upload a document to a profile's KB
 * GET    /api/config/kb/:profileId       — list a profile's KB documents
 * DELETE /api/config/kb/:profileId/:docId — remove a document
 */

import express from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { setSystemPrompt, getProfileSummary } from '../services/sessionConfig.js';
import { parseDocument, ingestDocument, deleteDocument, getDocumentList } from '../services/knowledgeBase.js';
import { logger } from '../utils/logger.js';

const router = express.Router();

// Store uploads in memory (we parse and discard the buffer; no disk needed)
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB max
    fileFilter: (_req, file, cb) => {
        const allowed = [
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/msword',
            'text/plain',
            'text/markdown',
        ];
        // Also accept by extension in case mime is generic
        const ext = file.originalname.split('.').pop().toLowerCase();
        const allowedExt = ['pdf', 'docx', 'doc', 'txt', 'md', 'markdown'];
        if (allowed.includes(file.mimetype) || allowedExt.includes(ext)) {
            cb(null, true);
        } else {
            cb(new Error(`Unsupported file type: ${file.mimetype} (.${ext})`));
        }
    },
});

const DEFAULT_PROFILE = 'default';

// ── Prompt endpoints ──────────────────────────────────────────────────────────

/**
 * POST /api/config/prompt
 * Body: { profileId?, prompt }
 */
router.post('/api/config/prompt', express.json(), (req, res) => {
    try {
        const profileId = req.body.profileId || DEFAULT_PROFILE;
        const { prompt } = req.body;

        if (typeof prompt !== 'string') {
            return res.status(400).json({ error: 'prompt must be a string' });
        }

        setSystemPrompt(profileId, prompt);
        const summary = getProfileSummary(profileId);
        logger.info('config.route.prompt.set', { profileId });
        return res.json({ ok: true, ...summary });
    } catch (err) {
        logger.error('config.route.prompt.error', { error: err.message });
        return res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/config/prompt/:profileId
 */
router.get('/api/config/prompt/:profileId', (req, res) => {
    const summary = getProfileSummary(req.params.profileId);
    return res.json(summary);
});

/**
 * GET /api/config/prompt  (default profile)
 */
router.get('/api/config/prompt', (req, res) => {
    const summary = getProfileSummary(DEFAULT_PROFILE);
    return res.json(summary);
});

// ── Knowledge Base endpoints ──────────────────────────────────────────────────

/**
 * POST /api/config/kb/upload
 * multipart/form-data: file, profileId?
 */
router.post('/api/config/kb/upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        const profileId = req.body.profileId || DEFAULT_PROFILE;
        const docId = uuidv4();
        const filename = req.file.originalname;

        logger.info('config.route.kb.upload.start', { profileId, filename, size: req.file.size });

        // Parse → text
        const text = await parseDocument(req.file.buffer, filename);
        if (!text?.trim()) {
            return res.status(422).json({ error: 'Document is empty or could not be parsed' });
        }

        // Chunk + embed + store
        const chunkCount = await ingestDocument(profileId, docId, filename, text);

        return res.json({
            ok: true,
            docId,
            filename,
            chunkCount,
            profileId,
        });
    } catch (err) {
        logger.error('config.route.kb.upload.error', { error: err.message });
        return res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/config/kb/:profileId  — list documents
 */
router.get('/api/config/kb/:profileId', (req, res) => {
    const docs = getDocumentList(req.params.profileId);
    const summary = getProfileSummary(req.params.profileId);
    return res.json({ ...summary, documents: docs });
});

/**
 * GET /api/config/kb  — list documents for default profile
 */
router.get('/api/config/kb', (req, res) => {
    const docs = getDocumentList(DEFAULT_PROFILE);
    const summary = getProfileSummary(DEFAULT_PROFILE);
    return res.json({ ...summary, documents: docs });
});

/**
 * DELETE /api/config/kb/:profileId/:docId
 */
router.delete('/api/config/kb/:profileId/:docId', (req, res) => {
    const { profileId, docId } = req.params;
    const deleted = deleteDocument(profileId, docId);
    if (!deleted) {
        return res.status(404).json({ error: 'Document not found' });
    }
    const summary = getProfileSummary(profileId);
    return res.json({ ok: true, ...summary });
});

export default router;
