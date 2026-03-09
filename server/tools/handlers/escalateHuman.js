import { updateState } from '../../services/conversationManager.js';

/**
 * HUMAN ESCALATION HANDLER
 * Marks session as escalated and returns transfer metadata.
 * Integrate with your telephony platform (Vapi, Twilio, etc.) to actually transfer.
 */
export async function escalateToHuman({ reason, summary, priority = 'normal', department = 'general' }) {
    await delay(50);

    // TODO: Trigger actual call transfer via your telephony API
    // e.g. vapi.calls.transfer(callId, { destination: agentQueue[department] })

    console.log(`[ESCALATION] Priority: ${priority} | Dept: ${department} | Reason: ${reason}`);

    return {
        escalated: true,
        priority,
        department,
        reason,
        summary,
        estimated_wait_minutes: priority === 'urgent' ? 2 : priority === 'high' ? 5 : 10,
        message: `Transferring to ${department} team. Estimated wait: ${priority === 'urgent' ? '~2' : priority === 'high' ? '~5' : '~10'} minutes.`,
    };
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
