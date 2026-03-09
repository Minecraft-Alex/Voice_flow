import OpenAI from 'openai';
import { config } from '../../config/index.js';
import { logger } from '../utils/logger.js';

const openai = new OpenAI({ apiKey: config.openai.apiKey });

/**
 * Run a non-streaming chat completion.
 *
 * @param {Array<{role: string, content: string}>} messages
 * @param {object} [options]
 * @returns {Promise<{ content: string, toolCalls: Array|null, usage: object }>}
 */
export async function chat(messages, options = {}) {
    const start = Date.now();
    const model = options.model || config.openai.model;

    try {
        const response = await openai.chat.completions.create({
            model,
            messages,
            tools: options.tools || undefined,
            tool_choice: options.tools ? 'auto' : undefined,
            temperature: options.temperature ?? config.openai.temperature,
            max_tokens: options.maxTokens ?? config.openai.maxTokens,
        });

        const choice = response.choices[0];
        const content = choice.message.content || '';
        const toolCalls = choice.message.tool_calls || null;

        logger.info('openai.chat', {
            model,
            latency_ms: Date.now() - start,
            prompt_tokens: response.usage?.prompt_tokens,
            completion_tokens: response.usage?.completion_tokens,
            has_tool_calls: !!toolCalls,
        });

        return { content, toolCalls, usage: response.usage };
    } catch (err) {
        // Failover to fallback model
        if (model === config.openai.model) {
            logger.warn('openai.chat.failover', { from: model, to: config.openai.fallbackModel, error: err.message });
            return chat(messages, { ...options, model: config.openai.fallbackModel });
        }
        logger.error('openai.chat.error', { error: err.message });
        throw err;
    }
}

/**
 * Run a streaming chat completion.
 * Yields content delta strings and accumulates tool_call chunks.
 *
 * @param {Array} messages
 * @param {object} [options]
 * @param {function} options.onContent  - Called with each text delta string
 * @param {function} options.onToolCall - Called with completed tool call objects
 * @returns {Promise<{ fullContent: string, toolCalls: Array }>}
 */
export async function chatStream(messages, options = {}) {
    const start = Date.now();
    const model = options.model || config.openai.model;

    try {
        const stream = await openai.chat.completions.create({
            model,
            messages,
            tools: options.tools || undefined,
            tool_choice: options.tools ? 'auto' : undefined,
            temperature: options.temperature ?? config.openai.temperature,
            max_tokens: options.maxTokens ?? config.openai.maxTokens,
            stream: true,
        });

        let fullContent = '';
        let firstToken = true;
        const toolCallAccumulator = {};

        for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta;
            if (!delta) continue;

            // Handle content
            if (delta.content) {
                if (firstToken) {
                    logger.info('openai.stream.first_token', { latency_ms: Date.now() - start });
                    firstToken = false;
                }
                fullContent += delta.content;
                if (options.onContent) options.onContent(delta.content);
            }

            // Accumulate tool call chunks
            if (delta.tool_calls) {
                for (const tc of delta.tool_calls) {
                    const idx = tc.index;
                    if (!toolCallAccumulator[idx]) {
                        toolCallAccumulator[idx] = {
                            id: tc.id || '',
                            type: tc.type || 'function',
                            function: { name: '', arguments: '' },
                        };
                    }
                    if (tc.id) toolCallAccumulator[idx].id = tc.id;
                    if (tc.function?.name) toolCallAccumulator[idx].function.name += tc.function.name;
                    if (tc.function?.arguments) toolCallAccumulator[idx].function.arguments += tc.function.arguments;
                }
            }
        }

        const toolCalls = Object.values(toolCallAccumulator);
        if (toolCalls.length > 0 && options.onToolCall) {
            options.onToolCall(toolCalls);
        }

        logger.info('openai.stream.complete', {
            model,
            total_latency_ms: Date.now() - start,
            content_length: fullContent.length,
            tool_calls: toolCalls.length,
        });

        return { fullContent, toolCalls };
    } catch (err) {
        if (model === config.openai.model) {
            logger.warn('openai.stream.failover', { from: model, to: config.openai.fallbackModel });
            return chatStream(messages, { ...options, model: config.openai.fallbackModel });
        }
        logger.error('openai.stream.error', { error: err.message });
        throw err;
    }
}

/**
 * Simple JSON-mode completion for structured outputs (intent, etc.)
 * @param {Array} messages
 * @returns {Promise<object>} parsed JSON
 */
export async function chatJSON(messages) {
    const { content } = await chat(messages, {
        model: config.openai.model,
        temperature: 0.1,
        maxTokens: 200,
    });
    try {
        // Strip markdown code fences if present
        const cleaned = content.replace(/```json\n?|\n?```/g, '').trim();
        return JSON.parse(cleaned);
    } catch {
        logger.warn('openai.chatJSON.parse_error', { raw: content.slice(0, 200) });
        return null;
    }
}
