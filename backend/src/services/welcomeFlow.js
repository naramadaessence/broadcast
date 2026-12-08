import { sendTextMessage, sendInteractiveMessage, sendMediaMessage } from './whatsapp.js';
import WhatsAppChatMessage from '../models/WhatsAppChatMessage.js';
import { emitToTenant } from './websocket.js';

// Welcome flow: welcome text -> 7 catalogue photos -> Home / Office question ->
// size question -> matching product photos -> Free Demo / Talk to Sales.
// Reminders while the customer has not replied live in welcomeReminders.js.

export const WELCOME_TEXT = `Hello! I’m from Narmada Essence.

Could you please let me know where you’re looking to use the air freshener — at home, in an office, showroom, gym, hotel, or any other space?

This will help us suggest the right fragrance and solution for your space.`;

export const SPACE_QUESTION_TEXT = 'Is this for your home, or for an office / professional space?';
export const SIZE_QUESTION_TEXT = 'Roughly how big is the area you want to fragrance?';
export const NEXT_STEP_TEXT = 'Would you like a free demo, or would you prefer to speak with our sales team?';

// A customer whose last message is older than this gets the welcome flow again.
export const RETURNING_CUSTOMER_GAP_MS = 7 * 24 * 60 * 60 * 1000;

export const SIZE_UNDER_500 = 'under_500';
export const SIZE_500_PLUS = '500_plus';

// Photos are served from frontend/public/welcome (route in vercel.json).
export const CATALOGUE_PRODUCTS = [
    { file: 'ne-001-automatic-fragrance-dispenser.jpg', caption: 'NE 001 – Automatic Fragrance Dispenser', size: SIZE_UNDER_500 },
    { file: 'ne-002-modern-fragrance-dispenser.jpg', caption: 'NE 002 – Modern Fragrance Dispenser', size: SIZE_UNDER_500 },
    { file: 'ne-004-refined-dispenser.jpg', caption: 'NE 004 – Refined Dispenser', size: SIZE_UNDER_500 },
    { file: 'ne-004-luxe-dispenser.jpg', caption: 'NE 004 – Luxe Dispenser', size: SIZE_UNDER_500 },
    { file: 'ne-005-elegant-smart-home-diffuser.jpg', caption: 'NE 005 – Elegant Smart Home Diffuser', size: SIZE_500_PLUS },
    { file: 'ne-005-premium-living-diffuser.jpg', caption: 'NE 005 – Premium Living Diffuser', size: SIZE_500_PLUS },
    { file: 'ne-006-luxury-smart-fragrance-diffuser.jpg', caption: 'NE 006 – Luxury Smart Fragrance Diffuser', size: SIZE_500_PLUS },
];

const SIZE_LABELS = { [SIZE_UNDER_500]: 'under 500 sq ft', [SIZE_500_PLUS]: '500 sq ft or more' };

export const SPACE_QUESTION_PAYLOAD = {
    type: 'button',
    body: { text: SPACE_QUESTION_TEXT },
    action: {
        buttons: [
            { type: 'reply', reply: { id: 'space_home', title: 'Home' } },
            { type: 'reply', reply: { id: 'space_office', title: 'Office / Business' } },
        ],
    },
};
const SPACE_QUESTION_FALLBACK = `${SPACE_QUESTION_TEXT}\n\n1. Home\n2. Office / Business`;

const SIZE_QUESTION_PAYLOAD = {
    type: 'button',
    body: { text: SIZE_QUESTION_TEXT },
    action: {
        buttons: [
            { type: 'reply', reply: { id: 'size_under_500', title: 'Under 500 sq ft' } },
            { type: 'reply', reply: { id: 'size_500_plus', title: '500 sq ft or more' } },
        ],
    },
};
const SIZE_QUESTION_FALLBACK = `${SIZE_QUESTION_TEXT}\n\n1. Under 500 sq ft\n2. 500 sq ft or more`;

const NEXT_STEP_PAYLOAD = {
    type: 'button',
    body: { text: NEXT_STEP_TEXT },
    action: {
        buttons: [
            { type: 'reply', reply: { id: 'welcome_demo', title: 'Free Demo' } },
            { type: 'reply', reply: { id: 'welcome_talk_sales', title: 'Talk to Sales' } },
        ],
    },
};
const NEXT_STEP_FALLBACK = `${NEXT_STEP_TEXT}\n\n1. Free Demo\n2. Talk to Sales`;

