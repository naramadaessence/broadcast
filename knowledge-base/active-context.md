## Current Status
**Last Updated**: 2026-12-08
**Last Agent Session**: Built the automatic welcome flow (welcome text, 7 photos, Home/Office, size, matching products, demo/sales) and daytime 2-hourly reminders via a secret cron endpoint. See `welcome-flow.md`. Earlier the same day: removed committed secrets (ISSUE-036) and rewrote git history.
**Test Suite Status**: PASS - `cd backend && npm test` 46/46 (2026-12-08); Vite build PASS.

## In Progress
- [ ] **BLOCKER: live site does not deploy from this repo.** `narmada-broadcast-8vox` deploys from `MBKANERIYA/narmada_broadcast` (we have read-only access; last deploy `f16a024`, 2026-08-10). Everything after that (Needs Human auto-flag/no-pause fixes, secret removal, welcome flow) is not live. Fix: in Vercel, switch the project's Git repository to `naramadaessence/broadcast`, or get push access.
- [ ] `MBKANERIYA/narmada_broadcast` is public and still contains the Meta token and Razorpay fallbacks in its current files and history; the 2026-12-08 history rewrite did not touch it.
- [ ] Welcome flow go-live: set `CRON_SECRET` in Vercel (value in local `CREDENTIALS_AND_INFRA.md`), redeploy, create the cron-job.org job (see `DEPLOYMENT.md`), then live-test from a phone number ("hi" restarts the flow). Confirm `/welcome/*.jpg` loads on the live URL.
- [ ] Client to confirm NE 006 belongs in the 500+ sq ft group and the reminder wording.
- [ ] Exposed secrets (ISSUE-036): git history rewritten and force-pushed 2026-12-08 (all commit SHAs changed; `main` tip right after the rewrite was `4645f94`). The other contributor must re-clone or hard-reset to `origin/main` before pushing, or the old history (with secrets) comes back. User decided NOT to rotate tokens. The existing values must be entered in Settings/env, since the code no longer has fallbacks.
- [ ] Make sure Razorpay keys + webhook secret are configured in Settings or env on the live host; without them WhatsApp checkout no longer generates a payment link.
- [ ] Fix ISSUE-037 (Razorpay webhook accepts unsigned requests) and ISSUE-038 (no Meta signature check on WhatsApp webhook).
- [ ] KB drift to reconcile: bot now calls DeepSeek first (`llmResponder.js`, needs `DEEPSEEK_API_KEY`) though `decisions.md`/README still say local-only; hosting docs say Vercel while recent commits target Hostinger; hardcoded `admin`/`admin123` login in `backend/src/routes/auth.js`.
- [ ] Verify the customer-side WhatsApp catalogue after Meta finishes async catalogue processing. If products still do not appear, check Meta Commerce Manager catalogue diagnostics and that the configured catalogue is attached to the WhatsApp account/phone storefront.
- [ ] After deploy, smoke-test live Vercel no-match triage on `https://narmada-broadcast-8vox.vercel.app/`: send `fdrdfvdf` or `LALALALA` and confirm the bot sends the plain retry text without Needs Human; send a meaningful unsupported business question and confirm the Yes/No handoff prompt still appears.
- [ ] After deploy, press Settings -> Automation & Hours -> Suggestions Queue -> Build and confirm old `fdrdfvdf`-style junk suggestions disappear while meaningful unanswered questions remain.
- [ ] Smoke-test live Vercel support feedback on `https://narmada-broadcast-8vox.vercel.app/`: resolve a test chat, tap Good/Bad in WhatsApp, and verify the only bot response is "Thank you for your feedback."
- [ ] Smoke-test live Vercel Chat Inbox freshness on `https://narmada-broadcast-8vox.vercel.app/`: receive a new WhatsApp message and verify the conversation list/open thread update within about 5 seconds without refreshing.
- [ ] Smoke-test Chat Inbox filters on the live Vercel URL: All, Unread, Paid orders, Unpaid orders, Abandoned carts, Needs human, filter counts, and conversation chips.
- [ ] Smoke-test Chat Inbox handoff state on the live Vercel URL: a `needs_human + bot_paused` conversation should show Needs Human/Resolve Handoff but not the green Resolve Chat button, and resolving should send one feedback request.
- [ ] Confirm Vercel production env vars still include `MONGO_URI` and `JWT_SECRET`.
- [ ] After Vercel deploys the formatting code, spot-check the customer-side WhatsApp catalogue: descriptions should be plain text and Automatic Dispenser/Mini Diffuser/Diffuser should show full prices instead of `3`, `23`, or `52`.

## Blocked On
- None for GitHub writes: `shivanshu407` has write access to `naramadaessence/broadcast`; push deployment changes directly to `origin`.
- Vercel/MongoDB setup is manual: the code cannot create the client's Atlas database or set Vercel env vars from this local checkout.

## Decisions Needed
- None for this change.

## Next Steps (for the next agent session)
1. Run `git status --short --branch` and confirm local `main` tracks `origin/main` for `naramadaessence/broadcast`.
2. Confirm the latest formatting commit has deployed to Vercel, then ask the client/user to refresh/check the WhatsApp customer catalogue. Live MongoDB has already been repaired and `Publish to WhatsApp` queued 27 products with 0 failures.
3. Do not run `Sync from Meta` as the first repair action if Meta has already been poisoned with `3.00 INR`/`23.00 INR`/`52.00 INR`; repair from a trusted source first, then publish to Meta.
4. If customer WhatsApp still only shows the test product, inspect Meta Commerce Manager diagnostics and WhatsApp channel/catalog attachment for catalogue `***8512`.
5. Verify Settings -> Automation & Hours, Knowledge Base, Test Your Bot, Chat Inbox timestamps, Resolve Handoff, teach-from-chat, commerce filters, the single resolve action, support-feedback thank-you, inbox polling refresh, and no-match triage for noise versus meaningful candidate questions.
6. Rotate/delete the previously exposed Atlas user from the old hardcoded URI if that manual cleanup has not already been completed.

## Do Not Touch
- Do not reintroduce hardcoded MongoDB credentials or point this fork at the original SaaS database.
- Do not restore external AI provider requirements; Smart Automation is local with lexical fallback.
- Do not convert this into a tenant-seat SaaS deployment unless the client requirement changes.
