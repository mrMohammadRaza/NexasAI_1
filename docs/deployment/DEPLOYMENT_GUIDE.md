# NexusTwin AI — Deployment Guide

## Option 1: Docker Compose (Recommended Full Stack)
From `NexusTwin-AI/`:
```bash
docker compose up --build -d
```
Services started:
- **Frontend (Nginx + SPA + Reverse Proxy):** `http://localhost:80`
- **Backend (Node.js + Socket.IO + MQTT Bridge):** `http://localhost:5000`
- **AI Service (Python FastAPI):** `http://localhost:8000`
- **MQTT Broker (Eclipse Mosquitto):** `localhost:1883`

## Vercel authentication configuration (required)

The production Vercel deployment uses serverless functions. The in-memory/JSON development authentication store is not persistent across function instances, so **legacy JWT registration/login is disabled in Vercel production**. Configure Supabase Auth before using the production login page.

Set these environment variables in the **backend Vercel service/project**:
- `SUPABASE_URL` — your Supabase project URL
- `SUPABASE_ANON_KEY` — your Supabase publishable/anon key
- `TURNSTILE_SECRET_KEY` — only if Cloudflare Turnstile is enabled

Set these variables in the **frontend Vercel service/project**:
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` when configuring manually; or
- use the Supabase Vercel integration variables `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the frontend now supports these names directly)
- `VITE_TURNSTILE_SITE_KEY` — only if Cloudflare Turnstile is enabled

The Supabase integration's public `SUPABASE_PUBLISHABLE_KEY` is also supported by the Vite frontend. Never expose `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY) to browser code.

After saving variables, redeploy **both** frontend and backend services. Vite variables are embedded at build time, so changing frontend variables without rebuilding will not update the deployed app.

Verify the backend configuration at `GET /api/auth/config`. In production it must return `provider: "supabase"`. If it returns `unconfigured`, the backend Supabase variables are missing. If it returns `supabase` but the browser reports missing frontend variables, configure the frontend variables and rebuild.

For local development, the legacy demo accounts in README are available only when `NODE_ENV` is not `production`. They are not production credentials. Production users must register through Supabase Auth; if email confirmation is enabled, confirm the message before signing in.

## Option 2: Split Cloud Deployment (Vercel + Render/Railway)
1. **Backend (Render / Railway / VPS):**
   - Root directory: `backend`
   - Build command: `npm ci`
   - Start command: `node server.js`
   - Environment variables: `PORT`, `JWT_SECRET`, `FRONTEND_ORIGIN=https://your-frontend.vercel.app`, `MONGODB_URI` (optional), `MQTT_BROKER_URL`.
2. **Frontend (Vercel / Netlify):**
   - Root directory: `frontend`
   - Build command: `npm run build`
   - Output directory: `dist`
   - Environment variables: `VITE_API_URL=https://your-backend.onrender.com/api`, `VITE_WS_URL=https://your-backend.onrender.com`
3. **Health Verification:**
   - Check `GET /api/health` → expect `{"status":"OK", ...}`.

## Gemini AI Copilot Configuration

The backend can optionally call Gemini for a grounded explanation of machine telemetry. Configure `GEMINI_API_KEY` as a **server-only** Vercel environment variable for Preview and Production. Do not use a `VITE_` or `NEXT_PUBLIC_` prefix for this key and never expose it in frontend code. Optionally set `GEMINI_MODEL` (default: `gemini-3.8-flash`).

The Copilot keeps the deterministic telemetry/ISO diagnostics as its baseline and uses Gemini only to explain the supplied evidence. If the key is missing, Gemini is unavailable, or the response cannot be parsed, the endpoint falls back to the existing diagnostic. The AI Copilot is advisory and must not be used as a safety-rated machine-control system.

