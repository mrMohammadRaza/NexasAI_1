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
