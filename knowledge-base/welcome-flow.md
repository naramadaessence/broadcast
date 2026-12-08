# Welcome Flow And Reminders

## What This Subsystem Does
Automatically greets new WhatsApp leads, shows the 7-product catalogue as photos, asks whether the space is a home or an office / professional space, asks the area size, sends the matching products, then offers Free Demo / Talk to Sales. While the customer has not replied after the catalogue, it sends reminders every 2 hours in IST daytime plus one final reminder just before WhatsApp's 24-hour window closes. Built 2026-12-08 to the client's spec; it replaced the older Office / Showroom / Home → machine list flow.

## How It Is Structured
| Piece | File | Notes |
|-------|------|-------|
| Flow steps and copy | `backend/src/services/welcomeFlow.js` | `WELCOME_TEXT` (client's exact text), `CATALOGUE_PRODUCTS`, `classifySpace`, `classifySize`, `startWelcomeFlow`, `sendWelcomeMenu`, `handleWelcomeFlow` |
| Start trigger | `backend/src/routes/webhook.js` | Looks up the customer's previous inbound message before saving the new one; `shouldStartWelcomeFlow` starts the flow on a first-ever message or after 7+ days of silence. Runs before saved welcome state is resumed. |
| Greetings | `backend/src/services/smartResponder.js` → `welcome_menu` → `sendWelcomeMenu` | "hi"/"hello"/"menu" restart the flow; within 24h of a catalogue send it only re-asks the open question (no photo resend). |
| Reminders | `backend/src/services/welcomeReminders.js` | `getDueReminderSlot` (pure), `runWelcomeReminders` |
| Cron endpoint | `backend/src/routes/cron.js`, mounted at `/api/v1/cron` in `app.js` (before `loadSettings`, no JWT) | `GET/POST /api/v1/cron/welcome-reminders` with header `X-Cron-Secret: <CRON_SECRET>` |
| Product photos | `frontend/public/welcome/*.jpg`, served at `/welcome/<file>` via the `vercel.json` rewrite to `/frontend/welcome/$1` | WhatsApp fetches them by public URL built from the webhook request's `x-forwarded-host` |

### Steps and state (`conversation.bot_state.welcome_flow`)
1. Start: welcome text → 7 captioned photos → Home / Office buttons. State `awaiting_space`, `catalogue_sent_at`, `reminders_active: true`, `last_reminder_slot: 0`.
2. `awaiting_space`: button `space_home`/`space_office` or free text (gym, hotel, showroom, shop… = Office; home, flat, BHK, घर… = Home) → size buttons, state `awaiting_size`. Unrecognised text → AI answers (`fallback`), state kept so buttons still work; reminders stop.
3. `awaiting_size`: `size_under_500`/`size_500_plus` or text with an area ("300 sq ft", "1,200 sqft", "under 500") → intro text + group photos + Free Demo / Talk to Sales, state `awaiting_next_step`.
4. `awaiting_next_step` / `awaiting_demo_name` / `awaiting_demo_city`: unchanged from the previous flow (demo collects name + city then sets Needs Human; Talk to Sales hands off).

### Product groups
| Group | Products |
|-------|----------|
| Under 500 sq ft (client's "150 sq ft coverage" set) | NE 001 Automatic Fragrance Dispenser, NE 002 Modern Fragrance Dispenser, NE 004 Refined Dispenser, NE 004 Luxe Dispenser |
| 500 sq ft or more (client's "700–1000 sq ft coverage" set) | NE 005 Elegant Smart Home Diffuser, NE 005 Premium Living Diffuser, NE 006 Luxury Smart Fragrance Diffuser |

NE 006 was in neither client folder; it was placed in the 500+ group by default (2026-12-08). Home and office use the same split.

### Reminder rules
- Anchor = customer's last inbound message (`window_expires_at − 24h`).
- Slots at 2, 4, … 22 hours and a final one at 23 hours after the anchor.
- A slot is sent only if the cron runs within 20 minutes of it falling due AND it is 09:00–21:00 IST. Night slots are skipped, never sent late. The 23h slot follows the same rule.
- Never sends within 5 minutes of the 24-hour window closing.
- Stops when: the customer sent anything after `catalogue_sent_at`, the conversation is `bot_paused` or `needs_human`, or the 23h slot was sent.
- Reminder = `REMINDER_TEXT` with the Home / Office buttons, so a tap continues the flow.
- At most 50 conversations per cron run.

## Conventions and Rules
- Keep `WELCOME_TEXT` byte-identical to the client's wording unless they change it.
- Flow messages are recorded in the Chat Inbox by `sendLoggedMessage`; do not also log them in `webhook.js` (handlers return `result: null` to avoid double logging).
- Interactive messages fall back to numbered text if Meta rejects them; numbered replies "1"/"2" are accepted.
- Reminders must stay inside the 24-hour customer-service window: there is no approved template for them.

## Known Gotchas
- Vercel has no background timer; reminders only run when cron-job.org calls the endpoint (every 10 minutes). If `CRON_SECRET` is missing the endpoint returns 503 and no reminders go out.
- Flow photos show in the Chat Inbox as "📷 Image" + caption (no thumbnail) because the inbox only renders Meta media IDs, not URLs.
- `/welcome/*` photos depend on the `vercel.json` rewrite; outside Vercel, `app.js` serves `frontend/dist` statically so `/welcome/*` works there too.
- The flow starts before the AI on a first message, so a first message that is a real question gets the welcome flow, not an AI answer. Their next message goes to the AI if it is not a flow answer.

## How It Is Tested
- `backend/test/regression.test.js`: exact welcome text and photo files, size groups, start rule (new / 3 days / 8 days), space and size classification, reminder slot timing (daytime, tolerance, 23h final, window end), cron secret and mount order, `vercel.json` rewrite, and webhook start-before-resume ordering.
- 2026-12-08 dry runs with stubbed WhatsApp/DB covered the full conversation and the reminder runner's send / stop decisions (not committed).
- Not covered automatically: real Meta delivery and image fetching; verify live after deploys.

## Links To Related KB Files
- `whatsapp-webhook.md` — inbound processing order.
- `chat-inbox.md` — Needs Human and handoff behaviour used by the demo / sales steps.
- `DEPLOYMENT.md` — `CRON_SECRET` and cron-job.org setup.
- `decisions.md` — external cron decision.