const OFFICE_PATTERN = /\b(office|offices|showroom|show room|gym|hotel|shop|store|clinic|salon|spa|restaurant|cafe|hospital|school|college|bank|business|professional|commercial|reception|lobby|workplace|studio|mall|boutique|banquet|resort|corporate|company|factory|warehouse)\b|ऑफिस|दुकान|ઓફિસ|દુકાન/i;
const HOME_PATTERN = /\b(home|house|flat|apartment|bedroom|living room|villa|bhk|residence|ghar)\b|घर|ઘર/i;

export function shouldStartWelcomeFlow({ previousInboundAt, now = new Date() }) {
    if (!previousInboundAt) return true;
    return new Date(now).getTime() - new Date(previousInboundAt).getTime() >= RETURNING_CUSTOMER_GAP_MS;
}

export function classifySpace(choice) {
    const value = String(choice || '').trim();
    if (!value) return null;
    if (value === 'space_home' || value === '1') return 'Home';
    if (value === 'space_office' || value === 'space_showroom' || value === '2') return 'Office';
    if (OFFICE_PATTERN.test(value)) return 'Office';
    if (HOME_PATTERN.test(value)) return 'Home';
    return null;
}

export function classifySize(choice) {
    const value = String(choice || '').trim().toLowerCase();
    if (!value) return null;
    if (value === 'size_under_500' || value === '1') return SIZE_UNDER_500;
    if (value === 'size_500_plus' || value === '2') return SIZE_500_PLUS;
    if (/\b(under|less than|below)\s*500\b/.test(value)) return SIZE_UNDER_500;
    if (/\b500\s*(\+|plus|or more|and above|above)/.test(value) || /\b(more than|above|over)\s*500\b/.test(value)) return SIZE_500_PLUS;

    const numberMatch = value.match(/(\d[\d,]*(?:\.\d+)?)/);
    const looksLikeArea = /\b(sq|sqft|square|feet|ft)\b|sq\.?\s*ft/.test(value) || /^\d[\d,]*(?:\.\d+)?$/.test(value);
    if (numberMatch && looksLikeArea) {
        const area = Number(numberMatch[1].replace(/,/g, ''));
        if (area > 0) return area < 500 ? SIZE_UNDER_500 : SIZE_500_PLUS;
    }
    if (/\b(small|compact)\b/.test(value)) return SIZE_UNDER_500;
    if (/\b(big|large|huge)\b/.test(value)) return SIZE_500_PLUS;
    return null;
}

export function productsForSize(size) {
    return CATALOGUE_PRODUCTS.filter((product) => product.size === size);
}

