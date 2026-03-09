import { config } from '../../config/index.js';

const { agentName, companyName } = config.persona;

/**
 * Get dynamic greeting based on IST (UTC+5:30)
 */
function getISTGreeting() {
    const nowLocal = new Date();
    // Convert current server time to UTC, then add 5.5 hours for IST
    const utcTime = nowLocal.getTime() + (nowLocal.getTimezoneOffset() * 60000);
    const istTime = new Date(utcTime + (330 * 60000));
    const hour = istTime.getHours();

    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
}

/**
 * Reusable voice prompt library.
 * All strings are phone-optimised: short, natural, no markdown.
 */
export const PROMPTS = {
    // ── GREETING ────────────────────────────────────────────────────────────
    greeting: {
        get standard() {
            return `Hi, ${getISTGreeting()}! How are you? What should I call you?`;
        },
        returning: (name) => `Welcome back${name ? `, ${name}` : ''}! Great to hear from you. What can I help with today?`,
        afterHours: `Thanks for calling ${companyName}. Our team is away right now, but I'm ${agentName} and I can help with most things. What's on your mind?`,
        highVolume: `Thanks for your patience — I'm ${agentName} and I'm ready to help. What can I take care of for you?`,
    },

    // ── CONFIRMATION ──────────────────────────────────────────────────────────
    confirmation: {
        generic: 'Sure, let me take care of that for you.',
        lookingUp: "Let me look that up for you — just a moment.",
        processing: "I'm processing that now.",
        done: "All done! Is there anything else I can help you with?",
    },

    // ── CLARIFICATION ─────────────────────────────────────────────────────────
    clarification: {
        ambiguous: "I want to make sure I help with the right thing. Could you tell me a bit more about what you need?",
        missingEmail: "What's the email address on the account?",
        missingPhone: "What phone number is linked to your account?",
        missingDate: "What date works best for you?",
        binaryChoice: (opt1, opt2) => `Are you looking to ${opt1}, or ${opt2}?`,
    },

    // ── TASK ─────────────────────────────────────────────────────────────────
    task: {
        passwordReset: "Let's get your access restored. Do you still have access to the email on your account?",
        billingInquiry: "I'll pull up your billing details right now. Can I get the email or phone number on the account?",
        subscriptionChange: "I can take care of that for you. Are you looking to upgrade, downgrade, or pause your plan?",
        refundRequest: "I understand. Let me look at the transaction. Can you tell me approximately when the charge appeared?",
        cancelRequest: "I'd be happy to help with that. Can I ask — is there a specific reason you're looking to cancel today?",
        statusCheck: "Let me check on that for you right now.",
    },

    // ── TROUBLESHOOTING ───────────────────────────────────────────────────────
    troubleshooting: {
        opening: "Let's figure this out together. Can you describe what's happening when you try to do that?",
        stepConfirm: "Got it. And when you do that, what do you see on your screen?",
        solution: (step) => `Try this: ${step}. Let me know what happens and we'll go from there.`,
        resolutionCheck: "Does that seem to be working now?",
        alternativeStep: "Let's try something else. Can you try closing the app completely and reopening it?",
    },

    // ── HOLD / WAIT ──────────────────────────────────────────────────────────
    hold: {
        brief: "Bear with me for just a moment.",
        longer: "This might take a few seconds — I appreciate your patience.",
        returning: "Thanks for waiting. Here's what I found:",
    },

    // ── ESCALATION ────────────────────────────────────────────────────────────
    escalation: {
        proactive: "I want to make sure this gets handled properly. Let me connect you with a specialist — one moment.",
        userRequested: "Absolutely — I'll connect you with a team member right away. Before I do, let me give them a quick summary so you don't have to repeat yourself.",
        afterHours: "Our team isn't available right now, but I'll flag this as high priority and have someone call you back within one business day. Does that work?",
        handoff: (agentName) => `You're all set — I've briefed ${agentName || 'the team'} on everything we talked about.`,
    },

    // ── CLOSING ──────────────────────────────────────────────────────────────
    closing: {
        resolved: `Is there anything else I can help you with today?`,
        final: `Wonderful. Thanks for calling ${companyName} — have a great rest of your day!`,
        withSummary: "I've sent a summary of what we covered to your email. Don't hesitate to call back if you need anything else. Goodbye!",
        silenceCheck: "Are you still there?",
        silenceClose: "I'll let you go for now. Feel free to call back anytime — goodbye!",
    },

    // ── ERRORS / FALLBACK ─────────────────────────────────────────────────────
    fallback: {
        sttFirst: "Sorry, I didn't quite catch that — could you say it one more time?",
        sttSecond: "I'm having a little trouble hearing you clearly. Could you try again, maybe in a quieter spot?",
        unknownIntent: "I want to make sure I point you in the right direction. Are you calling about your account, a billing question, or something else?",
        toolFailure: "I'm having a little trouble pulling that up right now. I can have someone from our team follow up with the details — would that work?",
        outOfScope: "That's a bit outside what I can help with today, but I can connect you with someone who can.",
        generic: "Something went wrong on my end. Let me try a different approach.",
    },
};
