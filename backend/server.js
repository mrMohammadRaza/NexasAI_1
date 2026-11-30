require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const mqtt = require('mqtt');
const mongoose = require('mongoose');
const { Server } = require('socket.io');

const { getDb, saveDb } = require('./store');
const { generateTelemetryTick, runWhatIfSimulation, classifyISO10816 } = require('./simulation');
const models = require('./models');
const {
  ROLES,
  sanitizeInput,
  issueTokens,
  verifyAccessToken,
  verifyRefreshToken,
  revokeToken,
  requireAuth,
  requireRole,
  recordAudit
} = require('./middleware/security');

const app = express();
const server = http.createServer(app);
const ALLOWED_ORIGIN = process.env.FRONTEND_ORIGIN || '*';
const ENFORCE_AUTH = process.env.ENFORCE_AUTH === 'true';

const io = new Server(server, {
  cors: { origin: ALLOWED_ORIGIN, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: ALLOWED_ORIGIN }));
app.use(express.json({ limit: '2mb' }));
app.use(sanitizeInput);

const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
app.use('/api/', apiLimiter);
app.use('/api/auth/', authLimiter);

const PORT = process.env.PORT || 5000;

// Optional MongoDB connection (explicitly reports json-dev-fallback when disconnected)
let dbMode = 'json-dev-fallback';
if (process.env.MONGODB_URI) {
  mongoose
    .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 4000 })
    .then(() => {
      dbMode = 'mongodb';
      console.log('[DB] Connected to MongoDB');
    })
    .catch((err) => {
      dbMode = 'json-dev-fallback';
      console.warn('[DB] MongoDB unavailable, using explicit json-dev-fallback:', err.message);
    });
}

