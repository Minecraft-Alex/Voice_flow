/**
 * knowledgeBase.js
 *
 * RAG pipeline: parse documents → chunk → embed → store → query.
 *
 * In-memory store keyed by profileId.
 * Each profile holds an array of document entries:
 *   { docId, filename, chunks: [{ text, embedding }] }
 *
 * Supported formats: PDF, TXT, Markdown, DOCX/DOC.
 */

import { createRequire } from 'module';
import mammoth from 'mammoth';
import OpenAI from 'openai';
import { config } from '../../config/index.js';
import { logger } from '../utils/logger.js';

// pdf-parse is a CommonJS-only package; use createRequire to load it in ESM
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');

const openai = new OpenAI({ apiKey: config.openai.apiKey });

// ── In-memory store ───────────────────────────────────────────────────────────
// Map<profileId, Map<docId, { filename, chunks: [{ text, embedding }] }>>
const kbStore = new Map();

const CHUNK_SIZE = 400;          // ~400 words per chunk
const CHUNK_OVERLAP = 50;        // word overlap between adjacent chunks
const SIMILARITY_THRESHOLD = 0.60; // minimum cosine similarity to include in results
const EMBEDDING_MODEL = 'text-embedding-3-small';

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Parse raw document buffer into plain text.
 * @param {Buffer} buffer
 * @param {string} originalName  - original filename (used to detect type)
 * @returns {Promise<string>}
 */
export async function parseDocument(buffer, originalName) {
    const ext = originalName.split('.').pop().toLowerCase();

    switch (ext) {
        case 'pdf': {
            const result = await pdfParse(buffer);
            return result.text;
        }
        case 'docx':
        case 'doc': {
            const result = await mammoth.extractRawText({ buffer });
            return result.value;
        }
        case 'txt':
        case 'md':
        case 'markdown':
        default:
            return buffer.toString('utf-8');
    }
}

/**
 * Ingest a document into the KB for a profile.
 * Chunks, embeds, and stores.
 *
 * @param {string} profileId
 * @param {string} docId        - unique identifier (e.g. uuid)
 * @param {string} filename     - original filename for display
 * @param {string} text         - parsed plain text
 * @returns {Promise<number>}   - number of chunks ingested
 */
export async function ingestDocument(profileId, docId, filename, text) {
    const chunks = chunkText(text);
    if (chunks.length === 0) {
        throw new Error('Document produced no usable chunks after parsing.');
    }

    logger.info('knowledgeBase.ingest.start', { profileId, docId, filename, chunks: chunks.length });

    // Batch-embed all chunks
    const embeddings = await embedBatch(chunks);

    const docs = kbStore.get(profileId) || new Map();
    docs.set(docId, { filename, chunks: chunks.map((text, i) => ({ text, embedding: embeddings[i] })) });
    kbStore.set(profileId, docs);

    logger.info('knowledgeBase.ingest.done', { profileId, docId, chunks: chunks.length });
    return chunks.length;
}

/**
 * Query the KB for the most relevant chunks to a user query.
 *
 * @param {string} profileId
 * @param {string} query
 * @param {number} [topK=3]
 * @returns {Promise<string>}  - concatenated relevant passages, or '' if nothing found
 */
export async function queryKB(profileId, query, topK = 3) {
    const docs = kbStore.get(profileId);
    if (!docs || docs.size === 0) return '';

    let queryEmbedding;
    try {
        queryEmbedding = await embedSingle(query);
    } catch (err) {
        logger.error('knowledgeBase.query.embed_error', { error: err.message });
        return '';
    }

    // Collect all chunks across all documents with cosine score
    const scored = [];
    for (const [, doc] of docs) {
        for (const chunk of doc.chunks) {
            const score = cosineSimilarity(queryEmbedding, chunk.embedding);
            if (score >= SIMILARITY_THRESHOLD) {
                scored.push({ text: chunk.text, score });
            }
        }
    }

    if (scored.length === 0) return '';

    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, topK);

    logger.info('knowledgeBase.query.results', { profileId, topK: top.length, topScore: top[0]?.score?.toFixed(3) });

    return top.map(r => r.text).join('\n\n---\n\n');
}

/**
 * Delete a document from the KB.
 * @param {string} profileId
 * @param {string} docId
 * @returns {boolean} true if found and deleted
 */
export function deleteDocument(profileId, docId) {
    const docs = kbStore.get(profileId);
    if (!docs) return false;
    const deleted = docs.delete(docId);
    if (docs.size === 0) kbStore.delete(profileId);
    return deleted;
}

/**
 * List all documents for a profile.
 * @param {string} profileId
 * @returns {Array<{ docId, filename, chunkCount }>}
 */
export function getDocumentList(profileId) {
    const docs = kbStore.get(profileId);
    if (!docs) return [];
    return Array.from(docs.entries()).map(([docId, doc]) => ({
        docId,
        filename: doc.filename,
        chunkCount: doc.chunks.length,
    }));
}

/**
 * Check whether a profile has any KB documents.
 * @param {string} profileId
 * @returns {boolean}
 */
export function hasKB(profileId) {
    const docs = kbStore.get(profileId);
    return !!(docs && docs.size > 0);
}

// ── Private Helpers ───────────────────────────────────────────────────────────

/**
 * Split text into overlapping word-based chunks.
 */
function chunkText(text) {
    const words = text.split(/\s+/).filter(w => w.length > 0);
    const chunks = [];
    let start = 0;

    while (start < words.length) {
        const end = Math.min(start + CHUNK_SIZE, words.length);
        chunks.push(words.slice(start, end).join(' '));
        if (end === words.length) break;
        start += CHUNK_SIZE - CHUNK_OVERLAP;
    }
    return chunks;
}

/**
 * Embed a single string.
 */
async function embedSingle(text) {
    const response = await openai.embeddings.create({
        model: EMBEDDING_MODEL,
        input: text.slice(0, 8000), // token safety limit
    });
    return response.data[0].embedding;
}

/**
 * Embed a batch of strings in a single API call.
 */
async function embedBatch(texts) {
    const response = await openai.embeddings.create({
        model: EMBEDDING_MODEL,
        input: texts.map(t => t.slice(0, 8000)),
    });
    // API returns embeddings in the same order as input
    return response.data.map(d => d.embedding);
}

/**
 * Cosine similarity between two unit-normalised vectors.
 */
function cosineSimilarity(a, b) {
    let dot = 0, magA = 0, magB = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        magA += a[i] * a[i];
        magB += b[i] * b[i];
    }
    const mag = Math.sqrt(magA) * Math.sqrt(magB);
    return mag === 0 ? 0 : dot / mag;
}
