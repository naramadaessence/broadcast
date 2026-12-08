import WhatsAppConversation from '../models/WhatsAppConversation.js';
import Setting from '../models/Setting.js';
import { sendLoggedMessage, updateWelcomeState, SPACE_QUESTION_PAYLOAD } from './welcomeFlow.js';

// Reminders after the welcome catalogue while the customer has not replied:
// every 2 hours (only 09:00-21:00 IST), plus a last one 23 hours after the
// customer's last message, just before WhatsApp's 24-hour window closes.
// Triggered every ~10 minutes by an external cron hitting /api/v1/cron/welcome-reminders.

export const REMINDER_TEXT = "Hi! Did you get a chance to look at our range? Tell us if it's for your home or office and we'll suggest the right one.";

const HOUR_MS = 60 * 60 * 1000;
export const REMINDER_SLOTS_HOURS = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 23];
export const FINAL_SLOT_HOURS = 23;
// A slot is only sent if the cron runs within this long after it falls due;
// slots missed at night are skipped rather than sent late.
export const SLOT_TOLERANCE_MS = 20 * 60 * 1000;
// Never send this close to the end of the 24-hour window.
const WINDOW_SAFETY_MS = 5 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_START_HOUR_IST = 9;
const DAY_END_HOUR_IST = 21;
const MAX_CONVERSATIONS_PER_RUN = 50;

export function isDaytimeIST(date) {
    const istHour = new Date(new Date(date).getTime() + IST_OFFSET_MS).getUTCHours();
    return istHour >= DAY_START_HOUR_IST && istHour < DAY_END_HOUR_IST;
}

// Returns the reminder slot (hours after the customer's last message) that should
// be sent now, or null. anchorAt = the customer's last inbound message time.
export function getDueReminderSlot({ anchorAt, now = new Date(), lastSlot = 0 }) {
    const anchorMs = new Date(anchorAt).getTime();
    const nowMs = new Date(now).getTime();
    if (!Number.isFinite(anchorMs) || !Number.isFinite(nowMs)) return null;
    if (nowMs >= anchorMs + 24 * HOUR_MS - WINDOW_SAFETY_MS) return null;
    if (!isDaytimeIST(nowMs)) return null;

    for (let i = REMINDER_SLOTS_HOURS.length - 1; i >= 0; i -= 1) {
        const slot = REMINDER_SLOTS_HOURS[i];
        const dueMs = anchorMs + slot * HOUR_MS;
        if (dueMs > nowMs) continue;
        if (slot <= lastSlot) return null;
        return nowMs - dueMs <= SLOT_TOLERANCE_MS ? slot : null;
    }
    return null;
}

function customerLastMessageAt(conversation) {
    if (!conversation.window_expires_at) return null;
    return new Date(new Date(conversation.window_expires_at).getTime() - 24 * HOUR_MS);
}

export async function runWelcomeReminders({ now = new Date() } = {}) {
    const summary = { checked: 0, sent: 0, stopped: 0, failed: 0 };
    const conversations = await WhatsAppConversation.find({
        'bot_state.welcome_flow.reminders_active': true,
        window_expires_at: { $gt: now },
    }).limit(MAX_CONVERSATIONS_PER_RUN);
    if (conversations.length === 0) return summary;

    const setting = await Setting.findOne({ singletonId: 'admin_settings' }) || await Setting.findOne();
    if (!setting) return summary;

    for (const conversation of conversations) {
        summary.checked += 1;
        const state = conversation.bot_state?.welcome_flow || {};
        const lastCustomerMessageAt = customerLastMessageAt(conversation);
        const catalogueSentAt = state.catalogue_sent_at ? new Date(state.catalogue_sent_at) : null;

        // Customer replied after the catalogue, staff took over, or data is incomplete: stop.
        const replied = lastCustomerMessageAt && catalogueSentAt && lastCustomerMessageAt > catalogueSentAt;
        if (!lastCustomerMessageAt || !catalogueSentAt || replied || conversation.bot_paused || conversation.needs_human) {
            await updateWelcomeState(conversation, { reminders_active: false });
            summary.stopped += 1;
            continue;
        }

        const slot = getDueReminderSlot({ anchorAt: lastCustomerMessageAt, now, lastSlot: state.last_reminder_slot || 0 });
        if (!slot) continue;

        const ctx = { tenantId: conversation.tenant_id, conversation, phone: conversation.phone, setting };
        const result = await sendLoggedMessage(ctx, {
            kind: 'interactive',
            text: REMINDER_TEXT,
            interactive: { ...SPACE_QUESTION_PAYLOAD, body: { text: REMINDER_TEXT } },
            fallbackText: `${REMINDER_TEXT}\n\n1. Home\n2. Office / Business`,
        });
        // Record the slot even on failure so a broken send is not retried every run.
        await updateWelcomeState(conversation, {
            last_reminder_slot: slot,
            reminders_active: slot < FINAL_SLOT_HOURS,
        });
        if (result && result.messageId) summary.sent += 1;
        else summary.failed += 1;
    }
    return summary;
}