export function publicBaseUrlFromRequest(req) {
    let host = req?.headers?.['x-forwarded-host'] || req?.headers?.host || process.env.APP_DOMAIN || '';
    host = String(host).split(',')[0].trim();
    if (host.includes('localhost') && process.env.APP_DOMAIN) host = process.env.APP_DOMAIN;
    const protocol = host.includes('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https';
    return `${protocol}://${host}`;
}

export function productImageUrl(baseUrl, product) {
    return `${String(baseUrl).replace(/\/+$/, '')}/welcome/${product.file}`;
}

// Sends one message and records it in the Chat Inbox. Interactive messages fall
// back to plain text when Meta rejects them. Returns the send result or null.
export async function sendLoggedMessage(ctx, { kind, text, imageUrl, interactive, fallbackText }) {
    const { tenantId, conversation, phone, setting } = ctx;
    let result = null;
    let loggedType = kind;
    let loggedText = text;
    try {
        if (kind === 'image') result = await sendMediaMessage(phone, 'image', imageUrl, text, setting);
        else if (kind === 'interactive') result = await sendInteractiveMessage(phone, interactive, setting);
        else result = await sendTextMessage(phone, text, setting);
    } catch (err) {
        console.warn(`[WelcomeFlow] ${kind} send failed:`, err.message);
        if (kind === 'interactive' && fallbackText) {
            try {
                result = await sendTextMessage(phone, fallbackText, setting);
                loggedType = 'text';
                loggedText = fallbackText;
            } catch (fallbackErr) {
                console.warn('[WelcomeFlow] Text fallback failed:', fallbackErr.message);
            }
        }
    }

    if (result && result.messageId) {
        await WhatsAppChatMessage.create({
            tenant_id: tenantId,
            conversation_id: conversation._id,
            direction: 'outbound',
            message_type: loggedType,
            body: loggedText,
            provider_message_id: result.messageId,
            status: 'sent',
        });
        conversation.last_message_text = String(loggedText || '').substring(0, 100);
        conversation.last_message_at = new Date();
        conversation.unread_count = 0;
        emitToTenant(tenantId, 'chat_updated', { type: 'new_message', conversationId: conversation._id.toString() });
    }
    return result;
}

function hasRecentCatalogue(state, now) {
    if (!state?.catalogue_sent_at) return false;
    if (!['awaiting_space', 'awaiting_size'].includes(state.status)) return false;
    return new Date(now).getTime() - new Date(state.catalogue_sent_at).getTime() < 24 * 60 * 60 * 1000;
}

// Steps 1-3: welcome text, 7 catalogue photos, Home / Office question.
export async function startWelcomeFlow({ tenantId, phone, conversation, setting, baseUrl, now = new Date() }) {
    const ctx = { tenantId, conversation, phone, setting };

    await sendLoggedMessage(ctx, { kind: 'text', text: WELCOME_TEXT });
    for (const product of CATALOGUE_PRODUCTS) {
        await sendLoggedMessage(ctx, { kind: 'image', text: product.caption, imageUrl: productImageUrl(baseUrl, product) });
    }
    await sendLoggedMessage(ctx, { kind: 'interactive', text: SPACE_QUESTION_TEXT, interactive: SPACE_QUESTION_PAYLOAD, fallbackText: SPACE_QUESTION_FALLBACK });

    await setWelcomeState(conversation, {
        status: 'awaiting_space',
        started_at: new Date(now),
        catalogue_sent_at: new Date(),
        reminders_active: true,
        last_reminder_slot: 0,
    });
    return { action: 'handled', result: null, text: WELCOME_TEXT, type: 'text' };
}

// Called for greetings ("hi", "menu"). Re-asks the open question instead of
// resending all photos if the catalogue went out in the last 24 hours.
export async function sendWelcomeMenu(phone, setting, conversation, { baseUrl, now = new Date() } = {}) {
    const tenantId = conversation.tenant_id;
    const state = conversation.bot_state?.welcome_flow || {};
    if (hasRecentCatalogue(state, now)) {
        const ctx = { tenantId, conversation, phone, setting };
        if (state.status === 'awaiting_size') {
            await sendLoggedMessage(ctx, { kind: 'interactive', text: SIZE_QUESTION_TEXT, interactive: SIZE_QUESTION_PAYLOAD, fallbackText: SIZE_QUESTION_FALLBACK });
        } else {
            await sendLoggedMessage(ctx, { kind: 'interactive', text: SPACE_QUESTION_TEXT, interactive: SPACE_QUESTION_PAYLOAD, fallbackText: SPACE_QUESTION_FALLBACK });
        }
        await conversation.save();
        return { action: 'handled', result: null, text: SPACE_QUESTION_TEXT, type: 'interactive' };
    }
    return startWelcomeFlow({ tenantId, phone, conversation, setting, baseUrl, now });
}

export async function handleWelcomeFlow(tenantId, phone, conversation, messageType, bodyText, payloadId, setting, baseUrl) {
    const state = conversation.bot_state?.welcome_flow || {};
    const ctx = { tenantId, conversation, phone, setting };
    const choice = payloadId || (messageType === 'text' ? String(bodyText || '').trim() : '');

    // Steps 3-4: Home / Office answer. Older chats may still hold the previous
    // flow's 'awaiting_space_choice' state.
    if (state.status === 'awaiting_space' || state.status === 'awaiting_space_choice') {
        const space = classifySpace(choice);
        if (!space) {
            // Not a recognised answer: let the AI reply, keep the buttons usable.
            await updateWelcomeState(conversation, { reminders_active: false });
            return { action: 'fallback' };
        }
        await sendLoggedMessage(ctx, { kind: 'interactive', text: SIZE_QUESTION_TEXT, interactive: SIZE_QUESTION_PAYLOAD, fallbackText: SIZE_QUESTION_FALLBACK });
        await updateWelcomeState(conversation, { status: 'awaiting_size', space, reminders_active: false });
        return { action: 'handled', result: null, text: SIZE_QUESTION_TEXT };
    }

    // Steps 4-5: size answer -> matching products -> demo / sales buttons.
    if (state.status === 'awaiting_size') {
        const size = classifySize(choice);
        if (!size) {
            const space = classifySpace(payloadId);
            if (space) {
                // Tapped an older Home / Office button: take the new space, ask size again.
                await sendLoggedMessage(ctx, { kind: 'interactive', text: SIZE_QUESTION_TEXT, interactive: SIZE_QUESTION_PAYLOAD, fallbackText: SIZE_QUESTION_FALLBACK });
                await updateWelcomeState(conversation, { space, reminders_active: false });
                return { action: 'handled', result: null, text: SIZE_QUESTION_TEXT };
            }
            await updateWelcomeState(conversation, { reminders_active: false });
            return { action: 'fallback' };
        }

        const spaceLabel = state.space === 'Home' ? 'home' : 'office / professional space';
        const introText = `Here are our best options for your ${spaceLabel} (${SIZE_LABELS[size]}):`;
        await sendLoggedMessage(ctx, { kind: 'text', text: introText });
        for (const product of productsForSize(size)) {
            await sendLoggedMessage(ctx, { kind: 'image', text: product.caption, imageUrl: productImageUrl(baseUrl, product) });
        }
        await sendLoggedMessage(ctx, { kind: 'interactive', text: NEXT_STEP_TEXT, interactive: NEXT_STEP_PAYLOAD, fallbackText: NEXT_STEP_FALLBACK });
        await updateWelcomeState(conversation, {
            status: 'awaiting_next_step',
            size,
            machine: `${size}_sqft_range`,
            reminders_active: false,
        });
        return { action: 'handled', result: null, text: introText };
    }

    if (state.status === 'awaiting_next_step') {
        if (choice === 'welcome_demo' || choice === '1') {
            await updateWelcomeState(conversation, { status: 'awaiting_demo_name' });
            const result = await sendTextMessage(phone, "Great! Please share your name.", setting);
            return { action: 'handled', result, text: "Great! Please share your name." };
        } else if (choice === 'welcome_talk_sales' || choice === '2') {
            await clearWelcomeState(conversation);
            return { action: 'handoff', reason: `customer_selected_talk_to_sales_for_${state.machine || 'unknown_machine'}_in_${state.space || 'unknown_space'}` };
        } else {
            await clearWelcomeState(conversation);
            return { action: 'fallback' };
        }
    }

    if (state.status === 'awaiting_demo_name') {
        if (messageType !== 'text') return { action: 'ignore' }; // Wait for text

        const name = bodyText.trim();
        await updateWelcomeState(conversation, { status: 'awaiting_demo_city', name: name });
        const text = `Thank you, ${name}. Please share your city.`;
        const result = await sendTextMessage(phone, text, setting);
        return { action: 'handled', result, text: text };
    }

    if (state.status === 'awaiting_demo_city') {
        if (messageType !== 'text') return { action: 'ignore' };

        const name = state.name;
        const city = bodyText.trim();

        await clearWelcomeState(conversation);

        // Mark for handoff
        conversation.needs_human = true;
        conversation.handoff_reason = `demo_requested_by_${name}_from_${city}_for_${state.machine || 'unknown_machine'}_in_${state.space || 'unknown_space'}`;
        await conversation.save();

        const text = "Thanks! Our sales team will contact you shortly to schedule your free demo.";
        const result = await sendTextMessage(phone, text, setting);
        return { action: 'handled_with_handoff', result, text: text, reason: conversation.handoff_reason };
    }

    // Any other leftover state from the previous flow (e.g. awaiting_machine_choice).
    if (state.status) {
        await clearWelcomeState(conversation);
        return { action: 'fallback' };
    }

    return null;
}

async function setWelcomeState(conversation, welcomeFlow) {
    conversation.bot_state = { ...(conversation.bot_state || {}), welcome_flow: welcomeFlow };
    conversation.markModified('bot_state');
    await conversation.save();
}

export async function updateWelcomeState(conversation, patch) {
    const current = conversation.bot_state?.welcome_flow || {};
    conversation.bot_state = {
        ...(conversation.bot_state || {}),
        welcome_flow: { ...current, ...patch }
    };
    conversation.markModified('bot_state');
    await conversation.save();
}

export async function clearWelcomeState(conversation) {
    if (conversation.bot_state && conversation.bot_state.welcome_flow) {
        delete conversation.bot_state.welcome_flow;
        conversation.markModified('bot_state');
        await conversation.save();
    }
}
