/**
 * KNOWLEDGE BASE HANDLER (in-memory KB with keyword search)
 * Replace with a real vector search (Pinecone, Weaviate, pgvector, etc.)
 */

const KB_ARTICLES = [
    {
        id: 'kb-001',
        category: 'faq',
        title: 'How to reset your password',
        content:
            'To reset your password: go to the login page, click "Forgot Password", enter your email, and follow the link sent to your inbox. The link expires in 24 hours.',
        keywords: ['password', 'reset', 'forgot', 'login', 'access'],
    },
    {
        id: 'kb-002',
        category: 'billing',
        title: 'How billing works',
        content:
            'We bill on the 1st of each month. Your invoice is sent by email 3 days before the charge. You can view all invoices in Account > Billing. We accept all major credit cards.',
        keywords: ['billing', 'invoice', 'charge', 'payment', 'credit card'],
    },
    {
        id: 'kb-003',
        category: 'troubleshooting',
        title: 'App not loading or crashing',
        content:
            'If the app is not loading: clear your browser cache, try a different browser, disable extensions, or check our status page at status.acmecorp.com. If the issue persists, contact support.',
        keywords: ['crash', 'loading', 'not working', 'error', 'bug', 'broken', 'slow'],
    },
    {
        id: 'kb-004',
        category: 'pricing',
        title: 'Pricing plans',
        content:
            'We offer three plans: Starter at $19/mo (1 user), Pro at $49/mo (5 users), and Enterprise at custom pricing (unlimited users). All plans include a 14-day free trial.',
        keywords: ['pricing', 'price', 'cost', 'plan', 'starter', 'pro', 'enterprise', 'trial'],
    },
    {
        id: 'kb-005',
        category: 'onboarding',
        title: 'Getting started guide',
        content:
            'After signing up: verify your email, complete your profile, connect your first integration, and invite your team. Our onboarding wizard guides you through each step automatically.',
        keywords: ['getting started', 'onboarding', 'setup', 'start', 'begin', 'new account', 'signup'],
    },
    {
        id: 'kb-006',
        category: 'billing',
        title: 'How to cancel your subscription',
        content:
            'To cancel: go to Account > Subscription > Cancel Plan. You keep access until the end of your billing period. We do not offer prorated refunds for partial months.',
        keywords: ['cancel', 'cancellation', 'end subscription', 'stop', 'terminate'],
    },
];

/**
 * Search knowledge base with simple keyword matching.
 * @param {{ query: string, category?: string, top_k?: number }}
 * @returns {Promise<object>}
 */
export async function searchKnowledgeBase({ query, category = 'all', top_k = 3 }) {
    await delay(80);

    const queryLower = query.toLowerCase();
    const queryWords = queryLower.split(/\s+/);

    let articles = KB_ARTICLES;

    // Filter by category
    if (category && category !== 'all') {
        articles = articles.filter(a => a.category === category);
    }

    // Score by keyword overlap
    const scored = articles.map(article => {
        const matchCount = article.keywords.filter(kw =>
            queryWords.some(qw => kw.includes(qw) || qw.includes(kw))
        ).length;
        return { ...article, score: matchCount };
    });

    const results = scored
        .filter(a => a.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, top_k)
        .map(({ id, title, content, category }) => ({ id, title, content, category }));

    return {
        found: results.length > 0,
        results,
        query,
        total: results.length,
    };
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
