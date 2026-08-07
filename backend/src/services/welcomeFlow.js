import { sendTextMessage, sendInteractiveMessage } from './whatsapp.js';

export async function handleWelcomeFlow(tenantId, phone, conversation, messageType, bodyText, payloadId, setting) {
    const state = conversation.bot_state?.welcome_flow || {};
    
    // Process based on current state
    if (state.status === 'awaiting_space_choice') {
        const choice = payloadId || (messageType === 'text' ? bodyText.trim() : '');
        
        let spaceType = '';
        if (choice === 'space_office' || choice === '1' || choice.toLowerCase() === 'office') spaceType = 'Office';
        else if (choice === 'space_showroom' || choice === '2' || choice.toLowerCase() === 'showroom') spaceType = 'Showroom';
        else if (choice === 'space_home' || choice === '3' || choice.toLowerCase() === 'home') spaceType = 'Home';
        
        if (spaceType) {
            let machinesText = `Here are the top recommended machines for your ${spaceType}:\n`;
            if (spaceType === 'Office') {
                machinesText += `🔹 *AromaPro 500* - Ideal for small to medium offices.\n🔹 *ScentTower Pro* - For large open workspaces.`;
            } else if (spaceType === 'Showroom') {
                machinesText += `🔹 *ScentTower Pro* - High coverage for large areas.\n🔹 *Aroma HVAC System* - Seamless integration for uniform scent.`;
            } else if (spaceType === 'Home') {
                machinesText += `🔹 *AromaMini* - Perfect for bedrooms and living rooms.\n🔹 *AromaPro 200* - Elegant design for common areas.`;
            }
            
            await sendTextMessage(phone, machinesText, setting);
            
            const nextStepText = `What would you like to do next?\n\n1. Book a Free Demo\n2. Talk to Sales`;
            const interactivePayload = {
                type: "button",
                body: { text: "Would you like a free demo or to speak with our sales team?" },
                action: {
                    buttons: [
                        { type: "reply", reply: { id: "welcome_demo", title: "Free Demo" } },
                        { type: "reply", reply: { id: "welcome_talk_sales", title: "Talk to Sales" } }
                    ]
                }
            };
            
            await updateWelcomeState(conversation, { status: 'awaiting_next_step', space: spaceType });
            
            try {
                await sendInteractiveMessage(phone, interactivePayload, setting);
            } catch (err) {
                console.warn('[WelcomeFlow] Interactive button failed, falling back to text.', err.message);
                await sendTextMessage(phone, nextStepText, setting);
            }
            return { action: 'handled', text: machinesText };
        } else {
            // Customer typed something else instead of picking a menu option.
            // We can clear the flow and let the normal Smart Responder handle it.
            await clearWelcomeState(conversation);
            return { action: 'fallback' };
        }
    }
    
    if (state.status === 'awaiting_next_step') {
        const choice = payloadId || (messageType === 'text' ? bodyText.trim() : '');
        
        if (choice === 'welcome_demo' || choice === '1') {
            await updateWelcomeState(conversation, { status: 'awaiting_demo_name' });
            const result = await sendTextMessage(phone, "Great! Please share your name.", setting);
            return { action: 'handled', result, text: "Great! Please share your name." };
        } else if (choice === 'welcome_talk_sales' || choice === '2') {
            await clearWelcomeState(conversation);
            return { action: 'handoff', reason: `customer_selected_talk_to_sales_for_${state.space || 'unknown'}` };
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
    const greetingText = `👋 Welcome to ${setting.name || 'Narmada Essence'}! 🌸 Thank you for contacting us. We offer premium fragrance solutions for homes, offices, hotels, restaurants, retail stores, and commercial spaces.\n\nWhere are you looking to install our fragrance machines?`;
    const textBody = `${greetingText}\n\n1. Office\n2. Showroom\n3. Home`;
    
    const interactivePayload = {
        type: "list",
        header: { type: "text", text: `Welcome to ${setting.name || 'Narmada Essence'}! 👋` },
        body: { text: "Where are you looking to install our fragrance machines?" },
        footer: { text: "Select an option" },
        action: {
            button: "Select Space",
            sections: [
                {
                    title: "Space Type",
                    rows: [
                        { id: "space_office", title: "Office", description: "Fragrance for office" },
                        { id: "space_showroom", title: "Showroom", description: "Fragrance for showroom" },
                        { id: "space_home", title: "Home", description: "Fragrance for home" }
                    ]
                }
            ]
        }
    };
    
    await updateWelcomeState(conversation, { status: 'awaiting_space_choice' });
    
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
