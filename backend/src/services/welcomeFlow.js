import { sendTextMessage, sendInteractiveMessage } from './whatsapp.js';
import Product from '../models/Product.js';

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
            let searchNames = [];
            if (spaceType === 'Office') searchNames = ["Premium Dispenser", "White Premium Dispenser", "Black Premium Dispenser"];
            else if (spaceType === 'Showroom') searchNames = ["Premium Remote Dispenser", "White Premium Automatic Dispenser", "White Premium Diffuser"];
            else if (spaceType === 'Home') searchNames = ["White Mini Premium Diffuser", "Black Mini Premium Diffuser"];

            // Create case-insensitive regexes for the search names to handle casing or extra whitespace in the DB
            let searchRegexes = searchNames.map(n => new RegExp(n.trim().replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&'), 'i'));
            let products = await Product.find({ name: { $in: searchRegexes } }).limit(3);

            if (products.length === 0) {
                // Fallback to searching by space name if exact matches aren't found
                products = await Product.find({
                    name: { $not: /refill/i },
                    $or: [
                        { category: { $regex: spaceType, $options: 'i' } },
                        { description: { $regex: spaceType, $options: 'i' } },
                        { name: { $regex: spaceType, $options: 'i' } }
                    ]
                }).limit(3);
            }
            if (products.length === 0) {
                products = await Product.find({ name: { $not: /refill/i } }).limit(2);
            }

            let machineButtons = [];
            let bodyText = `Here are the top recommended machines for your ${spaceType}. Which one are you interested in?`;

            const shortenName = (name) => {
                if (name === "White Premium Automatic Dispenser") return "White Auto Dispenser";
                if (name === "White Mini Premium Diffuser") return "White Mini Diffuser";
                if (name === "Black Mini Premium Diffuser") return "Black Mini Diffuser";
                if (name === "White Premium Dispenser") return "White Prem Dispenser";
                if (name === "Black Premium Dispenser") return "Black Prem Dispenser";
                if (name === "Premium Remote Dispenser") return "Prem Remote Dispense";
                if (name === "White Premium Diffuser") return "White Prem Diffuser";
                return name.length > 20 ? name.substring(0, 20) : name;
            };

            if (products.length > 0) {
                let optionsText = "";
                machineButtons = products.map((p, index) => {
                    optionsText += `\n${index + 1}. *${p.name}*`;
                    return {
                        type: "reply",
                        reply: {
                            id: `machine_${p._id.toString()}`,
                            title: shortenName(p.name)
                        }
                    };
                });
                bodyText += `\n${optionsText}`;
            } else {
                machineButtons = [
                    { type: "reply", reply: { id: "machine_aromapro", title: "AromaPro" } },
                    { type: "reply", reply: { id: "machine_scenttower", title: "ScentTower" } }
                ];
            }

            const interactivePayload = {
                type: "button",
                body: { text: bodyText },
                action: { buttons: machineButtons }
            };

            await updateWelcomeState(conversation, { status: 'awaiting_machine_choice', space: spaceType });

            try {
                await sendInteractiveMessage(phone, interactivePayload, setting);
            } catch (err) {
                console.warn('[WelcomeFlow] Interactive button failed, falling back to text.', err.message);
                let textFallback = `${bodyText}\n`;
                machineButtons.forEach((b, i) => textFallback += `\n${i + 1}. ${b.reply.title}`);
                await sendTextMessage(phone, textFallback, setting);
            }
            return { action: 'handled', text: bodyText };
        } else {
            // Customer typed something else instead of picking a menu option.
            // We can clear the flow and let the normal Smart Responder handle it.
            await clearWelcomeState(conversation);
            return { action: 'fallback' };
        }
    }

    if (state.status === 'awaiting_machine_choice') {
        const choice = payloadId || (messageType === 'text' ? bodyText.trim() : '');

        let machineName = choice; // fallback
        let productDetails = '';
        let productImageUrl = null;
        let sku = null;
        if (choice.startsWith('machine_') && choice !== 'machine_aromapro' && choice !== 'machine_scenttower') {
            const productId = choice.replace('machine_', '');
            try {
                const product = await Product.findById(productId);
                if (product) {
                    machineName = product.name;
                    sku = product.sku;
                    productDetails = `You selected: *${product.name}*\n`;
                    if (product.description) productDetails += `${product.description}\n`;
                    if (product.mrp && product.mrp > 0) productDetails += `Price: ₹${product.mrp}\n`;
                    
                    if (product.image_url) {
                        productImageUrl = product.image_url;
                    } else if (product.images && product.images.length > 0) {
                        productImageUrl = product.images[0];
                    }
                }
            } catch (e) {
                console.warn('Could not find product for machine choice:', productId);
            }
        } else {
            if (choice === 'machine_aromapro500' || choice.toLowerCase().includes('500')) machineName = 'AromaPro 500';
            else if (choice === 'machine_scenttower' || choice.toLowerCase().includes('tower')) machineName = 'ScentTower Pro';
            else if (choice === 'machine_hvac' || choice.toLowerCase().includes('hvac')) machineName = 'Aroma HVAC System';
            else if (choice === 'machine_aromamini' || choice.toLowerCase().includes('mini')) machineName = 'AromaMini';
            else if (choice === 'machine_aromapro200' || choice.toLowerCase().includes('200')) machineName = 'AromaPro 200';
        }

        await updateWelcomeState(conversation, { status: 'awaiting_next_step', space: state.space, machine: machineName });

        let sentNativeProduct = false;
        if (sku && setting.whatsapp_catalog_id) {
             let safeBodyText = productDetails.replace(/\n{3,}/g, '\n\n');
             if (safeBodyText.length > 900) safeBodyText = safeBodyText.substring(0, 897) + '...';
             const catalogPayload = {
                 type: "product",
                 body: { text: safeBodyText },
                 action: {
                     catalog_id: setting.whatsapp_catalog_id,
                     product_retailer_id: sku
                 }
             };
             try {
                 await sendInteractiveMessage(phone, catalogPayload, setting);
                 sentNativeProduct = true;
             } catch(err) {
                 console.warn("Failed to send Native Catalog message, falling back.", err.message);
             }
        }

        const nextStepText = sentNativeProduct 
            ? `Great choice! Would you like a free demo or to speak with our sales team?`
            : `${productDetails}\nGreat choice! Would you like a free demo or to speak with our sales team?`.trim();
            
        const interactivePayload = {
            type: "button",
            body: { text: nextStepText },
            action: {
                buttons: [
                    { type: "reply", reply: { id: "welcome_demo", title: "Free Demo" } },
                    { type: "reply", reply: { id: "welcome_talk_sales", title: "Talk to Sales" } }
                ]
            }
        };

        if (productImageUrl && !sentNativeProduct) {
            interactivePayload.header = {
                type: "image",
                image: { link: productImageUrl }
            };
        }

        try {
            await sendInteractiveMessage(phone, interactivePayload, setting);
        } catch (err) {
            console.warn('[WelcomeFlow] Interactive button failed, falling back to text.', err.message);
            await sendTextMessage(phone, nextStepText + "\n\n1. Free Demo\n2. Talk to Sales", setting);
        }
        return { action: 'handled', text: nextStepText };
    }

    if (state.status === 'awaiting_next_step') {
        const choice = payloadId || (messageType === 'text' ? bodyText.trim() : '');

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
        conversation.bot_paused = true;
        conversation.handoff_reason = `demo_requested_by_${name}_from_${city}_for_${state.machine || 'unknown_machine'}_in_${state.space || 'unknown_space'}`;
        await conversation.save();

        const text = "Thanks! Our sales team will contact you shortly to schedule your free demo.";
        const result = await sendTextMessage(phone, text, setting);
        return { action: 'handled_with_handoff', result, text: text, reason: conversation.handoff_reason };
    }

    return null;
}

export async function sendWelcomeMenu(phone, setting, conversation) {
    const greetingText = `👋 Welcome to Narmada Essence! 🌸 Thank you for contacting us. We offer premium fragrance solutions for homes, offices, hotels, restaurants, retail stores, and commercial spaces.\n\nWhere are you looking to install our fragrance machines?`;
    const textBody = `${greetingText}\n\n1. Office\n2. Showroom\n3. Home`;

    const interactivePayload = {
        type: "list",
        header: { type: "text", text: "Welcome to Narmada Essence! 👋" },
        body: { text: greetingText },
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
