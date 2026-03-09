/**
 * ORDER STATUS HANDLER (mock CRM)
 * Replace with your actual CRM API call.
 */
export async function checkOrderStatus({ order_id, email }) {
    // Simulate API latency
    await delay(120);

    // Mock data
    const orders = {
        'ORD-12345': {
            order_id: 'ORD-12345',
            status: 'shipped',
            carrier: 'FedEx',
            tracking_number: '1Z999AA10123456784',
            estimated_delivery: '2026-03-08',
            items: ['Pro Plan Subscription'],
        },
        'ORD-99999': {
            order_id: 'ORD-99999',
            status: 'processing',
            estimated_delivery: '2026-03-12',
            items: ['Enterprise Plan'],
        },
    };

    if (order_id && orders[order_id]) {
        return { found: true, order: orders[order_id] };
    }

    if (email) {
        return {
            found: true,
            orders: Object.values(orders).slice(0, 2),
            message: `Found 2 orders for ${email}`,
        };
    }

    return { found: false, message: 'No order found with the provided information.' };
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
