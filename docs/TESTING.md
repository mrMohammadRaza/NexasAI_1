# NexusTwin AI — Testing & Verification Guide

## 1. Automated Backend & WebSocket Integration Tests
Ensure the backend is running on port `5000` (or the test script will start/target `http://localhost:5000`):
```bash
cd backend
npm test
```
Tests covered by `backend/test_integration.js`:
- `GET /api/health`
- `POST /api/auth/login` & `GET /api/auth/me`
- `GET /api/machines`, `POST /api/machines`, `DELETE /api/machines/:id`
- `POST /api/machines/:id/fault`, `/safeguard`, `/reset`
- `POST /api/ai/copilot` & `POST /api/ai/what-if`
- `GET /api/alerts`, `GET /api/maintenance`, `GET /api/reports/summary`, `GET /api/reports/export`

## 2. Frontend Production Build Check
```bash
cd frontend
npm run build
```
Verifies Vite bundling, JSX/ES module integrity, Tailwind CSS compilation, and lazy chunk splitting (`MotorTwin3D-*.js`).
