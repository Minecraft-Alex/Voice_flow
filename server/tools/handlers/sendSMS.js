/**
 * SMS HANDLER (mock — replace with Twilio / Vonage / AWS SNS)
 */
export async function sendSMS({ phone, message }) {
    await delay(100);

    if (!phone || !message) {
        throw new Error('phone and message are required');
    }

    // Truncate to 160 chars (standard SMS)
    const smsBody = message.slice(0, 160);

    // TODO: Replace with real SMS provider:
    // const client = twilio(process.env.TWILIO_SID, process.env.TWILIO_AUTH_TOKEN);
    // await client.messages.create({ from: process.env.TWILIO_PHONE, to: phone, body: smsBody });

    console.log(`[SMS MOCK] → ${phone}: ${smsBody}`);

    return {
        success: true,
        to: phone,
        message: smsBody,
        sent_at: new Date().toISOString(),
    };
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
