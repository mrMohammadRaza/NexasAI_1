# NexusTwin AI — Team AuraTech

> **Intelligent Industrial Digital Twin & Autonomous Operations Platform**  
> *Central India Hackathon 4.0 (CIH 4.0) – Deep-Tech Edition*

---

## Overview

NexusTwin AI couples a physical rotating-machine testbed (ESP32 + MPU6050 + DS18B20 + ACS712 + IR Tachometer + 5V Safe Cutoff Relay) with a real-time **WebGL 3D Spatial Digital Twin**, **Socket.IO `<50ms` telemetry bus**, **ISO 10816-3 diagnostics**, and a **Physics-Informed What-If Simulation Lab**.

## Repository Structure

```text
NexusTwin-AI/
├── backend/              # Node.js + Express + Socket.IO + MQTT Bridge + JSON/MongoDB Store
├── frontend/             # React 18 + Vite + Tailwind + Three.js/R3F + Framer Motion + Recharts
├── ai-service/           # Python FastAPI microservice (Autoencoder MSE + What-If Surrogate)
├── firmware/             # ESP32 FreeRTOS dual-core C++ edge firmware
├── docs/
│   ├── api/              # REST & Socket.IO API Reference
│   ├── architecture/     # Architectural specs & blueprint
│   ├── deployment/       # Docker & Cloud Deployment Guide
│   ├── hardware/         # ESP32 Wiring, Pinouts & BOM Setup
│   └── TESTING.md        # Automated & Manual Verification Guide
├── docker-compose.yml    # Full multi-container stack (Mosquitto + AI + Backend + Frontend)
├── PROGRESS_CHECKLIST.md # Live implementation & verification status
└── start_dev.ps1         # One-click local dev launcher (Windows PowerShell)
```

## Quick Start (Local Development)

1. **Configure Environment Variables** (never commit `.env`):
   - Copy `backend/.env.example` to `backend/.env`
   - Copy `frontend/.env.example` to `frontend/.env`
2. **Start Backend (`http://localhost:5000`)**:
   ```bash
   cd backend
   npm install
   npm start
   ```
3. **Start Frontend (`http://localhost:5173`)**:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
4. **Optional — Start Python AI Microservice (`http://localhost:8000`)**:
   ```bash
   cd ai-service
   pip install -r requirements.txt
   uvicorn main:app --reload --port 8000
   ```

## Local Development Demo Credentials
These seeded accounts are available only in non-production local development (`NODE_ENV` must not be `production`). They are not production credentials.
- **Super Admin:** `superadmin@nexustwin.ai` / `super123`
- **Admin:** `admin@nexustwin.ai` / `admin123`
- **Reliability Engineer:** `engineer@nexustwin.ai` / `engineer123`

For Vercel production, configure Supabase Auth environment variables for both frontend and backend before using login or registration. Follow [Vercel authentication configuration](docs/deployment/DEPLOYMENT_GUIDE.md#vercel-authentication-configuration-required).

## Documentation Index
- [API Reference](docs/api/API_REFERENCE.md)
- [ESP32 Hardware & Firmware Setup](docs/hardware/ESP32_SETUP.md)
- [Deployment Guide](docs/deployment/DEPLOYMENT_GUIDE.md)
- [Testing & Verification Guide](docs/TESTING.md)
- [Progress Checklist](PROGRESS_CHECKLIST.md)
