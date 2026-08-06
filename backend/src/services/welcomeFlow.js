import { sendTextMessage, sendInteractiveMessage } from './whatsapp.js';

export async function handleWelcomeFlow(tenantId, phone, conversation, messageType, bodyText, payloadId, setting) {
    const state = conversation.bot_state?.welcome_flow || {};
    
    // Process based on current state
    if (state.status === 'awaiting_menu_choice') {
        const choice = payloadId || (messageType === 'text' ? bodyText.trim() : '');
        
        if (choice === 'welcome_demo' || choice === '3') {
            await updateWelcomeState(conversation, { status: 'awaiting_demo_name' });
            const result = await sendTextMessage(phone, "Great! Please share your name.", setting);
            return { action: 'handled', result, text: "Great! Please share your name." };
        } else if (choice === 'welcome_product_info' || choice === '1') {
            await clearWelcomeState(conversation);
            return { action: 'forward_to_llm', query: 'Product Information' };
        } else if (choice === 'welcome_price_list' || choice === '2') {
            await clearWelcomeState(conversation);
            return { action: 'forward_to_llm', query: 'Price List' };
        } else if (choice === 'welcome_talk_sales' || choice === '4') {
            await clearWelcomeState(conversation);
            return { action: 'handoff', reason: 'customer_selected_talk_to_sales' };
        } else {
            // Customer typed something else instead of picking a menu option.
            // We can clear the flow and let the normal Smart Responder handle it.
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
        conversation.bot_paused = true;
        conversation.handoff_reason = `demo_requested_by_${name}_from_${city}`;
        await conversation.save();
        
        const text = "Thanks! Our sales team will contact you shortly to schedule your free demo.";
        const result = await sendTextMessage(phone, text, setting);
        return { action: 'handled_with_handoff', result, text: text, reason: conversation.handoff_reason };
    }

    return null;
}

export async function sendWelcomeMenu(phone, setting, conversation) {
    const greetingText = `👋 Welcome to ${setting.name || 'Narmada Essence'}! 🌸 Thank you for contacting us. We offer premium fragrance solutions for homes, offices, hotels, restaurants, retail stores, and commercial spaces.\nHow can we help you today?`;
    const textBody = `${greetingText}\n\n1. Product Information\n2. Price List\n3. Book a Free Demo\n4. Talk to Sales`;
    
    const interactivePayload = {
        type: "list",
        header: { type: "text", text: `Welcome to ${setting.name || 'Narmada Essence'}! 👋` },
        body: { text: greetingText },
        footer: { text: "Select an option" },
        action: {
            button: "View Options",
            sections: [
                {
                    title: "Main Menu",
                    rows: [
                        { id: "welcome_product_info", title: "Product Information", description: "Learn about our products" },
                        { id: "welcome_price_list", title: "Price List", description: "View our pricing" },
                        { id: "welcome_demo", title: "Book a Free Demo", description: "Schedule a demo" },
                        { id: "welcome_talk_sales", title: "Talk to Sales", description: "Connect with our team" }
                    ]
                }
            ]
        }
    };
    
    await updateWelcomeState(conversation, { status: 'awaiting_menu_choice' });
    
    try {
        const result = await sendInteractiveMessage(phone, interactivePayload, setting);
        return { result, text: textBody, type: 'interactive' };
    } catch (err) {
        console.warn('[WelcomeFlow] Interactive list failed, falling back to text menu.', err.message);
        const result = await sendTextMessage(phone, textBody, setting);
        return { result, text: textBody, type: 'text' };
    }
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
