import { logger } from '../utils/logger.js';
import { addToolResult } from '../services/conversationManager.js';

// Import all tool handlers
import { checkOrderStatus } from './handlers/orderStatus.js';
import { bookAppointment } from './handlers/bookAppointment.js';
import { lookupCustomer } from './handlers/lookupCustomer.js';
import { searchKnowledgeBase } from './handlers/searchKnowledgeBase.js';
import { sendSMS } from './handlers/sendSMS.js';
import { escalateToHuman } from './handlers/escalateHuman.js';

/**
 * Registry mapping tool names to handler functions
 */
const TOOL_REGISTRY = {
    check_order_status: checkOrderStatus,
    book_appointment: bookAppointment,
    lookup_customer: lookupCustomer,
    search_knowledge_base: searchKnowledgeBase,
    send_sms: sendSMS,
    escalate_to_human: escalateToHuman,
};

/**
 * Execute one or many LLM tool calls in parallel.
 *
 * @param {Array<{id, type, function: {name, arguments}}>} toolCalls  - From OpenAI delta
 * @param {string} callId - Current conversation session ID
 * @returns {Promise<Array<{toolCallId, name, result?, error?}>>}
 */
export async function executeToolCalls(toolCalls, callId) {
    const executions = toolCalls.map(async (tc) => {
        const toolName = tc.function?.name;
        const handler = TOOL_REGISTRY[toolName];

        if (!handler) {
            logger.warn('toolOrchestrator.unknown_tool', { toolName });
            return { toolCallId: tc.id, name: toolName, error: `Unknown tool: ${toolName}` };
        }

        let args;
        try {
            args = JSON.parse(tc.function.arguments || '{}');
        } catch {
            return { toolCallId: tc.id, name: toolName, error: 'Invalid JSON arguments' };
        }

        const start = Date.now();
        try {
            const result = await handler(args);
            const latency = Date.now() - start;

            logger.info('toolOrchestrator.success', { toolName, latency_ms: latency });

            const outcome = { toolCallId: tc.id, name: toolName, result };
            if (callId) await addToolResult(callId, { name: toolName, result });
            return outcome;
        } catch (err) {
            logger.error('toolOrchestrator.error', { toolName, error: err.message });

            // Retry once
            try {
                const result = await handler(args);
                return { toolCallId: tc.id, name: toolName, result };
            } catch (retryErr) {
                const outcome = { toolCallId: tc.id, name: toolName, error: retryErr.message };
                if (callId) await addToolResult(callId, { name: toolName, error: retryErr.message });
                return outcome;
            }
        }
    });

    return Promise.all(executions);
}

/**
 * Format tool results into LLM tool messages for the next prompt.
 * @param {Array} results
 * @returns {Array<{role, tool_call_id, content}>}
 */
export function formatToolMessages(results) {
    return results.map(r => ({
        role: 'tool',
        tool_call_id: r.toolCallId,
        content: r.error
            ? JSON.stringify({ error: r.error })
            : JSON.stringify(r.result),
    }));
}

/**
 * Check if any tool call resulted in a human escalation
 * @param {Array} results
 * @returns {boolean}
 */
export function hasEscalation(results) {
    return results.some(r => r.name === 'escalate_to_human' && !r.error);
}
