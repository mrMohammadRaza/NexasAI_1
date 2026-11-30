# NexusTwin AI — Engineering Implementation Audit

**Audit Date:** 2026-11-30  
**Repository:** `https://github.com/mrMohammadRaza/NexasAI_1`

---

## 1. Existing Architecture
- **Frontend (`frontend/`):** React 18 + Vite 5 + Tailwind CSS 4 + Framer Motion + Three.js / React Three Fiber / Drei + Recharts + Socket.IO Client.
- **Backend (`backend/`):** Node.js + Express 4 + Socket.IO 4 + `mqtt` 5 + `bcryptjs` + `jsonwebtoken` + `mongoose` 8 (currently using JSON file store fallback `backend/store.js`).
- **AI Service (`ai-service/`):** Python 3.11+ FastAPI + NumPy (`main.py`).
- **Firmware (`firmware/`):** ESP32 FreeRTOS dual-core sketch (`nexustwin_esp32.ino`).
- **Deployment:** `vercel.json` (multi-service), `docker-compose.yml`, service Dockerfiles, `.env.example`.

## 2. Feature Classification

| Module / Capability | Current Status | Findings & Gaps |
| :--- | :--- | :--- |
| **Frontend UI & 9+ Views** | Working | Glassmorphic Command Center, Overview, 3D Digital Twin, Design Studio, Live Monitoring, Fleet, AI Diagnostics, Alerts, Maintenance, Reports, Settings. |
| **3D Digital Twin & Design Studio** | Working | 15 Motor Library, Parametric Motor CAD (`ParametricMotorMesh.jsx`), 16 Equipment Catalog, Machine Builder (`MachineAssemblyMesh.jsx`), `.GLB` export, Twin registration. |
| **Backend Auth & RBAC** | Incomplete / Security Gap | Only `/api/auth/login` & `/api/auth/me` exist. Missing `/register`, `/refresh`, `/logout`, `helmet`, `express-rate-limit`, input sanitization, Socket.IO JWT auth, and route-level RBAC middleware. Hardcoded fallback JWT secret in `server.js`. |
| **Database Persistence** | Partially Working | `mongoose` is installed, `MONGODB_URI` connects if set, but no Mongoose Schemas exist (`User`, `Machine`, `Device`, `Telemetry`, `Alert`, `MaintenanceRecord`, `WorkOrder`, `MotorDesign`, `AuditLog`) and all CRUD uses `backend/store.js` JSON file. |
| **MQTT & Live Telemetry** | Partially Working | MQTT client subscribes to `nexustwin/+/telemetry`, but lacks explicit `WAITING FOR DEVICE` / `DEVICE OFFLINE` / `STALE DATA` heartbeat tracking, device registration, and strict topic/payload validation. |
| **ESP32 Firmware** | Incomplete | `nexustwin_esp32.ino` uses placeholder `analogRead` and hardcoded temp/current instead of real `MPU6050` I2C, `DallasTemperature` DS18B20 OneWire, calibrated `ACS712`, and interrupt-driven RPM windowing. |
| **Hardware Safety** | Needs Hardening | Software relay command lacks fault-latching, reset authorization, and clear documentation separating hardware E-stop from software monitoring. |
| **AI Service (`ai-service/`)** | Partially Working | Uses heuristic MSE formula instead of a trained `scikit-learn` `IsolationForest` pipeline with model metadata/versioning and structured RCA. |

## 3. Phased Remediation Plan
1. **Phase 2 (Security & RBAC):** Add `helmet`, `express-rate-limit`, strict input validation/sanitization, `/api/auth/register`, `/api/auth/refresh`, `/api/auth/logout`, 6-role RBAC middleware, audit logging, and Socket.IO JWT auth (preserving backward-compatible demo/test flows via explicit auth headers).
2. **Phase 3 (Database Architecture):** Create Mongoose schemas in `backend/models.js` (`User`, `Machine`, `Device`, `Telemetry`, `Alert`, `MaintenanceRecord`, `WorkOrder`, `MotorDesign`, `AuditLog`) + historical telemetry query API (`/api/telemetry/history` with `1h`, `24h`, `7d`, `30d`, custom range) and explicit `dbMode` reporting.
3. **Phase 4 (MQTT & Live Telemetry):** Implement `WAITING FOR DEVICE` / `DEVICE OFFLINE` / `STALE DATA` heartbeat state machine, device registration (`/api/devices`), and strict `nexustwin/devices/{deviceId}/telemetry|status|commands|events` topic validation.
4. **Phase 5 & 6 (ESP32 Firmware & Safety):** Implement real MPU6050 I2C, DS18B20 OneWire, ACS712 RMS current, IR RPM ISR, watchdog, fault-latched relay logic, and `FIRMWARE_SETUP.md`.
5. **Phase 7 (AI Service):** Upgrade `ai-service/main.py` with `scikit-learn` `IsolationForest` trained on baseline operational envelopes + model metadata + structured RCA + `AI_MODEL_DOCUMENTATION.md`.
6. **Phase 8–15 (Testing, Docs & Final Report):** Expand `backend/test_integration.js` for auth, RBAC, telemetry history, device heartbeat, and Design Studio; run `vite build` and push to GitHub.
