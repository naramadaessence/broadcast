import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..');

const readRepoFile = (relativePath) => readFileSync(resolve(repoRoot, relativePath), 'utf8');
const importFromRepo = (relativePath) => import(pathToFileURL(resolve(repoRoot, relativePath)).href);
const importFromBackend = (relativePath) => import(pathToFileURL(resolve(repoRoot, 'backend', relativePath)).href);

test('MongoDB connection is environment-owned and has no hardcoded Atlas fallback', async () => {
  const databaseSource = readRepoFile('backend/src/database.js');
  const { resolveMongoUri } = await importFromBackend('src/database.js');

  assert.doesNotMatch(databaseSource, /mongodb\+srv:\/\/[^'"\s]+/);
  assert.match(databaseSource, /MONGO_URI is required/);
  assert.equal(
    resolveMongoUri({ MONGO_URI: 'mongodb://127.0.0.1:27017/client_db' }),
    'mongodb://127.0.0.1:27017/client_db'
  );
  assert.throws(
    () => resolveMongoUri({ NODE_ENV: 'production' }),
    /MONGO_URI is required/
  );
  assert.match(resolveMongoUri({ NODE_ENV: 'development' }), /narmada_broadcast_dev/);
});

test('JWT session validation route exists and frontend does not trust stale persisted auth', () => {
  const authSource = readRepoFile('backend/src/routes/auth.js');
  const storeSource = readRepoFile('frontend/src/stores/store.js');
  const appSource = readRepoFile('frontend/src/App.jsx');

  assert.match(authSource, /router\.get\('\/me',\s*auth/);
  assert.match(storeSource, /validateSession:\s*async/);
  assert.match(storeSource, /api\('\/auth\/me'/);
  assert.match(storeSource, /AUTH_TOKEN_KEY\s*=\s*'narmada_broadcast_token'/);
  assert.doesNotMatch(storeSource, /localStorage\.getItem\('token'\)/);
  assert.doesNotMatch(storeSource, /localStorage\.setItem\('token'/);
  assert.match(storeSource, /narmada-broadcast-storage/);
  assert.match(appSource, /validateSession\(\)/);
  assert.match(appSource, /isAuthReady/);
});

test('tenant settings route exposes Smart Automation and local embedding endpoints used by Settings UI', () => {
  const routeSource = readRepoFile('backend/src/routes/tenant-settings.js');

  for (const pattern of [
    /router\.get\('\/smart-automation\/analytics'/,
    /router\.get\('\/smart-automation\/suggestions'/,
    /router\.get\('\/smart-automation\/score'/,
    /router\.get\('\/smart-automation\/digest'/,
    /router\.post\('\/smart-automation\/test'/,
    /router\.post\('\/smart-automation\/learning\/cluster'/,
    /router\.get\('\/embeddings'/,
    /router\.post\('\/embeddings\/reembed'/,
  ]) {
    assert.match(routeSource, pattern);
  }

  assert.doesNotMatch(routeSource, /AI_API_KEY|api_key_configured|fallback_mode|gemini-text-embedding-004/i);
  assert.match(routeSource, /Object\.values\(EMBEDDING_MODELS\)/);
});

test('knowledge base API matches frontend contracts for list, test console, and phrasings', () => {
  const routeSource = readRepoFile('backend/src/routes/knowledge-base.js');
  const componentSource = readRepoFile('frontend/src/components/KnowledgeBase.jsx');

  assert.match(routeSource, /res\.json\(\{\s*faqs/);
  assert.match(componentSource, /data\.faqs\s*\|\|\s*\[\]/);
  assert.match(routeSource, /router\.post\('\/test'/);
  assert.match(routeSource, /would_reply/);
  assert.match(routeSource, /matched_answer/);
  assert.match(routeSource, /router\.get\('\/:id\/phrasings'/);
  assert.match(routeSource, /router\.post\('\/:id\/phrasings'/);
  assert.match(routeSource, /router\.delete\('\/:id\/phrasings\/:phrasingId'/);
});

test('smart responder uses a writable Transformers cache on serverless deploys', () => {
  const responderSource = readRepoFile('backend/src/services/smartResponder.js');

  assert.match(responderSource, /import\s+fs\s+from\s+['"]node:fs['"]/);
  assert.match(responderSource, /import\s+os\s+from\s+['"]node:os['"]/);
  assert.match(responderSource, /import\s+path\s+from\s+['"]node:path['"]/);
  // Imported lazily, not statically: the native binaries must not initialise on
  // boot, and the package is optional so it may be absent entirely on hosts that
  // installed with --omit=optional.
  assert.match(responderSource, /await import\(\s*['"]@huggingface\/transformers['"]\s*\)/);
  assert.match(responderSource, /process\.env\.TRANSFORMERS_CACHE_DIR\s*\|\|\s*path\.join\(os\.tmpdir\(\),\s*['"]narmada-transformers-cache['"]\)/);
  assert.match(responderSource, /env\.cacheDir\s*=\s*TRANSFORMERS_CACHE_DIR/);
  assert.match(responderSource, /fs\.mkdirSync\(TRANSFORMERS_CACHE_DIR,\s*\{\s*recursive:\s*true\s*\}\)/);
  assert.doesNotMatch(responderSource, /node_modules[^\n]+\.cache|\.cache[^\n]+node_modules/i);
});

test('Smart Automation tries FAQ retrieval before no-order human handoff', () => {
  const smartFlowsSource = readRepoFile('backend/src/services/smartFlows.js');
  const responderSource = readRepoFile('backend/src/services/smartResponder.js');

  assert.match(smartFlowsSource, /reason: 'order_not_found'/);
  assert.match(responderSource, /isDeferredFlowReply/);
  assert.match(responderSource, /reply\?\.reason === 'order_not_found'/);
  assert.match(responderSource, /deferredFlowReply = flowReply/);
  assert.match(responderSource, /return deferredFlowReply/);
});

test('Smart Automation asks before escalating unmatched messages to a human', async () => {
  const webhookSource = readRepoFile('backend/src/routes/webhook.js');
  const {
    HUMAN_HANDOFF_CONFIRMATION_PROMPT,
    buildHumanHandoffConfirmationPrompt,
    parseHumanHandoffConfirmationReply,
  } = await importFromBackend('src/services/humanHandoffConfirmation.js');

  assert.equal(
    HUMAN_HANDOFF_CONFIRMATION_PROMPT,
    "Sorry, I didn't understand. Do you want me to add a human to resolve your issue?"
  );
  assert.deepEqual(buildHumanHandoffConfirmationPrompt().action.buttons.map((button) => button.reply.id), [
    'request_human_yes',
    'request_human_no',
  ]);

  assert.equal(parseHumanHandoffConfirmationReply({ bodyText: 'yes' }), 'yes');
  assert.equal(parseHumanHandoffConfirmationReply({ bodyText: 'No thanks' }), 'no');
  assert.equal(
    parseHumanHandoffConfirmationReply({
      interactive: { type: 'button_reply', button_reply: { id: 'request_human_yes', title: 'Yes' } },
    }),
    'yes'
  );
  assert.equal(parseHumanHandoffConfirmationReply({ bodyText: 'where is my order?' }), null);

  assert.match(webhookSource, /parseHumanHandoffConfirmationReply/);
  assert.match(webhookSource, /awaiting_human_confirmation/);
  assert.match(webhookSource, /if \(confirmationReply === 'yes'\)/);
  assert.match(webhookSource, /handoff_reason = 'customer_confirmed_handoff'/);
  assert.match(webhookSource, /if \(confirmationReply === 'no'\)/);
  assert.match(webhookSource, /buildHumanHandoffConfirmationPrompt\(\)/);
  assert.match(webhookSource, /interactionType:\s*'human_handoff_confirmation'/);
});

test('Smart Automation triages no-match messages before learning or handoff', async () => {
  const {
    UNANSWERED_CHATTER_ACK_TEXT,
    UNANSWERED_NOISE_RETRY_TEXT,
    triageUnansweredMessage,
  } = await importFromBackend('src/services/messageTriage.js');

  const noise = triageUnansweredMessage('fdrdfvdf');
  assert.equal(noise.learningStatus, 'noise');
  assert.equal(noise.replyAction, 'retry');
  assert.equal(noise.messageKind, 'noise');
  assert.ok(noise.qualityScore < 0.35);
  assert.match(UNANSWERED_NOISE_RETRY_TEXT, /couldn't understand/i);

  const repeatedNonsense = triageUnansweredMessage('LALALALA');
  assert.equal(repeatedNonsense.learningStatus, 'noise');
  assert.equal(repeatedNonsense.replyAction, 'retry');

  const candidate = triageUnansweredMessage('what is warranty on diffuser');
  assert.equal(candidate.learningStatus, 'candidate');
  assert.equal(candidate.replyAction, 'confirm_handoff');
  assert.equal(candidate.messageKind, 'business_question');
  assert.ok(candidate.businessScore >= 0.4);

  const shortBusinessQuestion = triageUnansweredMessage('COD?');
  assert.equal(shortBusinessQuestion.learningStatus, 'candidate');
  assert.equal(shortBusinessQuestion.replyAction, 'confirm_handoff');

  const humanRequest = triageUnansweredMessage('human');
  assert.equal(humanRequest.learningStatus, 'handoff');
  assert.equal(humanRequest.replyAction, 'direct_handoff');

  const chatter = triageUnansweredMessage('thanks');
  assert.equal(chatter.learningStatus, 'chatter');
  assert.equal(chatter.replyAction, 'acknowledge');
  assert.equal(chatter.messageKind, 'chatter');
  assert.match(UNANSWERED_CHATTER_ACK_TEXT, /welcome/i);
});

test('Suggestions Queue Build excludes ignored noise from FAQ-gap candidates', () => {
  const learningSource = readRepoFile('backend/src/services/botLearning.js');
  const modelSource = readRepoFile('backend/src/models/BotUnanswered.js');
  const webhookSource = readRepoFile('backend/src/routes/webhook.js');

  assert.match(modelSource, /learning_status:\s*\{\s*type:\s*String/);
  assert.match(modelSource, /enum:\s*\['candidate', 'noise', 'chatter', 'handoff', 'resolved', 'ignored'\]/);

  assert.match(learningSource, /learningStatus = 'candidate'/);
  assert.match(learningSource, /learning_status:\s*learningStatus/);
  assert.match(learningSource, /\$match:\s*\{\s*tenant_id:\s*tenantId \|\| 'single-tenant',\s*status:\s*'new',\s*learning_status:\s*'candidate'\s*\}/);
  assert.match(learningSource, /BotUnanswered\.countDocuments\(\{\s*learning_status:\s*'candidate'\s*\}\)/);
  assert.match(learningSource, /\$match:\s*\{\s*learning_status:\s*'candidate'\s*\}/);

  assert.match(webhookSource, /triageUnansweredMessage\(bodyText\)/);
  assert.match(webhookSource, /learningStatus:\s*triage\.learningStatus/);
  assert.match(webhookSource, /UNANSWERED_NOISE_RETRY_TEXT/);
  assert.match(webhookSource, /UNANSWERED_CHATTER_ACK_TEXT/);
  assert.match(webhookSource, /triage\.replyAction === 'retry'/);
  assert.match(webhookSource, /triage\.replyAction === 'acknowledge'/);
  assert.match(webhookSource, /triage\.replyAction === 'confirm_handoff'/);
});

test('support feedback button replies are acknowledged without Smart Automation', async () => {
  const webhookSource = readRepoFile('backend/src/routes/webhook.js');
  const chatRouteSource = readRepoFile('backend/src/routes/whatsapp-chat.js');
  const {
    SUPPORT_FEEDBACK_THANK_YOU,
    parseSupportFeedbackReply,
  } = await importFromBackend('src/services/supportFeedback.js');

  assert.match(chatRouteSource, /id:\s*['"]feedback_good['"]/);
  assert.match(chatRouteSource, /id:\s*['"]feedback_bad['"]/);
  assert.equal(SUPPORT_FEEDBACK_THANK_YOU, 'Thank you for your feedback.');
  assert.equal(
    parseSupportFeedbackReply({
      interactive: { type: 'button_reply', button_reply: { id: 'feedback_good', title: 'Good' } },
    }),
    'good'
  );
  assert.equal(parseSupportFeedbackReply({ button: { payload: 'feedback_bad', text: 'Bad' } }), 'bad');
  assert.equal(parseSupportFeedbackReply({ bodyText: 'Good' }), null);

  assert.match(webhookSource, /parseSupportFeedbackReply/);
  assert.match(webhookSource, /const supportFeedbackRating = parseSupportFeedbackReply/);
  assert.match(webhookSource, /last_support_feedback/);
  assert.match(webhookSource, /SUPPORT_FEEDBACK_THANK_YOU/);
  assert.match(webhookSource, /support_feedback_received/);
  assert.match(webhookSource, /supportFeedbackRating[\s\S]+continue;[\s\S]+const botSettings = setting\.bot_settings/);
});

test('smart responder can score text-only FAQs when vectors are unavailable', async () => {
  const { scoreTextMatch } = await importFromBackend('src/services/smartResponder.js');

  assert.ok(scoreTextMatch('What are your delivery charges?', 'Delivery charges and shipping fees') >= 0.45);
  assert.ok(scoreTextMatch('blue silk blouse', 'Blue silk blouse with lining') >= 0.45);
  assert.equal(scoreTextMatch('delivery charges', 'return policy warranty'), 0);
});

test('active source and product docs do not require an external AI provider', () => {
  const externalProviderPattern = /gemini|generativelanguage|AI_API_KEY|GEMINI_API_KEY/i;
  const misleadingProductPattern = /AI Assistant|AI chatbot|Chatbot & Hours|AI Status|AI Semantic Engine|Resume AI Bot|Pause AI Bot|AI features/i;
  const checkedFiles = [
    'README.md',
    'backend/package.json',
    'backend/src/config.js',
    'backend/src/config/embeddingConfig.js',
    'backend/src/routes/knowledge-base.js',
    'backend/src/routes/products.js',
    'backend/src/routes/tenant-settings.js',
    'backend/src/services/smartResponder.js',
    'frontend/src/components/KnowledgeBase.jsx',
    'frontend/src/components/Settings.jsx',
    'frontend/src/components/WhatsAppChat.jsx',
    'frontend/src/config/plans.js',
    'frontend/src/stores/store.js',
    'knowledge-base/README.md',
    'knowledge-base/ARCHITECTURE.md',
    'knowledge-base/DEPLOYMENT.md',
    'knowledge-base/DEVELOPMENT_GUIDE.md',
    'knowledge-base/chatbot.md',
    'knowledge-base/security.md',
  ];

  for (const file of checkedFiles) {
    assert.doesNotMatch(readRepoFile(file), externalProviderPattern, `${file} should not imply Gemini/OpenAI/API-key setup`);
  }

  for (const file of [
    'frontend/src/components/KnowledgeBase.jsx',
    'frontend/src/components/Settings.jsx',
    'frontend/src/components/WhatsAppChat.jsx',
    'frontend/src/config/plans.js',
    'frontend/src/stores/store.js',
    'knowledge-base/README.md',
    'knowledge-base/ARCHITECTURE.md',
    'knowledge-base/chatbot.md',
  ]) {
    assert.doesNotMatch(readRepoFile(file), misleadingProductPattern, `${file} should use Smart Automation naming`);
  }

  const backendPackage = JSON.parse(readRepoFile('backend/package.json'));
  // Embeddings must stay local rather than call a paid external API. Declaring
  // the package optional still satisfies that — constrained hosts omit it and
  // fall back to local lexical scoring — so accept either declaration site.
  const transformersRange = backendPackage.dependencies?.['@huggingface/transformers']
    ?? backendPackage.optionalDependencies?.['@huggingface/transformers'];
  assert.equal(transformersRange, '^4.2.0');
});

test('Razorpay webhook signatures require a valid HMAC over the raw body', async () => {
  const { verifyRazorpayWebhookSignature } = await importFromBackend('src/utils/security.js');
  const rawBody = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { notes: { order_id: '42' } } } } });
  const secret = 'webhook_secret';
  const validSignature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  assert.equal(verifyRazorpayWebhookSignature(rawBody, validSignature, secret), true);
  assert.equal(verifyRazorpayWebhookSignature(rawBody, 'bad-signature', secret), false);
  assert.equal(verifyRazorpayWebhookSignature(rawBody, validSignature, ''), false);
  assert.equal(verifyRazorpayWebhookSignature('', validSignature, secret), false);
});

test('production refuses to mint tokens without a real JWT_SECRET', () => {
  const configSource = readRepoFile('backend/src/config.js');
  const authSource = readRepoFile('backend/src/middleware/auth.js');

  // No usable secret may be baked into the source.
  assert.doesNotMatch(configSource, /return\s+secret\s*\|\|\s*['"]narmada-broadcast/);
  assert.match(configSource, /'narmada-broadcast-production-fallback-secret'/); // only as a rejected value
  assert.match(configSource, /MIN_JWT_SECRET_LENGTH/);

  // Production resolves to null rather than throwing, so the process still binds
  // its port instead of 503-ing with no logs.
  assert.match(configSource, /NODE_ENV === 'production'[\s\S]{0,400}?return null/);

  // And the guards refuse rather than treating a missing key as a pass.
  assert.match(authSource, /export const authIsConfigured/);
  assert.match(authSource, /if \(!authIsConfigured\(\)\) return res\.status\(503\)/);
  assert.match(authSource, /refusing to issue a token/);
  assert.match(readRepoFile('backend/src/routes/auth.js'), /authIsConfigured\(\)[\s\S]{0,200}?503/);
});

test('every operator data router requires authentication', () => {
  // These routers read or mutate tenant business data. loadSettings only sets
  // req.tenant, so without an explicit auth guard they answer anonymous callers.
  for (const file of [
    'admin.js',
    'analytics.js',
    'contacts.js',
    'knowledge-base.js',
    'orders.js',
    'products.js',
    'whatsapp.js',
    'whatsapp-chat.js',
  ]) {
    const source = readRepoFile(`backend/src/routes/${file}`);
    assert.match(
      source,
      /import\s*\{[^}]*\bauth\b[^}]*\}\s*from\s*['"]\.\.\/middleware\/auth\.js['"]/,
      `${file} should import the auth middleware`
    );
    assert.match(source, /router\.use\(auth\)/, `${file} should apply router.use(auth)`);
  }

  // The super-admin router additionally checks the role.
  assert.match(readRepoFile('backend/src/routes/admin.js'), /router\.use\(adminOnly\)/);

  // Order data is the most sensitive surface: it must be gated before the
  // handlers, not per-route, so a newly added route cannot forget the guard.
  const ordersSource = readRepoFile('backend/src/routes/orders.js');
  assert.ok(
    ordersSource.indexOf('router.use(auth)') < ordersSource.indexOf("router.get('/export'"),
    'orders auth guard must precede the PII export route'
  );

  // Genuinely public surfaces stay public.
  for (const file of ['webhook.js', 'checkout.js']) {
    assert.doesNotMatch(
      readRepoFile(`backend/src/routes/${file}`),
      /router\.use\(auth\)/,
      `${file} is customer-facing and must not require an operator token`
    );
  }
});

test('sending audio messages is not offered in the composer or accepted by the API', async () => {
  const { isAudioUpload } = await importFromBackend('src/routes/whatsapp-chat.js');
  const chatComponentSource = readRepoFile('frontend/src/components/WhatsAppChat.jsx');
  const chatRouteSource = readRepoFile('backend/src/routes/whatsapp-chat.js');

  assert.equal(isAudioUpload('audio/ogg', 'voice.ogg'), true);
  assert.equal(isAudioUpload('audio/webm', 'clip.webm'), true);
  assert.equal(isAudioUpload('application/octet-stream', 'note.mp3'), true);
  // .webm is also a video container, so it must not be rejected on extension alone.
  assert.equal(isAudioUpload('video/webm', 'clip.webm'), false);
  assert.equal(isAudioUpload('image/png', 'photo.png'), false);
  assert.equal(isAudioUpload('application/pdf', 'invoice.pdf'), false);

  assert.match(chatRouteSource, /Sending audio messages is not supported/);

  // Rejected before any database work. Scoped to the send-media handler, since
  // this router looks a conversation up in nine different routes.
  const handlerStart = chatRouteSource.indexOf("router.post('/conversations/:id/send-media'");
  assert.ok(handlerStart > 0, 'send-media route should exist');
  const nextRoute = chatRouteSource.indexOf('\nrouter.', handlerStart + 1);
  const handler = chatRouteSource.slice(handlerStart, nextRoute > handlerStart ? nextRoute : undefined);

  const rejectAt = handler.indexOf('isAudioUpload(');
  const lookupAt = handler.indexOf('WhatsAppConversation.findOne(');
  assert.ok(rejectAt > -1, 'send-media should call isAudioUpload');
  assert.ok(lookupAt > -1, 'send-media should look up the conversation');
  assert.ok(rejectAt < lookupAt, 'audio uploads should be rejected before the conversation lookup');

  // No recorder in the composer, and ffmpeg transcoding is gone entirely.
  assert.doesNotMatch(chatComponentSource, /MediaRecorder|getUserMedia|startRecording|isRecording/);
  assert.doesNotMatch(chatRouteSource, /transcodeWebmToOgg|transcoder/);
  // Inbound voice notes stay playable.
  assert.match(chatComponentSource, /<audio controls/);
});

test('product image uploads only accept image file types', () => {
  const productsSource = readRepoFile('backend/src/routes/products.js');
  assert.match(productsSource, /ALLOWED_IMAGE_MIME_TYPES/);
  assert.match(productsSource, /fileFilter/);
  assert.match(productsSource, /Only JPG, PNG, WebP, or GIF image uploads are allowed/);
  assert.match(productsSource, /router\.post\('\/upload-image'/);
});

test('public debug chat-status endpoint is not registered', () => {
  const appSource = readRepoFile('backend/src/app.js');
  assert.doesNotMatch(appSource, /app\.get\(['"]\/api\/v1\/debug\/chat-status['"]/);
  assert.doesNotMatch(appSource, /verify_token:\s*process\.env\.WHATSAPP_WEBHOOK_VERIFY_TOKEN/);
});

test('unused lead mailer route is not shipped with a Nodemailer dependency', () => {
  const appSource = readRepoFile('backend/src/app.js');
  const backendPackage = JSON.parse(readRepoFile('backend/package.json'));

  assert.doesNotMatch(appSource, /leadsRoutes|routes\/leads|\/api\/v1\/leads/);
  assert.equal(backendPackage.dependencies.nodemailer, undefined);
});

test('labeled broadcasts are supported by the campaign schema and route', () => {
  const campaignModelSource = readRepoFile('backend/src/models/WhatsAppCampaign.js');
  const whatsappRouteSource = readRepoFile('backend/src/routes/whatsapp.js');

  assert.match(campaignModelSource, /enum:\s*\['all', 'custom', 'labeled', 'tagged', 'filtered'\]/);
  assert.match(whatsappRouteSource, /recipientType === 'labeled'/);
  assert.match(whatsappRouteSource, /baseFilter\.labels\s*=\s*\{\s*\$regex:\s*new RegExp\(recipientFilter\.label,\s*'i'\)\s*\}/);
});

test('Socket chat refresh accepts the backend conversationId event key', () => {
  const storeSource = readRepoFile('frontend/src/stores/store.js');
  assert.match(storeSource, /data\.conversationId\s*\?\?\s*data\.conversation_id/);
  assert.doesNotMatch(storeSource, /activeConversation\.id === data\.conversation_id/);
});

test('bot pause is persisted server-side and webhook auto-reply respects it', () => {
  const conversationModelSource = readRepoFile('backend/src/models/WhatsAppConversation.js');
  const chatRouteSource = readRepoFile('backend/src/routes/whatsapp-chat.js');
  const webhookSource = readRepoFile('backend/src/routes/webhook.js');
  const chatComponentSource = readRepoFile('frontend/src/components/WhatsAppChat.jsx');

  assert.match(conversationModelSource, /bot_paused:\s*\{\s*type:\s*Boolean,\s*default:\s*false\s*\}/);
  assert.match(chatRouteSource, /\/conversations\/:id\/bot-pause/);
  assert.match(webhookSource, /conversation\.bot_paused/);
  assert.doesNotMatch(chatComponentSource, /localStorage\.setItem\(BOT_PAUSE_KEY/);
});

test('Chat Inbox handoff resolution and teach actions have backend routes matching the frontend contract', () => {
  const conversationModelSource = readRepoFile('backend/src/models/WhatsAppConversation.js');
  const chatRouteSource = readRepoFile('backend/src/routes/whatsapp-chat.js');
  const storeSource = readRepoFile('frontend/src/stores/store.js');
  const chatComponentSource = readRepoFile('frontend/src/components/WhatsAppChat.jsx');

  assert.match(conversationModelSource, /needs_human:\s*\{\s*type:\s*Boolean,\s*default:\s*false\s*\}/);
  assert.match(conversationModelSource, /handoff_reason:\s*\{\s*type:\s*String,\s*default:\s*null\s*\}/);
  assert.match(chatRouteSource, /needs_human\s*={2,3}\s*'1'/);
  assert.match(chatRouteSource, /filter\.needs_human\s*=\s*true/);
  assert.match(storeSource, /\/whatsapp\/chat\/conversations\/\$\{conversationId\}\/handoff\/resolve/);
  assert.match(storeSource, /\/whatsapp\/chat\/conversations\/\$\{conversationId\}\/teach/);
  assert.match(chatComponentSource, /resolveHumanHandoff/);
  assert.match(chatComponentSource, /teachBotFromConversation/);
  assert.match(chatRouteSource, /\/conversations\/:id\/handoff\/resolve/);
  assert.match(chatRouteSource, /needs_human\s*=\s*false/);
  assert.match(chatRouteSource, /bot_paused\s*=\s*false/);
  assert.match(chatRouteSource, /handoff_reason\s*=\s*null/);
  assert.match(chatRouteSource, /handoff_resolved/);
  assert.match(chatRouteSource, /send_feedback/);
  assert.match(chatRouteSource, /\/conversations\/:id\/teach/);
  assert.match(chatRouteSource, /teachFromConversation/);
  assert.match(chatRouteSource, /source_message_id/);
});

test('Chat Inbox exposes one feedback-sending resolve action for handoffs', () => {
  const chatRouteSource = readRepoFile('backend/src/routes/whatsapp-chat.js');
  const chatComponentSource = readRepoFile('frontend/src/components/WhatsAppChat.jsx');

  assert.match(chatComponentSource, /isBotPaused && !isNeedsHuman &&/);
  assert.match(chatComponentSource, /title="Resolve Chat & Send Feedback"/);
  assert.match(chatComponentSource, /title="Resolve Needs Human"/);
  assert.match(chatComponentSource, /setShowResolveHandoffModal\(true\)/);
  assert.match(chatComponentSource, /setShowResolveChatModal\(true\)/);

  assert.match(chatRouteSource, /const wasBotPaused = Boolean\(conv\.bot_paused\)/);
  assert.match(chatRouteSource, /send_feedback && !paused && conv\.needs_human/);
  assert.match(chatRouteSource, /Use Resolve Handoff/);
  assert.match(chatRouteSource, /if \(send_feedback && !paused && wasBotPaused\)/);
  assert.doesNotMatch(chatRouteSource, /if \(send_feedback && !paused\)\s*\{/);
});

test('Chat Inbox keeps the compact header polish and formats Mongo ISO dates safely', async () => {
  const chatComponentSource = readRepoFile('frontend/src/components/WhatsAppChat.jsx');
  const mainCss = readRepoFile('frontend/src/styles/main.css');
  const {
    formatChatTime,
    formatChatFullTime,
    formatChatDateSeparator,
  } = await importFromRepo('frontend/src/utils/chatDates.js');

  const now = new Date('2026-07-02T12:00:00.000Z');

  assert.match(chatComponentSource, /chat-inbox-compact-header/);
  assert.match(chatComponentSource, /chat-inbox-heading/);
  assert.match(chatComponentSource, /chat-inbox-compact-subtitle/);
  assert.match(chatComponentSource, /formatChatTime/);
  assert.match(mainCss, /\.chat-inbox-compact-header/);
  assert.match(mainCss, /\.chat-inbox-heading/);
  assert.match(mainCss, /\.chat-inbox-compact-subtitle/);
  assert.doesNotMatch(formatChatTime('2026-07-02T06:30:00.000Z', now), /Invalid Date/);
  assert.doesNotMatch(formatChatFullTime('2026-07-02T06:30:00.000Z'), /Invalid Date/);
  assert.doesNotMatch(formatChatDateSeparator('2026-07-02T06:30:00.000Z', now), /Invalid Date/);
  assert.doesNotMatch(formatChatTime('2026-07-02 06:30:00', now), /Invalid Date/);
  assert.equal(formatChatTime('not-a-date', now), '');
});

test('Chat Inbox filters commerce-status conversations through Mongo order state', () => {
  const chatRouteSource = readRepoFile('backend/src/routes/whatsapp-chat.js');
  const orderModelSource = readRepoFile('backend/src/models/Order.js');
  const storeSource = readRepoFile('frontend/src/stores/store.js');
  const chatComponentSource = readRepoFile('frontend/src/components/WhatsAppChat.jsx');
  const mainCss = readRepoFile('frontend/src/styles/main.css');

  assert.match(orderModelSource, /tenant_id:\s*\{\s*type:\s*String/);
  assert.match(chatRouteSource, /const allowedConversationFilters = new Set\(\[/);
  assert.match(chatRouteSource, /unpaid_orders/);
  assert.match(chatRouteSource, /abandoned_carts/);
  assert.match(chatRouteSource, /CHECKOUT_ABANDONED_AFTER_MINUTES/);
  assert.match(chatRouteSource, /checkout_status:\s*'ordered'[\s\S]*payment_status:\s*'pending'[\s\S]*payment_link:\s*\{[\s\S]*\$exists:\s*true[\s\S]*\$nin:\s*\[null,\s*''\][\s\S]*\}/);
  assert.match(chatRouteSource, /checkout_status:\s*'open'[\s\S]*payment_status:\s*'pending'[\s\S]*payment_link:\s*\{\s*\$in:\s*\[null,\s*''\]\s*\}/);
  assert.match(chatRouteSource, /has_unpaid_order/);
  assert.match(chatRouteSource, /has_abandoned_cart/);
  assert.match(chatRouteSource, /filter_counts/);

  assert.match(storeSource, /conversationFilterCounts/);
  assert.match(storeSource, /url\.searchParams\.set\('filter', filter\)/);
  assert.match(storeSource, /conversationFilterCounts:\s*data\.filter_counts/);

  assert.match(chatComponentSource, /const \[activeFilter, setActiveFilter\] = useState\('all'\)/);
  assert.match(chatComponentSource, /<select[\s\S]*className="chat-filter-select"/);
  assert.match(chatComponentSource, /Unpaid orders/);
  assert.match(chatComponentSource, /Abandoned carts/);
  assert.match(chatComponentSource, /conversation-chip is-unpaid/);
  assert.match(chatComponentSource, /conversation-chip is-abandoned/);
  assert.doesNotMatch(chatComponentSource, /chat-filter-tabs/);

  assert.match(mainCss, /\.chat-filter-control/);
  assert.match(mainCss, /\.chat-filter-select/);
  assert.match(mainCss, /\.conversation-chip\.is-unpaid/);
  assert.match(mainCss, /\.conversation-chip\.is-abandoned/);
});

test('Chat Inbox has a polling fallback when Vercel sockets are unavailable', () => {
  const chatComponentSource = readRepoFile('frontend/src/components/WhatsAppChat.jsx');

  assert.match(chatComponentSource, /CHAT_INBOX_REFRESH_MS\s*=\s*5000/);
  assert.match(chatComponentSource, /activeFilterRef/);
  assert.match(chatComponentSource, /fetchConversationsRef/);
  assert.match(chatComponentSource, /fetchChatMessagesRef/);
  assert.match(chatComponentSource, /refreshChatInbox/);
  assert.match(chatComponentSource, /setInterval\(refreshChatInbox,\s*CHAT_INBOX_REFRESH_MS\)/);
  assert.match(chatComponentSource, /document\.addEventListener\('visibilitychange'/);
  assert.match(chatComponentSource, /window\.addEventListener\('focus'/);
  // Tolerate extra arguments — the polling call now passes { isPolling: true } so
  // that loading older messages survives a refresh cycle.
  assert.match(chatComponentSource, /fetchChatMessagesRef\.current\(currentConversationId\b/);
  assert.doesNotMatch(chatComponentSource, /Polling removed in favor of WebSockets managed in store\.js/);
});

test('tenant settings mask payment secrets before returning to the browser', async () => {
  const { sanitizeBotSettingsForClient, mergeSecretSettings } = await importFromBackend('src/utils/settings-security.js');
  const storedSettings = {
    enabled: true,
    razorpay_key_id: 'rzp_live_123',
    razorpay_key_secret: 'super-secret',
    razorpay_webhook_secret: 'webhook-secret',
    payment_link_template: 'Pay here',
  };

  assert.deepEqual(sanitizeBotSettingsForClient(storedSettings), {
    enabled: true,
    razorpay_key_id: 'rzp_live_123',
    razorpay_key_secret: '',
    razorpay_webhook_secret: '',
    payment_link_template: 'Pay here',
    has_razorpay_key_secret: true,
    has_razorpay_webhook_secret: true,
  });

  assert.deepEqual(mergeSecretSettings(storedSettings, {
    razorpay_key_id: 'rzp_live_456',
    razorpay_key_secret: '',
    razorpay_webhook_secret: '',
    payment_link_template: 'Updated',
  }), {
    enabled: true,
    razorpay_key_id: 'rzp_live_456',
    razorpay_key_secret: 'super-secret',
    razorpay_webhook_secret: 'webhook-secret',
    payment_link_template: 'Updated',
  });
});

test('deployment docs use placeholders instead of production-looking secrets', () => {
  const deploymentDoc = readRepoFile('knowledge-base/DEPLOYMENT.md');
  const legacySecretPrefix = 'Wa' + 'Broadcast_';
  assert.doesNotMatch(deploymentDoc, new RegExp(`${legacySecretPrefix}[A-Za-z0-9_!]+`));
  assert.doesNotMatch(deploymentDoc, new RegExp(`IDENTIFIED BY '${legacySecretPrefix}[^']+'`));
  assert.doesNotMatch(deploymentDoc, /mongodb\+srv:\/\/[^<\s]+/);
  assert.match(deploymentDoc, /MONGO_URI=<mongodb-connection-string>/);
  assert.match(deploymentDoc, /JWT_SECRET=<strong-random-jwt-secret>/);
});

test('Catalogue declares hooks before any loading return', () => {
  const catalogueSource = readRepoFile('frontend/src/components/Catalogue.jsx');
  const hookIndex = catalogueSource.indexOf("const [searchTerm, setSearchTerm] = useState('')");
  const loadingReturnIndex = catalogueSource.indexOf('if (loading)');

  assert.ok(hookIndex > -1, 'search hook exists');
  assert.ok(loadingReturnIndex > -1, 'loading return exists');
  assert.ok(hookIndex < loadingReturnIndex, 'search/sort/filter hooks must be declared before loading return');
});

test('Meta catalogue sync publishes imported products for WhatsApp visibility and surfaces failures', () => {
  const productsRouteSource = readRepoFile('backend/src/routes/products.js');
  const metaSyncSource = readRepoFile('backend/src/services/metaCatalogSync.js');
  const catalogueSource = readRepoFile('frontend/src/components/Catalogue.jsx');

  const syncRouteStart = productsRouteSource.indexOf("router.post('/sync-meta'");
  const pushRouteStart = productsRouteSource.indexOf("router.post('/push-to-meta'");
  const productsListStart = productsRouteSource.indexOf("router.get('/'");

  assert.ok(syncRouteStart > -1, 'sync-meta route exists');
  assert.ok(pushRouteStart > syncRouteStart, 'push-to-meta route follows sync-meta');
  assert.ok(productsListStart > pushRouteStart, 'product list route follows push-to-meta');

  const syncMetaRoute = productsRouteSource.slice(syncRouteStart, pushRouteStart);
  const pushToMetaRoute = productsRouteSource.slice(pushRouteStart, productsListStart);

  assert.match(syncMetaRoute, /retailer_id/);
  assert.match(syncMetaRoute, /const sku = item\.retailer_id \|\| item\.id/);
  assert.match(syncMetaRoute, /meta_product_id:\s*item\.id/);
  assert.match(syncMetaRoute, /publishResults\.push\(await syncProductToMeta\(product\)\)/);
  assert.match(pushToMetaRoute, /const results = \[\]/);
  assert.match(pushToMetaRoute, /failed:\s*publishSummary\.failed/);
  assert.match(metaSyncSource, /return\s+\{\s*ok:\s*false/);
  assert.match(catalogueSource, /Publish to WhatsApp/);
  assert.match(catalogueSource, /data\.failed\s*>\s*0/);
});

test('Meta catalogue import preserves comma-grouped product prices', async () => {
  const productsRouteSource = readRepoFile('backend/src/routes/products.js');
  const { parseMetaCataloguePrice } = await importFromBackend('src/utils/productCatalogue.js');

  assert.equal(parseMetaCataloguePrice('3,499.00 INR'), 3499);
  assert.equal(parseMetaCataloguePrice('INR 2,399.50'), 2399.5);
  assert.equal(parseMetaCataloguePrice('₹699'), 699);
  assert.equal(parseMetaCataloguePrice('52.00 INR'), 52);
  assert.equal(parseMetaCataloguePrice(''), 0);
  assert.match(productsRouteSource, /parseMetaCataloguePrice\(item\.price\)/);
  assert.doesNotMatch(productsRouteSource, /item\.price\.match\(\/\\\[\\d\.\]\\+\/\)/);
});

test('Product catalogue publishing sends plain descriptions and normalized prices', async () => {
  const productsRouteSource = readRepoFile('backend/src/routes/products.js');
  const metaSyncSource = readRepoFile('backend/src/services/metaCatalogSync.js');
  const webhookSource = readRepoFile('backend/src/routes/webhook.js');
  const whatsappServiceSource = readRepoFile('backend/src/services/whatsapp.js');
  const shopifySyncSource = readRepoFile('backend/src/services/shopifySync.js');
  const {
    formatMetaCataloguePrice,
    productPriceAmount,
    sanitizeProductDescriptionForCatalogue,
  } = await importFromBackend('src/utils/productCatalogue.js');

  assert.equal(
    sanitizeProductDescriptionForCatalogue('<ul><li><b>product type:</b> premium automatic dispenser.</li><li><strong>material:</strong> white abs plastic.</li></ul>'),
    'product type: premium automatic dispenser.\nmaterial: white abs plastic.'
  );
  assert.equal(
    sanitizeProductDescriptionForCatalogue('Rose &amp; Jasmine&nbsp;Refill'),
    'Rose & Jasmine Refill'
  );
  assert.equal(formatMetaCataloguePrice({ selling_price: '3,699', mrp: 0 }), '3699.00 INR');
  assert.equal(productPriceAmount({ selling_price: 0, mrp: '52,499.00 INR' }), 52499);

  assert.match(productsRouteSource, /sanitizeProductDescriptionForCatalogue\(item\.description/);
  assert.match(productsRouteSource, /sanitizeProductDescriptionForCatalogue\(description/);
  assert.match(metaSyncSource, /sanitizeProductDescriptionForCatalogue\(product\.description/);
  assert.match(metaSyncSource, /formatMetaCataloguePrice\(product\)/);
  assert.match(webhookSource, /sanitizeProductDescriptionForCatalogue\(product\.description/);
  assert.match(webhookSource, /productPriceAmount\(product\)/);
  assert.match(whatsappServiceSource, /sanitizeProductDescriptionForCatalogue\(product\.description/);
  assert.match(shopifySyncSource, /sanitizeProductDescriptionForCatalogue\(product\.description/);
});

test('mobile app shell exposes an openable drawer and avoids misleading admin nav', () => {
  const sidebarSource = readRepoFile('frontend/src/components/Sidebar.jsx');
  const mainCss = readRepoFile('frontend/src/styles/main.css');
  const storeSource = readRepoFile('frontend/src/stores/store.js');

  assert.match(sidebarSource, /sidebar--open/);
  assert.match(mainCss, /\.sidebar\.sidebar--open\s*\{\s*transform:\s*translateX\(0\)/);
  assert.doesNotMatch(sidebarSource, /user\?\.role\s*===\s*['"]admin['"]/);
  assert.match(storeSource, /currentView:\s*['"]overview['"]/);
});

test('Orders provides a mobile card surface instead of only a wide table', () => {
  const ordersSource = readRepoFile('frontend/src/components/Orders.jsx');
  const mainCss = readRepoFile('frontend/src/styles/main.css');

  assert.match(ordersSource, /orders-table-card/);
  assert.match(ordersSource, /orders-mobile-list/);
  assert.match(ordersSource, /orders-mobile-card/);
  assert.match(mainCss, /\.orders-mobile-list/);
});

test('Vite dev proxy targets the backend default port and can be overridden for QA', () => {
  const viteConfig = readRepoFile('frontend/vite.config.js');
  assert.match(viteConfig, /VITE_DEV_API_PROXY_TARGET/);
  assert.match(viteConfig, /process\.env\.VITE_DEV_API_PROXY_TARGET\s*\|\|\s*['"]http:\/\/localhost:3000['"]/);
  assert.match(viteConfig, /target:\s*apiProxyTarget/);
});

test('Contacts import uses chunked bulkWrite and frontend batching to prevent serverless timeouts on large CSV files', () => {
  const contactsRouteSource = readRepoFile('backend/src/routes/contacts.js');
  const storeSource = readRepoFile('frontend/src/stores/store.js');

  assert.match(contactsRouteSource, /Contact\.bulkWrite\(\s*batch\s*,\s*\{\s*ordered:\s*false\s*\}\s*\)/);
  assert.doesNotMatch(contactsRouteSource, /for\s*\(\s*const\s+c\s+of\s+contacts\s*\)\s*\{\s*[^}]*Contact\.findOneAndUpdate/);

  assert.match(storeSource, /CHUNK_SIZE\s*=\s*1000/);
  assert.match(storeSource, /contactsList\.slice\(\s*i\s*,\s*i\s*\+\s*CHUNK_SIZE\s*\)/);
});

test('AI WhatsApp product responses return structured product JSON and strip raw image URLs from chat text', async () => {
  const { stripImageUrlsFromText } = await importFromBackend('src/utils/productCatalogue.js');
  const llmSource = readRepoFile('backend/src/services/llmResponder.js');
  const webhookSource = readRepoFile('backend/src/routes/webhook.js');

  assert.equal(stripImageUrlsFromText('Check this out: [Image URL: https://example.com/item.jpg] and let us know!'), 'Check this out: and let us know!');
  assert.equal(stripImageUrlsFromText('Here is the product.\nhttps://cdn.example.com/photo.png?v=123\nPrice is 699.'), 'Here is the product.\nPrice is 699.');

  assert.match(llmSource, /"product":\s*\{\s*"name":\s*"Exact product name from list"/);
  assert.match(llmSource, /stripImageUrlsFromText\(finalMessage\s*\|\|\s*cleanText\)/);
  assert.doesNotMatch(llmSource, /Product Image URL \(if available\)/);

  assert.match(webhookSource, /stripImageUrlsFromText\(botReply\.text\s*\|\|\s*["']["']\)/);
  assert.match(webhookSource, /result\s*=\s*await sendMediaMessage\(fromPhone,\s*'image',\s*\{\s*link:\s*imageUrl\s*\},\s*messageToSend,\s*setting\)/);
});


test('no credentials are committed in backend source or example env files', () => {
  const files = ['backend/.env.example'];
  const walk = (relativeDir) => {
    for (const name of readdirSync(resolve(repoRoot, relativeDir))) {
      const relativePath = `${relativeDir}/${name}`;
      if (statSync(resolve(repoRoot, relativePath)).isDirectory()) walk(relativePath);
      else if (relativePath.endsWith('.js')) files.push(relativePath);
    }
  };
  walk('backend/src');

  const credentialPatterns = [
    { label: 'Meta access token', pattern: /EAA[A-Za-z0-9]{50,}/ },
    { label: 'Razorpay key id', pattern: /rzp_(?:test|live)_[A-Za-z0-9]{10,}/ },
    { label: 'literal fallback for a Razorpay secret', pattern: /(?:RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET|RAZORPAY_KEY_ID)\s*\|\|\s*['"]/ },
  ];

  for (const file of files) {
    const source = readRepoFile(file);
    for (const { label, pattern } of credentialPatterns) {
      assert.doesNotMatch(source, pattern, `${label} found in ${file}; keep credentials in env vars or Settings`);
    }
  }
});

test('welcome flow sends the exact welcome text and maps the 7 catalogue photos to size groups', async () => {
  const { WELCOME_TEXT, CATALOGUE_PRODUCTS, productsForSize, SIZE_UNDER_500, SIZE_500_PLUS } = await importFromBackend('src/services/welcomeFlow.js');

  assert.match(WELCOME_TEXT, /^Hello! I’m from Narmada Essence\./);
  assert.match(WELCOME_TEXT, /at home, in an office, showroom, gym, hotel, or any other space\?/);
  assert.match(WELCOME_TEXT, /This will help us suggest the right fragrance and solution for your space\.$/);

  assert.equal(CATALOGUE_PRODUCTS.length, 7);
  for (const product of CATALOGUE_PRODUCTS) {
    assert.ok(readFileSync(resolve(repoRoot, 'frontend/public/welcome', product.file)).length > 1000, `${product.file} missing`);
  }
  assert.deepEqual(productsForSize(SIZE_UNDER_500).map((p) => p.caption.slice(0, 6)), ['NE 001', 'NE 002', 'NE 004', 'NE 004']);
  assert.deepEqual(productsForSize(SIZE_500_PLUS).map((p) => p.caption.slice(0, 6)), ['NE 005', 'NE 005', 'NE 006']);
});

test('welcome flow starts for first-time customers and customers back after 7+ days only', async () => {
  const { shouldStartWelcomeFlow } = await importFromBackend('src/services/welcomeFlow.js');
  const now = new Date('2026-12-08T10:00:00Z');
  const daysAgo = (days) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

  assert.equal(shouldStartWelcomeFlow({ previousInboundAt: null, now }), true);
  assert.equal(shouldStartWelcomeFlow({ previousInboundAt: daysAgo(3), now }), false);
  assert.equal(shouldStartWelcomeFlow({ previousInboundAt: daysAgo(8), now }), true);
});

test('welcome flow classifies space answers from buttons and free text', async () => {
  const { classifySpace } = await importFromBackend('src/services/welcomeFlow.js');

  assert.equal(classifySpace('space_home'), 'Home');
  assert.equal(classifySpace('space_office'), 'Office');
  assert.equal(classifySpace('For my gym'), 'Office');
  assert.equal(classifySpace('hotel lobby'), 'Office');
  assert.equal(classifySpace('home office'), 'Office');
  assert.equal(classifySpace('2 BHK flat'), 'Home');
  assert.equal(classifySpace('घर के लिए'), 'Home');
  assert.equal(classifySpace('what is the price?'), null);
});

test('welcome flow classifies area answers around the 500 sq ft threshold', async () => {
  const { classifySize, SIZE_UNDER_500, SIZE_500_PLUS } = await importFromBackend('src/services/welcomeFlow.js');

  assert.equal(classifySize('size_under_500'), SIZE_UNDER_500);
  assert.equal(classifySize('size_500_plus'), SIZE_500_PLUS);
  assert.equal(classifySize('around 300 sq ft'), SIZE_UNDER_500);
  assert.equal(classifySize('1,200 sqft'), SIZE_500_PLUS);
  assert.equal(classifySize('500'), SIZE_500_PLUS);
  assert.equal(classifySize('under 500'), SIZE_UNDER_500);
  assert.equal(classifySize('more than 500'), SIZE_500_PLUS);
  assert.equal(classifySize('2 BHK'), null);
  assert.equal(classifySize('what is the price?'), null);
});

test('welcome reminders go every 2 hours in IST daytime plus a final 23-hour reminder', async () => {
  const { getDueReminderSlot } = await importFromBackend('src/services/welcomeReminders.js');
  const HOUR = 60 * 60 * 1000;
  const ist = (iso) => new Date(`${iso}+05:30`);

  // Customer wrote at 10:00 IST.
  const morning = ist('2026-12-08T10:00:00');
  assert.equal(getDueReminderSlot({ anchorAt: morning, now: new Date(morning.getTime() + 1.5 * HOUR) }), null);
  assert.equal(getDueReminderSlot({ anchorAt: morning, now: new Date(morning.getTime() + 2 * HOUR + 5 * 60 * 1000) }), 2);
  assert.equal(getDueReminderSlot({ anchorAt: morning, now: new Date(morning.getTime() + 2 * HOUR + 5 * 60 * 1000), lastSlot: 2 }), null);
  assert.equal(getDueReminderSlot({ anchorAt: morning, now: new Date(morning.getTime() + 4 * HOUR), lastSlot: 2 }), 4);
  // A slot missed by more than the tolerance is skipped, not sent late.
  assert.equal(getDueReminderSlot({ anchorAt: morning, now: new Date(morning.getTime() + 2 * HOUR + 40 * 60 * 1000) }), null);
  // 22:00 IST is night: no reminder.
  assert.equal(getDueReminderSlot({ anchorAt: morning, now: new Date(morning.getTime() + 12 * HOUR), lastSlot: 10 }), null);

  // Customer wrote at 13:00 IST: the 23-hour reminder lands at 12:00 IST next day.
  const afternoon = ist('2026-12-08T13:00:00');
  assert.equal(getDueReminderSlot({ anchorAt: afternoon, now: new Date(afternoon.getTime() + 23 * HOUR), lastSlot: 8 }), 23);
  // Past the 24-hour window nothing is sent.
  assert.equal(getDueReminderSlot({ anchorAt: afternoon, now: new Date(afternoon.getTime() + 24 * HOUR), lastSlot: 8 }), null);
});

test('welcome reminder cron endpoint requires the shared secret and is mounted before auth', async () => {
  const { isValidCronSecret } = await importFromBackend('src/routes/cron.js');
  const appSource = readRepoFile('backend/src/app.js');
  const cronSource = readRepoFile('backend/src/routes/cron.js');
  const vercelConfig = JSON.parse(readRepoFile('vercel.json'));

  assert.equal(isValidCronSecret('s3cret-value', 's3cret-value'), true);
  assert.equal(isValidCronSecret('wrong-value!', 's3cret-value'), false);
  assert.equal(isValidCronSecret('', 's3cret-value'), false);
  assert.equal(isValidCronSecret('anything', ''), false);
  assert.match(cronSource, /process\.env\.CRON_SECRET/);
  assert.ok(appSource.indexOf("app.use('/api/v1/cron', cronRoutes)") < appSource.indexOf('app.use(loadSettings)'));
  assert.ok(vercelConfig.rewrites.some((r) => r.source === '/welcome/(.*)' && r.destination === '/frontend/welcome/$1'));
});

test('webhook starts the welcome flow before resuming any saved welcome state', () => {
  const webhookSource = readRepoFile('backend/src/routes/webhook.js');
  const startIndex = webhookSource.indexOf('shouldStartWelcomeFlow({ previousInboundAt: previousInbound?.created_at })');
  const resumeIndex = webhookSource.indexOf('if (botState.welcome_flow?.status)');

  assert.ok(startIndex > 0, 'welcome flow start check missing');
  assert.ok(startIndex < resumeIndex, 'start check must run before resuming saved state');
  assert.ok(webhookSource.indexOf('const previousInbound') < webhookSource.indexOf('const newMsg = await WhatsAppChatMessage.create'));
  assert.match(webhookSource, /handleWelcomeFlow\([^)]*publicBaseUrlFromRequest\(req\)\)/);
});
