import { v4 as uuidv4 } from 'uuid';

/**
 * BOOKING HANDLER (mock calendar/booking system)
 * Replace with Calendly, Cal.com, or your own booking API.
 */
export async function bookAppointment({ slot, email, phone, appointment_type = 'support_call', notes }) {
    await delay(150);

    // Validate slot is in the future
    const slotDate = new Date(slot);
    if (isNaN(slotDate.getTime())) {
        throw new Error('Invalid appointment slot datetime');
    }

    const confirmationId = `APPT-${uuidv4().slice(0, 8).toUpperCase()}`;

    return {
        success: true,
        confirmation_id: confirmationId,
        slot: slotDate.toISOString(),
        appointment_type,
        email,
        phone: phone || null,
        notes: notes || null,
        message: `Appointment confirmed for ${slotDate.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        })}. Confirmation ID: ${confirmationId}.`,
    };
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
