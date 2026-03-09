/**
 * CUSTOMER LOOKUP HANDLER (mock CRM)
 * Replace with your CRM (Salesforce, HubSpot, Intercom, etc.)
 */
export async function lookupCustomer({ identifier_type, identifier_value }) {
    await delay(100);

    const customers = {
        'john@example.com': {
            account_id: 'ACC-001',
            name: 'John Smith',
            email: 'john@example.com',
            phone: '+15551234567',
            plan: 'Pro',
            status: 'active',
            since: '2024-01-15',
            next_invoice_date: '2026-04-01',
            next_invoice_amount: '$49.00',
            open_tickets: 0,
        },
        '+15551234567': {
            account_id: 'ACC-001',
            name: 'John Smith',
            email: 'john@example.com',
            phone: '+15551234567',
            plan: 'Pro',
            status: 'active',
            since: '2024-01-15',
            next_invoice_date: '2026-04-01',
            next_invoice_amount: '$49.00',
        },
        'ACC-001': {
            account_id: 'ACC-001',
            name: 'John Smith',
            email: 'john@example.com',
            phone: '+15551234567',
            plan: 'Pro',
            status: 'active',
        },
    };

    const customer = customers[identifier_value];
    if (customer) {
        return { found: true, customer };
    }

    return {
        found: false,
        message: `No customer found with ${identifier_type}: ${identifier_value}`,
    };
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
