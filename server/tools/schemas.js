/**
 * Tool JSON schemas — passed to OpenAI as the `tools` parameter.
 * Each schema follows the OpenAI function calling spec.
 */

export const toolSchemas = [
    {
        type: 'function',
        function: {
            name: 'check_order_status',
            description:
                'Look up the status of a customer order by order ID or email. Use when the user asks about their order, shipment, or delivery.',
            parameters: {
                type: 'object',
                properties: {
                    order_id: {
                        type: 'string',
                        description: 'The order ID to look up (e.g. ORD-12345)',
                    },
                    email: {
                        type: 'string',
                        description: 'Customer email address to look up orders by (alternative to order_id)',
                    },
                },
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'book_appointment',
            description:
                'Create a booking or appointment for the customer. Use when the user wants to schedule a call, meeting, or service.',
            parameters: {
                type: 'object',
                properties: {
                    slot: {
                        type: 'string',
                        description: 'ISO 8601 datetime with timezone (e.g. 2026-03-15T10:00:00-05:00)',
                    },
                    email: {
                        type: 'string',
                        description: 'Customer email for confirmation',
                    },
                    phone: {
                        type: 'string',
                        description: 'Customer phone for SMS confirmation (optional)',
                    },
                    appointment_type: {
                        type: 'string',
                        enum: ['support_call', 'sales_demo', 'onboarding', 'callback'],
                        description: 'Type of appointment',
                    },
                    notes: {
                        type: 'string',
                        description: 'Any additional notes for the appointment',
                    },
                },
                required: ['slot', 'email'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'lookup_customer',
            description:
                'Retrieve customer profile and account information. Use to verify identity, retrieve account status, or get recent activity.',
            parameters: {
                type: 'object',
                properties: {
                    identifier_type: {
                        type: 'string',
                        enum: ['email', 'phone', 'account_id'],
                        description: 'Type of identifier to use for lookup',
                    },
                    identifier_value: {
                        type: 'string',
                        description: 'The value to look up (email address, phone number, or account ID)',
                    },
                },
                required: ['identifier_type', 'identifier_value'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'search_knowledge_base',
            description:
                'Search the product knowledge base for answers to customer questions, how-to guides, or troubleshooting steps.',
            parameters: {
                type: 'object',
                properties: {
                    query: {
                        type: 'string',
                        description: 'The search query in natural language',
                    },
                    category: {
                        type: 'string',
                        enum: ['faq', 'troubleshooting', 'pricing', 'onboarding', 'billing', 'all'],
                        description: 'Knowledge base category to search within',
                        default: 'all',
                    },
                    top_k: {
                        type: 'integer',
                        description: 'Number of results to return (default 3)',
                        default: 3,
                    },
                },
                required: ['query'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'send_sms',
            description:
                'Send an SMS to the customer with information such as confirmation numbers, links, or summaries. Use when asked or when information is too long to speak aloud.',
            parameters: {
                type: 'object',
                properties: {
                    phone: {
                        type: 'string',
                        description: 'Destination phone number in E.164 format',
                    },
                    message: {
                        type: 'string',
                        description: 'SMS message content (max 160 characters)',
                    },
                },
                required: ['phone', 'message'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'escalate_to_human',
            description:
                'Transfer the call to a human agent. Use when the user is frustrated, the issue is complex, or the user requests a human.',
            parameters: {
                type: 'object',
                properties: {
                    reason: {
                        type: 'string',
                        description: 'Brief reason for escalation (for agent context)',
                    },
                    priority: {
                        type: 'string',
                        enum: ['normal', 'high', 'urgent'],
                        default: 'normal',
                    },
                    department: {
                        type: 'string',
                        enum: ['billing', 'technical', 'sales', 'general'],
                        default: 'general',
                    },
                    summary: {
                        type: 'string',
                        description: 'Summary of conversation so far, for the human agent',
                    },
                },
                required: ['reason', 'summary'],
            },
        },
    },
];

/**
 * Get all schemas (for LLM tool parameter)
 */
export function getAllSchemas() {
    return toolSchemas;
}

/**
 * Get schema by name
 * @param {string} name
 */
export function getSchema(name) {
    return toolSchemas.find(s => s.function.name === name) || null;
}
