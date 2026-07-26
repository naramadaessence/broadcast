# Narmada Broadcast

Single-client WhatsApp broadcast, catalogue, orders, chat inbox, and smart FAQ
workspace deployed independently on Vercel.

## Stack

| Layer | Technology |
|-------|------------|
| Frontend | Preact + Vite + Zustand |
| Backend | Express.js on Vercel Node functions |
| Database | MongoDB Atlas via Mongoose |
| WhatsApp | Meta Cloud API |
| Smart Automation | Local embeddings with lexical fallback; no external provider key |
| Deployment | Vercel from `naramadaessence/broadcast` |

## Local Setup

```bash
cd backend
npm install

cd ../frontend
npm install
```

Create `backend/.env` for local development:

```env
PORT=3000
NODE_ENV=development
MONGO_URI=<mongodb-connection-string>
JWT_SECRET=<strong-random-jwt-secret>
```

Run locally:

```bash
cd backend
npm run dev

cd ../frontend
npm run dev
```

The frontend dev server proxies `/api/*` to `http://localhost:3000` by default.

## Verification

```bash
cd backend
npm test
npm audit --audit-level=high

cd ../frontend
npm run lint
npm run build
npm audit --audit-level=high
```

## Vercel Environment

Set these in Vercel before deploying:

```env
MONGO_URI=<mongodb-connection-string>
JWT_SECRET=<strong-random-jwt-secret>
CORS_ORIGINS=https://broadcast-gilt.vercel.app
APP_DOMAIN=broadcast-gilt.vercel.app
```

Important: do not commit real MongoDB, JWT, Meta, Razorpay, or Shopify secrets.

## Hostinger Node.js Web Hosting

This is Passenger-based shared hosting, which differs from Vercel in ways that
matter:

- **Startup file** must be one of `app.js`, `index.js`, or `server.js` (all three
  exist at the repo root and inside `backend/` as one-line proxies). Passenger
  serves a 503 with no application logs when it cannot find the configured file.
- **Install without the optional embedding stack.** `@huggingface/transformers`
  pulls ~250 MB of onnxruntime binaries and downloads a ~100 MB model on first
  use, which shared plans generally cannot afford:

  ```bash
  cd backend && npm ci --omit=optional
  ```

  That takes `node_modules` from ~408 MB to ~36 MB. Smart FAQ then matches with
  local lexical scoring; set `DISABLE_LOCAL_EMBEDDINGS=true` to skip embeddings
  even when the package is installed.

  Omitting it also clears the backend's audit report. All four high-severity
  advisories (`adm-zip`, `sharp`) arrive through `onnxruntime-node` under
  `@huggingface/transformers` and have no upstream fix, so `npm audit
  --omit=optional` reports zero. A full install reports four.
- **Build the frontend before uploading.** Nothing on the host runs Vite, and
  `frontend/dist` is gitignored, so run `npm run build:frontend` locally and
  upload the generated `frontend/dist`. Without it the server answers `/` with
  API JSON instead of the app.

Required environment variables:

```env
NODE_ENV=production
MONGO_URI=<mongodb-connection-string>
JWT_SECRET=<strong-random-jwt-secret>
CORS_ORIGINS=https://<your-domain>
APP_DOMAIN=<your-domain>
DISABLE_LOCAL_EMBEDDINGS=true
```

`JWT_SECRET` is not optional in practice: without it the app falls back to a
committed default string, so anyone reading this repository could mint valid
admin tokens. Allow the host's outbound IP in MongoDB Atlas Network Access.

One limitation remains on this tier: Passenger idles the process out between
requests, so the job queue and Shopify sync only advance while traffic is
arriving — scheduled broadcasts can stall until the next request wakes the app.

Sending audio is not supported. The composer has no recorder and the send-media
endpoint rejects `audio/*` uploads, which also removes the `ffmpeg` dependency
that shared hosting could not satisfy. Inbound voice notes from customers are
still received and playable in the chat inbox.

## Documentation

Read `knowledge-base/README.md` first, then `knowledge-base/DEPLOYMENT.md` for
the Vercel/MongoDB setup and `knowledge-base/chatbot.md` for Smart FAQ behavior.