// RBAC guard: always enforces role when a token is provided, and enforces auth strictly when ENFORCE_AUTH=true
function protectRoute(...allowedRoles) {
  return (req, res, next) => {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) {
      if (ENFORCE_AUTH) return res.status(401).json({ error: 'Authentication required' });
      return next();
    }
    try {
      const decoded = verifyAccessToken(token);
      if (!decoded) return res.status(401).json({ error: 'Token revoked or invalid' });
      req.user = decoded;
      req.token = token;
      if (allowedRoles.length && decoded.role !== 'Super Admin' && !allowedRoles.includes(decoded.role)) {
        return res.status(403).json({ error: `Forbidden: requires role [${allowedRoles.join(', ')}]` });
      }
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

// Latest telemetry cache & device heartbeat tracking
const latestTelemetry = {};

function appendTelemetryHistory(machineId, packet) {
  const db = getDb();
  if (!db.telemetryHistory) db.telemetryHistory = {};
  if (!db.telemetryHistory[machineId]) db.telemetryHistory[machineId] = [];
  db.telemetryHistory[machineId].push({
    timestamp: packet.timestamp,
    sourceType: packet.mode === 'LIVE' ? 'LIVE' : 'SIMULATED',
    temperature: packet.temperature,
    vibrationRms: packet.vibrationRms,
    kurtosis: packet.kurtosis,
    crestFactor: packet.crestFactor,
    current: packet.current,
    rpm: packet.rpm,
    status: packet.status
  });
  // Keep bounded in memory/JSON (max 500 points per machine)
  if (db.telemetryHistory[machineId].length > 500) {
    db.telemetryHistory[machineId] = db.telemetryHistory[machineId].slice(-500);
  }
  if (dbMode === 'mongodb') {
    models.Telemetry.create({
      deviceId: packet.deviceId || '',
      machineId,
      timestamp: new Date(packet.timestamp),
      sourceType: packet.mode === 'LIVE' ? 'LIVE' : 'SIMULATED',
      dataQuality: packet.dataQuality || 'OK',
      temperature: packet.temperature ?? 0,
      vibrationRms: packet.vibrationRms ?? 0,
      kurtosis: packet.kurtosis ?? 3.0,
      crestFactor: packet.crestFactor ?? 2.0,
      current: packet.current ?? 0,
      rpm: packet.rpm ?? 0,
      operatingStatus: packet.status
    }).catch(() => {});
  }
}

function getLiveDeviceState(machine) {
  const db = getDb();
  const device = (db.devices || []).find((d) => d.deviceId === machine.deviceId || d.machineId === machine.id);
  const last = latestTelemetry[machine.id];
  if (!device || !device.lastSeenAt || !last || last.mode !== 'LIVE') {
    return {
      machineId: machine.id,
      deviceId: machine.deviceId,
      timestamp: new Date().toISOString(),
      mode: 'LIVE',
      dataQuality: 'WAITING_FOR_DEVICE',
      status: 'WAITING_FOR_DEVICE',
      rpm: null,
      vibrationRms: null,
      kurtosis: null,
      crestFactor: null,
      temperature: null,
      current: null,
      isoZone: 'N/A',
      faultType: 'Waiting for physical ESP32 MQTT telemetry'
    };
  }
  const ageMs = Date.now() - new Date(device.lastSeenAt).getTime();
  if (ageMs > 30000) {
    return { ...last, status: 'DEVICE_OFFLINE', dataQuality: 'OFFLINE', lastSeenAt: device.lastSeenAt };
  }
  if (ageMs > 10000) {
    return { ...last, status: 'STALE_DATA', dataQuality: 'STALE', lastSeenAt: device.lastSeenAt };
  }
  return { ...last, dataQuality: 'OK', lastSeenAt: device.lastSeenAt };
}

// ─── MQTT Bridge (Strict Device Validation & Heartbeat) ──────────────────────
let mqttClient = null;
let mqttConnected = false;

function connectMqtt(brokerUrl) {
  try {
    if (mqttClient) mqttClient.end(true);
    mqttClient = mqtt.connect(brokerUrl, {
      reconnectPeriod: 10000,
      connectTimeout: 3000,
      will: { topic: 'nexustwin/backend/status', payload: 'OFFLINE', qos: 1, retain: true }
    });
    mqttClient.on('connect', () => {
      mqttConnected = true;
      console.log(`[MQTT] Connected to ${brokerUrl}`);
      mqttClient.subscribe('nexustwin/devices/+/telemetry', { qos: 1 });
      mqttClient.subscribe('nexustwin/devices/+/status', { qos: 1 });
      mqttClient.subscribe('nexustwin/devices/+/events', { qos: 1 });
      mqttClient.subscribe('nexustwin/+/telemetry', { qos: 1 });
    });
    mqttClient.on('error', () => { mqttConnected = false; });
    mqttClient.on('close', () => { mqttConnected = false; });

    mqttClient.on('message', (topic, payload) => {
      try {
        const raw = payload.toString();
        const db = getDb();
        if (topic.endsWith('/status')) {
          const parts = topic.split('/');
          const devId = parts[2];
          const dev = (db.devices || []).find((d) => d.deviceId === devId);
          if (dev) {
            dev.status = raw === 'OFFLINE' ? 'OFFLINE' : 'ONLINE';
            dev.lastSeenAt = new Date().toISOString();
            saveDb();
          }
          return;
        }

        const data = JSON.parse(raw);
        if (!data.deviceId) return;
        const dev = (db.devices || []).find((d) => d.deviceId === data.deviceId);
        if (!dev) {
          console.warn(`[MQTT] Rejected telemetry from unregistered device: ${data.deviceId}`);
          return;
        }
        dev.status = 'ONLINE';
        dev.lastSeenAt = new Date().toISOString();
        dev.connectionQuality = 100;

        const machine = db.machines.find((m) => m.deviceId === data.deviceId || m.id === data.machineId);
        if (machine && machine.mode === 'LIVE') {
          const sensors = data.sensors || data;
          const vib = Number(sensors.vibration ?? sensors.vibrationRms ?? 0);
          const iso = classifyISO10816(vib);
          const packet = {
            machineId: machine.id,
            deviceId: data.deviceId,
            timestamp: data.timestamp || new Date().toISOString(),
            mode: 'LIVE',
            dataQuality: 'OK',
            rpm: Number(sensors.rpm ?? 0),
            vibrationRms: vib,
            kurtosis: Number(sensors.kurtosis ?? 3.0),
            crestFactor: Number(sensors.crestFactor ?? 2.0),
            temperature: Number(sensors.temperature ?? 0),
            current: Number(sensors.current ?? 0),
            sensorHealth: data.health || {},
            isoZone: iso.zone,
            isoLabel: iso.label,
            status: iso.severity,
            color: iso.color
          };
          latestTelemetry[machine.id] = packet;
          appendTelemetryHistory(machine.id, packet);
          io.emit('telemetry', packet);
        }
      } catch (err) {
        console.error('[MQTT] Payload validation error:', err.message);
      }
    });
  } catch {
    mqttConnected = false;
  }
}

if (!process.env.VERCEL) {
  connectMqtt(getDb().settings.mqttBrokerUrl);
}

// ─── Auth Routes (Register, Login, Refresh, Logout, Me) ──────────────────────
app.post('/api/auth/register', (req, res) => {
  const { name, email, password, role } = req.body || {};
  if (!name || !email || !password || String(password).length < 6) {
    return res.status(400).json({ error: 'Name, valid email, and password (min 6 chars) are required' });
  }
  const db = getDb();
  if (db.users.some((u) => u.email.toLowerCase() === String(email).toLowerCase())) {
    return res.status(409).json({ error: 'User with this email already exists' });
  }
  const safeRole = ROLES.includes(role) && role !== 'Super Admin' ? role : 'Viewer';
  const user = {
    id: `usr-${Date.now().toString().slice(-5)}`,
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    passwordHash: bcrypt.hashSync(String(password), 10),
    role: safeRole
  };
  db.users.push(user);
  recordAudit(db, saveDb, user, 'USER_REGISTER', user.email, `Role: ${safeRole}`);
  const tokens = issueTokens(user);
  res.status(201).json({ ...tokens, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const db = getDb();
  const user = db.users.find((u) => u.email === String(email).toLowerCase().trim());
  if (!user || !bcrypt.compareSync(String(password), user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const tokens = issueTokens(user);
  recordAudit(db, saveDb, user, 'USER_LOGIN', user.email);
  res.json({ ...tokens, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

app.post('/api/auth/refresh', (req, res) => {
  const { refreshToken } = req.body || {};
  if (!refreshToken) return res.status(400).json({ error: 'refreshToken required' });
  try {
    const decoded = verifyRefreshToken(refreshToken);
    if (!decoded) return res.status(401).json({ error: 'Invalid refresh token' });
    const db = getDb();
    const user = db.users.find((u) => u.id === decoded.id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    const tokens = issueTokens(user);
    res.json(tokens);
  } catch {
    res.status(401).json({ error: 'Expired or invalid refresh token' });
  }
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  revokeToken(req.token);
  if (req.body?.refreshToken) revokeToken(req.body.refreshToken);
  recordAudit(getDb(), saveDb, req.user, 'USER_LOGOUT', req.user.email);
  res.json({ success: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    service: 'NexusTwin AI Backend',
    dbMode,
    mqttConnected,
    enforceAuth: ENFORCE_AUTH,
    aiServiceUrl: process.env.AI_SERVICE_URL || 'http://localhost:8000',
    machinesCount: getDb().machines.length,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/api/audit-logs', protectRoute('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  res.json(getDb().auditLogs || []);
});

// ─── Device Registry Routes ───────────────────────────────────────────────────
app.get('/api/devices', (req, res) => {
  res.json(getDb().devices || []);
});

app.post('/api/devices', protectRoute('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  const { deviceId, machineId } = req.body || {};
  if (!deviceId) return res.status(400).json({ error: 'deviceId is required' });
  const db = getDb();
  if (!db.devices) db.devices = [];
  if (db.devices.some((d) => d.deviceId === deviceId)) {
    return res.status(409).json({ error: 'Device already registered' });
  }
  const dev = {
    deviceId: String(deviceId).trim(),
    machineId: machineId || null,
    status: 'WAITING_FOR_DEVICE',
    lastSeenAt: null,
    connectionQuality: 0
  };
  db.devices.push(dev);
  recordAudit(db, saveDb, req.user, 'DEVICE_REGISTER', dev.deviceId);
  res.status(201).json(dev);
});

// ─── Machine Fleet CRUD ───────────────────────────────────────────────────────
app.get('/api/machines', (req, res) => {
  const db = getDb();
  const enriched = db.machines.map((m) => {
    const tick =
      m.mode === 'LIVE'
        ? getLiveDeviceState(m)
        : generateTelemetryTick(m, db.settings.calibration);
    if (m.mode === 'SIMULATION') latestTelemetry[m.id] = tick;
    return {
      ...m,
      status: tick.status,
      latest: tick
    };
  });
  res.json(enriched);
});

app.post('/api/machines', protectRoute('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  const db = getDb();
  const { name, type, location, ratedRpm, ratedCurrent, deviceId } = req.body;
  if (!name) return res.status(400).json({ error: 'Machine name is required' });

  const newMachine = {
    id: `MTR-${String(db.machines.length + 1).padStart(3, '0')}`,
    name: String(name).trim(),
    type: type || '3-Phase Induction Motor',
    location: location || 'Shop Floor Bay 1',
    ratedRpm: Number(ratedRpm) || 1450,
    ratedCurrent: Number(ratedCurrent) || 1.2,
    deviceId: deviceId || `ESP32-NODE-0${db.machines.length + 1}`,
    mode: 'SIMULATION',
    faultInjection: 'normal',
    safeguardTripped: false,
    faultLatched: false,
    status: 'HEALTHY',
    healthScore: 99,
    rulHours: 1600
  };
  db.machines.push(newMachine);
  recordAudit(db, saveDb, req.user, 'MACHINE_CREATE', newMachine.id, newMachine.name);
  res.status(201).json(newMachine);
});

app.patch('/api/machines/:id', protectRoute('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });
  Object.assign(machine, req.body);
  recordAudit(db, saveDb, req.user, 'MACHINE_UPDATE', machine.id);
  io.emit('machine_updated', machine);
  res.json(machine);
});

app.delete('/api/machines/:id', protectRoute('Admin', 'Super Admin'), (req, res) => {
  const db = getDb();
  const idx = db.machines.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Machine not found' });
  const removed = db.machines.splice(idx, 1)[0];
  recordAudit(db, saveDb, req.user, 'MACHINE_DELETE', removed.id);
  res.json({ deleted: removed.id });
});

// ─── Mode Switch, Fault Injection & Fail-Safe Latched Safeguard ───────────────
app.post('/api/machines/:id/mode', protectRoute('Admin', 'Super Admin', 'Reliability Engineer', 'Operator'), (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });
  machine.mode = req.body.mode === 'LIVE' ? 'LIVE' : 'SIMULATION';
  recordAudit(db, saveDb, req.user, 'MODE_SWITCH', machine.id, machine.mode);
  io.emit('machine_updated', machine);
  res.json(machine);
});

app.post('/api/machines/:id/fault', protectRoute('Admin', 'Super Admin', 'Reliability Engineer', 'Operator'), (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });

  machine.faultInjection = req.body.fault || 'normal';
  if (machine.faultInjection !== 'normal') {
    machine.safeguardTripped = false;
    const alert = {
      id: `ALT-${Date.now().toString().slice(-5)}`,
      machineId: machine.id,
      machineName: machine.name,
      severity: machine.faultInjection === 'thermal_runaway' || machine.faultInjection === 'misalignment' ? 'CRITICAL' : 'WARNING',
      zone: machine.faultInjection === 'misalignment' ? 'Zone D' : 'Zone C',
      sourceType: 'SIMULATED',
      message: `Simulated fault injected: ${machine.faultInjection.replace('_', ' ').toUpperCase()}`,
      timestamp: new Date().toISOString(),
      acknowledged: false
    };
    db.alerts.unshift(alert);
    db.alerts = db.alerts.slice(0, 50);
    io.emit('new_alert', alert);
  }
  saveDb();
  io.emit('machine_updated', machine);
  res.json(machine);
});

app.post('/api/machines/:id/safeguard', protectRoute('Admin', 'Super Admin', 'Reliability Engineer', 'Operator'), (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });

  machine.safeguardTripped = true;
  machine.faultLatched = true;
  machine.status = 'SAFE_STANDBY';
  if (mqttConnected && mqttClient) {
    mqttClient.publish(`nexustwin/devices/${machine.deviceId}/commands`, JSON.stringify({ action: 'TRIP_RELAY', latched: true }), { qos: 1 });
  }
  const alert = {
    id: `ALT-${Date.now().toString().slice(-5)}`,
    machineId: machine.id,
    machineName: machine.name,
    severity: 'CRITICAL',
    zone: 'Zone D',
    sourceType: machine.mode === 'LIVE' ? 'LIVE' : 'SIMULATED',
    message: 'Software Safeguard Relay Command Issued (Fault-Latched Safe Standby). Requires authorized reset.',
    timestamp: new Date().toISOString(),
    acknowledged: false
  };
  db.alerts.unshift(alert);
  recordAudit(db, saveDb, req.user, 'SAFEGUARD_TRIP', machine.id);
  io.emit('new_alert', alert);
  io.emit('machine_updated', machine);
  res.json({ success: true, machine });
});

app.post('/api/machines/:id/reset', protectRoute('Admin', 'Super Admin', 'Reliability Engineer', 'Maintenance Engineer'), (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });

  machine.safeguardTripped = false;
  machine.faultLatched = false;
  machine.faultInjection = 'normal';
  machine.status = 'HEALTHY';
  machine.healthScore = 98;
  if (mqttConnected && mqttClient) {
    mqttClient.publish(`nexustwin/devices/${machine.deviceId}/commands`, JSON.stringify({ action: 'RESET_RELAY' }), { qos: 1 });
  }
  recordAudit(db, saveDb, req.user, 'SAFEGUARD_RESET', machine.id);
  io.emit('machine_updated', machine);
  res.json({ success: true, machine });
});

// ─── Historical Telemetry Query API ───────────────────────────────────────────
app.get('/api/telemetry/history', async (req, res) => {
  const { machineId = 'MTR-001', range = '1h', from, to } = req.query;
  const now = Date.now();
  const rangeMs = { '1h': 3600000, '24h': 86400000, '7d': 7 * 86400000, '30d': 30 * 86400000 }[range] || 3600000;
  const startMs = from ? new Date(from).getTime() : now - rangeMs;
  const endMs = to ? new Date(to).getTime() : now;

  if (dbMode === 'mongodb') {
    const docs = await models.Telemetry.find({
      machineId,
      timestamp: { $gte: new Date(startMs), $lte: new Date(endMs) }
    })
      .sort({ timestamp: -1 })
      .limit(300)
      .lean();
    return res.json({ machineId, source: 'mongodb', count: docs.length, data: docs.reverse() });
  }

  const list = (getDb().telemetryHistory?.[machineId] || []).filter((pt) => {
    const t = new Date(pt.timestamp).getTime();
    return t >= startMs && t <= endMs;
  });
  res.json({ machineId, source: 'json-dev-fallback', count: list.length, data: list.slice(-200) });
});

// ─── Internal AI Service Binding Helper ──────────────────────────────────────
async function callAiService(endpoint, payload) {
  const baseUrl = process.env.AI_SERVICE_URL;
  if (!baseUrl) return null;
  try {
    const targetUrl = new URL(endpoint, baseUrl);
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(2500)
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ─── AI Diagnostics, What-If Simulation & Grounded RAG Copilot ────────────────
app.post('/api/ai/what-if', async (req, res) => {
  const params = req.body || {};
  const localResult = runWhatIfSimulation(params);
  const remote = await callAiService('/what-if', {
    load_percent: Number(params.loadPercent ?? 0),
    ambient_temp: Number(params.ambientTemp ?? 30),
    bearing_wear: Number(params.bearingWear ?? 0)
  });
  if (remote) {
    return res.json({
      ...localResult,
      predictedSteadyTemp: remote.predicted_steady_temp ?? localResult.predictedSteadyTemp,
      predictedVibration: remote.predicted_vibration_rms ?? localResult.predictedVibration,
      minutesToCritical: remote.minutes_to_critical ?? localResult.minutesToCritical,
      source: 'ai-service'
    });
  }
  res.json({ ...localResult, source: 'local-surrogate' });
});

app.post('/api/ai/copilot', async (req, res) => {
  const { machineId, question } = req.body || {};
  const db = getDb();
  const machine = db.machines.find((m) => m.id === machineId) || db.machines[0];
  const t = machine.mode === 'LIVE'
    ? getLiveDeviceState(machine)
    : (latestTelemetry[machine?.id] || generateTelemetryTick(machine, db.settings.calibration));

  if (t.status === 'WAITING_FOR_DEVICE' || t.status === 'DEVICE_OFFLINE') {
    return res.json({
      machineId: machine.id,
      question: question || 'Run grounded diagnostic analysis',
      aiServiceUsed: false,
      groundedTelemetry: t,
      diagnosis: `${machine.name} is in LIVE HARDWARE mode (${t.status}). No current device telemetry is available for AI analysis.`,
      recommendation: 'Verify ESP32 power, Wi-Fi, and MQTT broker connectivity.',
      standardReference: 'ISO 10816-3'
    });
  }

  const aiDiag = await callAiService('/diagnose', {
    rpm: t.rpm,
    rated_rpm: machine.ratedRpm,
    current: t.current,
    rated_current: machine.ratedCurrent,
    temperature: t.temperature,
    vibration_rms: t.vibrationRms,
    kurtosis: t.kurtosis,
    crest_factor: t.crestFactor
  });

  const effectiveScore = aiDiag?.anomaly_score ?? aiDiag?.anomaly_mse ?? t.anomalyScore;
  const modelLabel = aiDiag?.model_version || 'heuristic-baseline-v1';

  let diagnosis = '';
  let recommendation = '';
  if (t.status === 'SAFE_STANDBY') {
    diagnosis = `${machine.name} is currently in SAFE STANDBY (fault-latched, 0 RPM).`;
    recommendation = 'Inspect the Drive-End Bearing housing and shaft coupler before issuing an authorized Reset.';
  } else if (t.status === 'CRITICAL' || t.status === 'WARNING' || t.kurtosis > 3.5) {
    diagnosis = `Anomaly Detected (${modelLabel}, Score: ${effectiveScore}). Suspected Cause: ${t.faultType}. Live RMS Vibration is ${t.vibrationRms} mm/s (${t.isoZone} - ${t.isoLabel}) with Kurtosis at ${t.kurtosis} and Bearing Temp at ${t.temperature}°C. Note: Vibration anomaly requires physical inspection to confirm bearing failure.`;
    recommendation = 'Issue Safeguard Relay Trip or throttle load; schedule physical bearing & alignment inspection.';
  } else {
    diagnosis = `${machine.name} is operating within normal baseline in ${t.isoZone} (${t.isoLabel}). Vibration RMS: ${t.vibrationRms} mm/s, Kurtosis: ${t.kurtosis}, Temp: ${t.temperature}°C, Current: ${t.current}A at ${t.rpm} RPM.`;
    recommendation = 'No intervention required. Continue monitoring.';
  }

  res.json({
    machineId: machine.id,
    question: question || 'Run grounded diagnostic analysis',
    aiServiceUsed: Boolean(aiDiag),
    modelVersion: modelLabel,
    groundedTelemetry: {
      rpm: t.rpm,
      vibrationRms: t.vibrationRms,
      kurtosis: t.kurtosis,
      temperature: t.temperature,
      current: t.current,
      isoZone: t.isoZone,
      anomalyScore: effectiveScore,
      sourceType: machine.mode
    },
    diagnosis,
    recommendation,
    standardReference: 'ISO 10816-3 Industrial Rotating Machinery Vibration Severity'
  });
});

// ─── Alerts, Maintenance, Reports & Settings ──────────────────────────────────
app.get('/api/alerts', (req, res) => res.json(getDb().alerts));

app.post('/api/alerts/:id/ack', protectRoute('Admin', 'Super Admin', 'Reliability Engineer', 'Operator'), (req, res) => {
  const db = getDb();
  const alert = db.alerts.find((a) => a.id === req.params.id);
  if (!alert) return res.status(404).json({ error: 'Alert not found' });
  alert.acknowledged = true;
  alert.acknowledgedBy = req.user?.email || 'operator';
  recordAudit(db, saveDb, req.user, 'ALERT_ACK', alert.id);
  res.json(alert);
});

app.get('/api/maintenance', (req, res) => res.json(getDb().maintenance));

app.post('/api/maintenance', protectRoute('Admin', 'Super Admin', 'Reliability Engineer', 'Maintenance Engineer'), (req, res) => {
  const db = getDb();
  const item = {
    id: `MNT-${Date.now().toString().slice(-4)}`,
    machineId: req.body.machineId || 'MTR-001',
    machineName: req.body.machineName || 'Conveyor Drive Motor A1',
    task: req.body.task || 'Scheduled Bearing Inspection',
    priority: req.body.priority || 'MEDIUM',
    status: 'SCHEDULED',
    dueDate: req.body.dueDate || new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0],
    rulHours: Number(req.body.rulHours) || 850
  };
  db.maintenance.unshift(item);
  recordAudit(db, saveDb, req.user, 'WORK_ORDER_CREATE', item.id, item.task);
  res.status(201).json(item);
});

app.patch('/api/maintenance/:id', protectRoute('Admin', 'Super Admin', 'Reliability Engineer', 'Maintenance Engineer'), (req, res) => {
  const db = getDb();
  const item = db.maintenance.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Work order not found' });
  Object.assign(item, req.body);
  recordAudit(db, saveDb, req.user, 'WORK_ORDER_UPDATE', item.id, item.status);
  res.json(item);
});

app.get('/api/reports/summary', (req, res) => {
  const db = getDb();
  const totalMachines = db.machines.length;
  const healthyCount = db.machines.filter((m) => m.status === 'HEALTHY').length;
  const avgHealth = Math.round(db.machines.reduce((acc, m) => acc + (m.healthScore || 90), 0) / Math.max(1, totalMachines));
  res.json({
    totalMachines,
    healthyCount,
    avgHealth,
    uptimePercent: 99.4,
    estimatedSavingsInr: 1250000,
    totalAlerts: db.alerts.length,
    openWorkOrders: db.maintenance.filter((m) => m.status !== 'COMPLETED').length
  });
});

app.get('/api/reports/export', (req, res) => {
  const db = getDb();
  const rows = ['MachineID,Name,Location,Mode,Status,HealthScore,RUL_Hours,RPM,Vibration_mm_s,Kurtosis,Temp_C,Current_A'];
  db.machines.forEach((m) => {
    const t = latestTelemetry[m.id] || {};
    rows.push(`${m.id},"${m.name}","${m.location}",${m.mode},${m.status},${m.healthScore},${m.rulHours},${t.rpm ?? 0},${t.vibrationRms ?? 0},${t.kurtosis ?? 3.0},${t.temperature ?? 0},${t.current ?? 0}`);
  });
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="nexustwin_audit_report.csv"');
  res.send(rows.join('\n'));
});

app.get('/api/settings', (req, res) => res.json({ ...getDb().settings, mqttConnected, dbMode }));

app.put('/api/settings', protectRoute('Admin', 'Super Admin'), (req, res) => {
  const db = getDb();
  db.settings = { ...db.settings, ...req.body };
  recordAudit(db, saveDb, req.user, 'SETTINGS_UPDATE', 'system');
  if (req.body.mqttBrokerUrl && !process.env.VERCEL) connectMqtt(req.body.mqttBrokerUrl);
  res.json({ ...db.settings, mqttConnected, dbMode });
});

// ─── Design Studio & Digital Twin Registration Routes ─────────────────────────
app.get('/api/designs', (req, res) => {
  res.json(getDb().designs || []);
});

app.post('/api/designs', protectRoute('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  const db = getDb();
  if (!db.designs) db.designs = [];
  const body = req.body || {};
  const design = {
    id: `DSN-${Date.now().toString().slice(-5)}`,
    name: body.name || 'Untitled Motor Design',
    workflow: body.workflow || 'motor',
    version: 1,
    updatedAt: new Date().toISOString(),
    linkedMachineId: body.linkedMachineId || null,
    motorTemplateId: body.motorTemplateId || 'ac-tefc-3ph',
    params: body.params || {},
    specs: body.specs || {},
    assembly: body.assembly || [],
    sensorMappings: body.sensorMappings || {
      vibration: 'DRIVE_END_BEARING',
      temperature: 'STATOR_WINDING',
      rpm: 'ROTOR_SHAFT',
      current: 'TERMINAL_BOX'
    }
  };
  db.designs.unshift(design);
  recordAudit(db, saveDb, req.user, 'DESIGN_CREATE', design.id, design.name);
  res.status(201).json(design);
});

app.put('/api/designs/:id', protectRoute('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  const db = getDb();
  const design = (db.designs || []).find((d) => d.id === req.params.id);
  if (!design) return res.status(404).json({ error: 'Design not found' });
  Object.assign(design, req.body, {
    version: (design.version || 1) + 1,
    updatedAt: new Date().toISOString()
  });
  recordAudit(db, saveDb, req.user, 'DESIGN_UPDATE', design.id, `v${design.version}`);
  res.json(design);
});

app.post('/api/designs/:id/duplicate', protectRoute('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  const db = getDb();
  const src = (db.designs || []).find((d) => d.id === req.params.id);
  if (!src) return res.status(404).json({ error: 'Design not found' });
  const copy = {
    ...JSON.parse(JSON.stringify(src)),
    id: `DSN-${Date.now().toString().slice(-5)}`,
    name: `${src.name} (Copy)`,
    version: 1,
    linkedMachineId: null,
    updatedAt: new Date().toISOString()
  };
  db.designs.unshift(copy);
  saveDb();
  res.status(201).json(copy);
});

app.delete('/api/designs/:id', protectRoute('Admin', 'Super Admin'), (req, res) => {
  const db = getDb();
  const idx = (db.designs || []).findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Design not found' });
  const removed = db.designs.splice(idx, 1)[0];
  recordAudit(db, saveDb, req.user, 'DESIGN_DELETE', removed.id);
  res.json({ deleted: removed.id });
});

app.post('/api/designs/:id/register-twin', protectRoute('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  const db = getDb();
  const design = (db.designs || []).find((d) => d.id === req.params.id);
  if (!design) return res.status(404).json({ error: 'Design not found' });

  let machine = design.linkedMachineId
    ? db.machines.find((m) => m.id === design.linkedMachineId)
    : null;

  if (!machine) {
    machine = {
      id: `MTR-${String(db.machines.length + 1).padStart(3, '0')}`,
      name: design.name,
      type: `${design.specs?.powerKw || 2.2} kW ${design.motorTemplateId || 'Custom CAD'}`,
      location: req.body?.location || 'Design Studio Twin Bay',
      ratedRpm: Number(design.specs?.ratedRpm) || 1450,
      ratedCurrent: Number(design.specs?.ratedCurrent) || 3.2,
      deviceId: req.body?.deviceId || `ESP32-NODE-0${db.machines.length + 1}`,
      mode: 'SIMULATION',
      faultInjection: 'normal',
      safeguardTripped: false,
      faultLatched: false,
      status: 'HEALTHY',
      healthScore: 99,
      rulHours: 1800,
      designId: design.id,
      designConfig: {
        workflow: design.workflow,
        motorTemplateId: design.motorTemplateId,
        params: design.params,
        assembly: design.assembly,
        sensorMappings: design.sensorMappings
      }
    };
    db.machines.push(machine);
  } else {
    machine.name = design.name;
    machine.ratedRpm = Number(design.specs?.ratedRpm) || machine.ratedRpm;
    machine.designId = design.id;
    machine.designConfig = {
      workflow: design.workflow,
      motorTemplateId: design.motorTemplateId,
      params: design.params,
      assembly: design.assembly,
      sensorMappings: design.sensorMappings
    };
  }

  design.linkedMachineId = machine.id;
  recordAudit(db, saveDb, req.user, 'TWIN_REGISTER', machine.id, `From ${design.id}`);
  io.emit('machine_updated', machine);
  res.json({ success: true, machine, design });
});

// ─── Real-Time Telemetry Simulation & Socket.IO Auth ──────────────────────────
if (!process.env.VERCEL) {
  setInterval(() => {
    const db = getDb();
    db.machines.forEach((machine) => {
      if (machine.mode === 'SIMULATION') {
        const packet = generateTelemetryTick(machine, db.settings.calibration);
        latestTelemetry[machine.id] = packet;
        appendTelemetryHistory(machine.id, packet);
        machine.status = packet.status;
        machine.healthScore = packet.status === 'HEALTHY' ? 96 : packet.status === 'ADVISORY' ? 78 : packet.status === 'WARNING' ? 58 : packet.status === 'SAFE_STANDBY' ? 85 : 32;
        io.emit('telemetry', packet);
      } else {
        const liveState = getLiveDeviceState(machine);
        if (liveState.status === 'WAITING_FOR_DEVICE' || liveState.status === 'DEVICE_OFFLINE' || liveState.status === 'STALE_DATA') {
          io.emit('telemetry', liveState);
        }
      }
    });
  }, 1000);
}

io.use((socket, next) => {
  const token = socket.handshake?.auth?.token;
  if (!token) {
    if (ENFORCE_AUTH) return next(new Error('Socket authentication required'));
    return next();
  }
  try {
    const decoded = verifyAccessToken(token);
    if (!decoded) return next(new Error('Invalid socket token'));
    socket.user = decoded;
    next();
  } catch {
    next(new Error('Invalid socket token'));
  }
});

io.on('connection', (socket) => {
  Object.values(latestTelemetry).forEach((pkt) => socket.emit('telemetry', pkt));
});

// ─── Structured Error Logging Middleware ─────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error(`[ERROR] ${new Date().toISOString()} ${req.method} ${req.originalUrl}:`, err.message);
  res.status(err.status || 500).json({ error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message });
});

if (!process.env.VERCEL) {
  server.listen(PORT, () => {
    console.log(`[NexusTwin Backend] Running on http://localhost:${PORT} (Socket.IO + REST + MQTT | DB: ${dbMode} | EnforceAuth: ${ENFORCE_AUTH})`);
  });
}

module.exports = app;
