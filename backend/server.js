require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const http = require('http');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const mqtt = require('mqtt');
const mongoose = require('mongoose');
const { Server } = require('socket.io');

const { getDb, saveDb } = require('./store');
const { generateTelemetryTick, runWhatIfSimulation, classifyISO10816 } = require('./simulation');
const models = require('./models');
const { createMqttMessageProcessor } = require('./mqttHandler');
const {
  SESSION_COOKIE_NAME,
  ROLES,
  validateSecurityConfig,
  signSessionId,
  getCookieOptions,
  sanitizeInput,
  verifySocketSession,
  requireAuth,
  requireNonDemo,
  requireRole,
  sanitizeUser,
  recordAudit
} = require('./middleware/security');
const { createCloudflareAccessVerifier } = require('./middleware/cloudflareAccess');
const { seedDemoAccounts, getDemoDefinitionsFromEnv } = require('./seedDemoAccounts');
const { demoState, tickDemoTelemetry, recordDemoAudit, ingestDemoWokwiPacket } = require('./demoSandbox');

function isDemoUser(user) {
  return Boolean(user && (user.isDemo || user.provider === 'demo'));
}
const {
  findUserByEmail,
  listUsers,
  createViewerUser,
  updateUserLoginMeta,
  updateUserRole,
  updateUserStatus,
  createSession,
  revokeSessionById,
  recordLoginEvent,
  getLoginHistory
} = require('./sessionStore');

// Fail fast in production if required security/Cloudflare config is missing
validateSecurityConfig();

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const ALLOWED_ORIGINS = [
  ...(process.env.FRONTEND_ORIGINS || process.env.FRONTEND_ORIGIN || 'http://localhost:5173,http://localhost:80,http://localhost')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  ...[process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
    .filter(Boolean)
    .map((host) => (host.startsWith('http') ? host : `https://${host}`))
];

const corsOriginValidator = (origin, callback) => {
  if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
  return callback(new Error('CORS policy: Origin not allowed'));
};

const io = new Server(server, {
  cors: { origin: corsOriginValidator, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], credentials: true }
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: corsOriginValidator, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(sanitizeInput);

const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
const demoLoginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
app.use('/api/', apiLimiter);
app.use('/api/auth/', authLimiter);

const PORT = process.env.PORT || 5000;

// Optional MongoDB connection (explicitly reports json-dev-fallback when disconnected)
let dbMode = 'json-dev-fallback';
let demoSeedStatus = { initialized: false, error: null, results: [] };

async function initializeDemoEnvironment() {
  if (process.env.DEMO_LOGIN_ENABLED !== 'true') {
    demoSeedStatus = { initialized: true, error: null, results: [] };
    return;
  }
  try {
    const outcome = await seedDemoAccounts();
    demoSeedStatus = { initialized: true, error: null, results: outcome.results || [] };
  } catch (err) {
    demoSeedStatus = { initialized: false, error: err.message || 'Demo seed failed', results: [] };
    console.error('[Seed] Demo account initialization failed:', err.message);
  }
}

if (process.env.MONGODB_URI) {
  mongoose
    .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 4000 })
    .then(async () => {
      dbMode = 'mongodb';
      console.log('[DB] Connected to MongoDB');
      await initializeDemoEnvironment();
    })
    .catch((err) => {
      dbMode = 'json-dev-fallback';
      console.warn('[DB] MongoDB unavailable, using explicit json-dev-fallback:', err.message);
    });
} else if (process.env.NODE_ENV !== 'production' && process.env.DEMO_LOGIN_ENABLED === 'true') {
  initializeDemoEnvironment();
}

// All private API routes enforce JWT authentication via requireAuth + requireRole(...)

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
  if (device.status === 'OFFLINE') {
    return { ...last, status: 'DEVICE_OFFLINE', dataQuality: 'OFFLINE', lastSeenAt: device.lastSeenAt };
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
const processMqttMessage = createMqttMessageProcessor({
  getDb,
  saveDb,
  latestTelemetry,
  appendTelemetryHistory,
  classifyISO10816,
  io
});
app.locals.processMqttMessage = processMqttMessage;
app.locals.getLiveDeviceState = getLiveDeviceState;

let mqttClient = null;
let mqttConnected = false;

function connectMqtt(brokerUrl) {
  try {
    if (mqttClient) mqttClient.end(true);
    mqttClient = mqtt.connect(brokerUrl, {
      username: process.env.MQTT_USERNAME || undefined,
      password: process.env.MQTT_PASSWORD || undefined,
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
    });
    mqttClient.on('error', () => { mqttConnected = false; });
    mqttClient.on('close', () => { mqttConnected = false; });

    mqttClient.on('message', (topic, payload) => {
      const result = processMqttMessage(topic, payload);
      if (!result.ok) {
        console.warn(`[MQTT] Rejected message on ${topic}: ${result.reason}`);
      }
    });
  } catch {
    mqttConnected = false;
  }
}

if (!process.env.VERCEL) {
  connectMqtt(getDb().settings.mqttBrokerUrl);
}

// ─── Cloudflare Zero Trust Access Auth Routes ─────────────────────────────────
const cfAccess = createCloudflareAccessVerifier();
app.locals.cfAccess = cfAccess;

app.get('/api/auth/config', (req, res) => {
  const demoLoginEnabled = process.env.DEMO_LOGIN_ENABLED === 'true';
  const demoAccounts = demoLoginEnabled
    ? getDemoDefinitionsFromEnv()
        .filter((d) => d.passwordHash && d.passwordHash.startsWith('$2'))
        .map((d) => ({ email: d.email, name: d.name, role: d.role }))
    : [];
  res.json({
    provider: 'cloudflare-access',
    cloudflareAccessUrl: process.env.VITE_CLOUDFLARE_ACCESS_URL || process.env.CF_ACCESS_APP_URL || '',
    configured: Boolean(cfAccess.teamDomain && cfAccess.audience),
    autoProvisionViewer: process.env.ALLOW_AUTO_PROVISION_VIEWER === 'true',
    demoLoginEnabled,
    demoAccounts
  });
});

app.post('/api/auth/demo-login', demoLoginLimiter, async (req, res) => {
  try {
    if (process.env.DEMO_LOGIN_ENABLED !== 'true') {
      return res.status(403).json({ error: 'Demo login is currently disabled.' });
    }
    if (process.env.NODE_ENV === 'production' && demoSeedStatus.error) {
      return res.status(503).json({ error: 'Demo environment initialization failed.' });
    }
    const { email, password } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const remoteip = req.headers['cf-connecting-ip'] || req.ip;
    const userAgent = req.headers['user-agent'] || null;

    const user = await findUserByEmail(normalizedEmail);
    if (!user || user.isDemo !== true || user.provider !== 'demo' || !user.passwordHash) {
      await recordLoginEvent({ email: normalizedEmail, eventType: 'LOGIN_DENIED', ipAddress: remoteip, userAgent, provider: 'demo' });
      return res.status(401).json({ error: 'Invalid demo credentials.' });
    }
    if (user.role === 'Super Admin') {
      await recordLoginEvent({ userId: user.id, email: normalizedEmail, eventType: 'LOGIN_DENIED', ipAddress: remoteip, userAgent, provider: 'demo' });
      return res.status(403).json({ error: 'Super Admin access is not permitted for demo accounts.' });
    }
    if (user.isActive === false) {
      await recordLoginEvent({ userId: user.id, email: normalizedEmail, eventType: 'LOGIN_DENIED', ipAddress: remoteip, userAgent, provider: 'demo' });
      return res.status(403).json({ error: 'Demo account is disabled.' });
    }
    if (user.demoExpiresAt && new Date(user.demoExpiresAt).getTime() <= Date.now()) {
      await recordLoginEvent({ userId: user.id, email: normalizedEmail, eventType: 'LOGIN_DENIED', ipAddress: remoteip, userAgent, provider: 'demo' });
      return res.status(401).json({ error: 'Demo account has expired.' });
    }

    const validPassword = bcrypt.compareSync(password, user.passwordHash);
    if (!validPassword) {
      await recordLoginEvent({ userId: user.id, email: normalizedEmail, eventType: 'LOGIN_DENIED', ipAddress: remoteip, userAgent, provider: 'demo' });
      return res.status(401).json({ error: 'Invalid demo credentials.' });
    }

    const updatedUser = (await updateUserLoginMeta(user.id)) || user;
    const session = await createSession({ user: updatedUser });
    const signedCookie = signSessionId(session.sid);
    res.cookie(SESSION_COOKIE_NAME, signedCookie, getCookieOptions());

    await recordLoginEvent({
      userId: updatedUser.id,
      email: updatedUser.email,
      eventType: 'LOGIN_SUCCESS',
      ipAddress: remoteip,
      userAgent,
      provider: 'demo'
    });
    recordAudit(getDb(), saveDb, updatedUser, 'DEMO_LOGIN_SUCCESS', updatedUser.email, `Role: ${updatedUser.role}`);

    res.json({
      user: sanitizeUser(updatedUser),
      csrfToken: session.csrfToken
    });
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Demo login failed.' });
  }
});

app.post('/api/auth/session', cfAccess.middleware, async (req, res) => {
  try {
    const identity = req.cfIdentity;
    const remoteip = req.headers['cf-connecting-ip'] || req.ip;
    const userAgent = req.headers['user-agent'] || null;
    const autoProvision = process.env.ALLOW_AUTO_PROVISION_VIEWER === 'true';

    let user = await findUserByEmail(identity.email);
    let eventType = 'LOGIN_SUCCESS';

    if (!user) {
      if (!autoProvision) {
        await recordLoginEvent({
          email: identity.email,
          eventType: 'LOGIN_DENIED',
          ipAddress: remoteip,
          userAgent
        });
        return res.status(403).json({ error: 'User is not authorized to access NexusTwin AI.' });
      }
      user = await createViewerUser({
        email: identity.email,
        cloudflareSubject: identity.cloudflareSubject
      });
      eventType = 'PROVISIONED';
    } else if (user.isActive === false) {
      await recordLoginEvent({
        userId: user.id,
        email: identity.email,
        eventType: 'LOGIN_DENIED',
        ipAddress: remoteip,
        userAgent
      });
      return res.status(403).json({ error: 'Application user account disabled.' });
    } else {
      user = (await updateUserLoginMeta(user.id, { cloudflareSubject: identity.cloudflareSubject })) || user;
    }

    // Always issue a fresh session ID & CSRF token to prevent session fixation
    const session = await createSession({ user });
    const signedCookie = signSessionId(session.sid);
    res.cookie(SESSION_COOKIE_NAME, signedCookie, getCookieOptions());

    await recordLoginEvent({
      userId: user.id,
      email: user.email,
      eventType,
      ipAddress: remoteip,
      userAgent
    });
    recordAudit(getDb(), saveDb, user, `CF_ACCESS_${eventType}`, user.email);

    res.json({
      user: sanitizeUser(user),
      csrfToken: session.csrfToken
    });
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Failed to establish session.' });
  }
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  await revokeSessionById(req.session?.sid);
  res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions(0));
  await recordLoginEvent({
    userId: req.user.id,
    email: req.user.email,
    eventType: 'LOGOUT',
    ipAddress: req.headers['cf-connecting-ip'] || req.ip,
    userAgent: req.headers['user-agent'] || null,
    provider: req.user.provider || 'cloudflare-access'
  });
  recordAudit(getDb(), saveDb, req.user, 'USER_LOGOUT', req.user.email);
  res.json({ success: true });
});

app.get('/api/auth/login-history', requireAuth, async (req, res) => {
  const isAdmin = !isDemoUser(req.user) && (req.user.role === 'Admin' || req.user.role === 'Super Admin');
  const rows = await getLoginHistory({ userId: req.user.id, isAdmin, limit: 30 });
  res.json(rows);
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user, csrfToken: req.csrfToken });
});

// ─── Admin User & Role Management (Strictly Non-Demo) ────────────────────────
app.get('/api/users', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin'), async (req, res) => {
  const users = await listUsers();
  res.json(users.map(sanitizeUser));
});

app.patch('/api/users/:id/role', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin'), async (req, res) => {
  const { role } = req.body || {};
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });
  if (role === 'Super Admin' && req.user.role !== 'Super Admin') {
    return res.status(403).json({ error: 'Only Super Admin can assign Super Admin role' });
  }
  const target = await updateUserRole(req.params.id, role);
  if (!target) return res.status(404).json({ error: 'User not found' });
  recordAudit(getDb(), saveDb, req.user, 'USER_ROLE_CHANGE', target.email, `New role: ${role}`);
  res.json(sanitizeUser(target));
});

app.patch('/api/users/:id/status', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin'), async (req, res) => {
  const { isActive } = req.body || {};
  if (typeof isActive !== 'boolean') return res.status(400).json({ error: 'isActive boolean is required' });
  const target = await updateUserStatus(req.params.id, isActive);
  if (!target) return res.status(404).json({ error: 'User not found' });
  recordAudit(getDb(), saveDb, req.user, 'USER_STATUS_CHANGE', target.email, `isActive: ${isActive}`);
  res.json(sanitizeUser(target));
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    service: 'NexusTwin AI Backend',
    dbMode,
    mqttConnected,
    authRequired: true,
    demoLoginEnabled: process.env.DEMO_LOGIN_ENABLED === 'true',
    demoSeedInitialized: demoSeedStatus.initialized,
    demoSeedHasError: Boolean(demoSeedStatus.error),
    aiServiceUrl: process.env.AI_SERVICE_URL || 'http://localhost:8000',
    machinesCount: getDb().machines.length,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/api/audit-logs', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  if (isDemoUser(req.user)) return res.json(demoState.auditLogs);
  res.json(getDb().auditLogs || []);
});

// ─── Device Registry Routes ───────────────────────────────────────────────────
app.get('/api/devices', requireAuth, (req, res) => {
  if (isDemoUser(req.user)) return res.json(demoState.devices);
  res.json(getDb().devices || []);
});

app.post('/api/devices', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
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

// ─── Wokwi ESP32 Simulation Integration Routes ────────────────────────────────
const WOKWI_DIR = path.join(__dirname, '..', 'firmware', 'wokwi');
const lastWokwiAlertAt = {};

app.get('/api/wokwi/files', requireAuth, (req, res) => {
  const fileNames = ['diagram.json', 'sketch.ino', 'libraries.txt', 'README.md', 'wokwi.toml'];
  const files = {};
  for (const name of fileNames) {
    const filePath = path.join(WOKWI_DIR, name);
    if (fs.existsSync(filePath)) {
      files[name] = fs.readFileSync(filePath, 'utf8');
    }
  }
  res.json({
    deviceId: 'NTX-MOTOR-01',
    defaultMachineId: 'MTR-004',
    files
  });
});

app.post('/api/wokwi/telemetry', requireAuth, (req, res) => {
  const body = req.body || {};

  // Support either a single JSON payload or newline-delimited Wokwi Serial Monitor output
  let records = [];
  if (typeof body.lines === 'string') {
    records = body.lines
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('{') && line.endsWith('}'))
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } else if (Array.isArray(body.records)) {
    records = body.records;
  } else {
    records = [body];
  }

  if (!records.length) {
    return res.status(400).json({ error: 'No valid Wokwi JSON telemetry records found' });
  }

  if (isDemoUser(req.user)) {
    const demoPackets = [];
    for (const rec of records) {
      const pkt = ingestDemoWokwiPacket({ rec, machineId: body.machineId || rec.machineId });
      if (pkt) {
        io.to('demo').emit('telemetry', pkt);
        demoPackets.push(pkt);
      }
    }
    if (!demoPackets.length) {
      return res.status(400).json({ error: 'All Wokwi telemetry records failed validation' });
    }
    recordDemoAudit(req.user, 'DEMO_WOKWI_INGEST', demoPackets[demoPackets.length - 1].machineId);
    return res.json({ ok: true, isDemo: true, ingested: demoPackets.length, latest: demoPackets[demoPackets.length - 1] });
  }

  const db = getDb();
  const autoSwitchLive = body.autoSwitchLive !== false;

  const emittedPackets = [];
  for (const rec of records) {
    const deviceId = String(rec.deviceId || body.deviceId || 'NTX-MOTOR-01').trim();
    const temp = Number(rec.temperatureC ?? rec.temperature);
    const vib = Number(rec.vibrationMps2 ?? rec.vibration ?? rec.vibrationRms);
    const current = Number(rec.currentA ?? rec.current);
    const rpm = Number(rec.rpm ?? 0);
    const voltage = Number(rec.voltageV ?? rec.voltage ?? 0);
    const power = Number(rec.powerW ?? rec.power ?? (current * voltage));
    const faultInjected = Boolean(rec.faultInjected);
    const wokwiState = String(rec.state || 'NORMAL').toUpperCase();

    if (
      !Number.isFinite(temp) || temp < -55 || temp > 200 ||
      !Number.isFinite(vib) || vib < 0 || vib > 100 ||
      !Number.isFinite(current) || current < 0 || current > 500 ||
      !Number.isFinite(rpm) || rpm < 0 || rpm > 30000
    ) {
      continue;
    }

    if (!db.devices) db.devices = [];
    let dev = db.devices.find((d) => d.deviceId === deviceId);
    if (!dev) {
      dev = {
        deviceId,
        machineId: body.machineId || 'MTR-004',
        status: 'ONLINE',
        lastSeenAt: new Date().toISOString(),
        connectionQuality: 100
      };
      db.devices.push(dev);
    }
    dev.status = 'ONLINE';
    dev.lastSeenAt = new Date().toISOString();
    dev.connectionQuality = 100;
    dev.firmwareVersion = 'wokwi-esp32-v1';

    const targetMachineId = body.machineId || rec.machineId || dev.machineId;
    const machine = db.machines.find((m) => m.id === targetMachineId || m.deviceId === deviceId);
    if (!machine) {
      continue;
    }

    if (autoSwitchLive && machine.mode !== 'LIVE') {
      machine.mode = 'LIVE';
      io.emit('machine_updated', machine);
    }

    const iso = classifyISO10816(vib);
    let severity = iso.severity;
    let color = iso.color;
    let faultType = 'Nominal Operation (Wokwi HIL)';

    if (faultInjected || wokwiState === 'CRITICAL' || temp >= 80 || current >= 9.5 || vib >= 5.0) {
      severity = 'CRITICAL';
      color = 'red';
      faultType = faultInjected
        ? 'Wokwi Fault Button Triggered (Relay Tripped)'
        : temp >= 80
          ? 'Wokwi Thermal Overheat (>= 80°C)'
          : current >= 9.5
            ? 'Wokwi Overcurrent Trip (>= 9.5 A)'
            : 'Wokwi High Vibration (>= 5.0 m/s²)';
    } else if (wokwiState === 'WARNING' || temp >= 65 || current >= 8.0 || vib >= 2.5) {
      if (severity === 'HEALTHY' || severity === 'ADVISORY') {
        severity = 'WARNING';
        color = 'amber';
      }
      faultType = temp >= 65
        ? 'Wokwi Elevated Temperature (>= 65°C)'
        : current >= 8.0
          ? 'Wokwi Elevated Current (>= 8.0 A)'
          : 'Wokwi Elevated Vibration (>= 2.5 m/s²)';
    }

    const healthScore = severity === 'CRITICAL' ? 28 : severity === 'WARNING' ? 62 : severity === 'ADVISORY' ? 80 : 97;
    const anomalyScore = severity === 'CRITICAL' ? 0.92 : severity === 'WARNING' ? 0.64 : severity === 'ADVISORY' ? 0.35 : 0.08;

    const packet = {
      machineId: machine.id,
      deviceId,
      source: 'WOKWI_SIM',
      timestamp: rec.timestamp || new Date().toISOString(),
      mode: machine.mode,
      dataQuality: 'OK',
      rpm: Number(rpm.toFixed(1)),
      vibrationRms: Number(vib.toFixed(3)),
      kurtosis: faultInjected || severity === 'CRITICAL' ? 5.2 : 3.0,
      crestFactor: faultInjected || severity === 'CRITICAL' ? 3.8 : 2.1,
      temperature: Number(temp.toFixed(2)),
      current: Number(current.toFixed(2)),
      voltage: Number.isFinite(voltage) ? Number(voltage.toFixed(2)) : 0,
      power: Number.isFinite(power) ? Number(power.toFixed(2)) : 0,
      faultInjected,
      relayClosed: severity !== 'CRITICAL',
      buzzerActive: severity === 'CRITICAL',
      wokwiState,
      isoZone: iso.zone,
      isoLabel: iso.label,
      status: severity,
      color,
      anomalyScore,
      faultType
    };

    machine.status = severity;
    machine.healthScore = healthScore;
    machine.safeguardTripped = severity === 'CRITICAL';
    latestTelemetry[machine.id] = packet;
    appendTelemetryHistory(machine.id, packet);
    io.emit('telemetry', packet);
    emittedPackets.push(packet);

    if (severity === 'CRITICAL') {
      const nowMs = Date.now();
      if (!lastWokwiAlertAt[machine.id] || nowMs - lastWokwiAlertAt[machine.id] > 10000) {
        lastWokwiAlertAt[machine.id] = nowMs;
        const alert = {
          id: `ALT-${nowMs.toString().slice(-5)}`,
          machineId: machine.id,
          machineName: machine.name,
          severity: 'CRITICAL',
          zone: iso.zone || 'Zone D',
          sourceType: 'WOKWI_HIL',
          message: `${faultType} [Temp: ${temp.toFixed(1)}°C, Vib: ${vib.toFixed(2)} m/s², Curr: ${current.toFixed(2)} A]`,
          timestamp: new Date().toISOString(),
          acknowledged: false
        };
        db.alerts.unshift(alert);
        db.alerts = db.alerts.slice(0, 100);
        io.emit('new_alert', alert);
      }
    }
  }

  if (!emittedPackets.length) {
    return res.status(400).json({ error: 'All Wokwi telemetry records failed validation' });
  }

  saveDb();
  res.json({
    ok: true,
    ingested: emittedPackets.length,
    latest: emittedPackets[emittedPackets.length - 1]
  });
});

// ─── Machine Fleet CRUD ───────────────────────────────────────────────────────
app.get('/api/machines', requireAuth, (req, res) => {
  if (isDemoUser(req.user)) {
    const packets = tickDemoTelemetry();
    const packetMap = Object.fromEntries(packets.map((p) => [p.machineId, p]));
    return res.json(
      demoState.machines.map((m) => ({
        ...m,
        status: packetMap[m.id]?.status || m.status,
        latest: packetMap[m.id] || demoState.latestTelemetry[m.id]
      }))
    );
  }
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

app.post('/api/machines', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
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

app.patch('/api/machines/:id', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });
  Object.assign(machine, req.body);
  recordAudit(db, saveDb, req.user, 'MACHINE_UPDATE', machine.id);
  io.emit('machine_updated', machine);
  res.json(machine);
});

app.delete('/api/machines/:id', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin'), (req, res) => {
  const db = getDb();
  const idx = db.machines.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Machine not found' });
  const removed = db.machines.splice(idx, 1)[0];
  recordAudit(db, saveDb, req.user, 'MACHINE_DELETE', removed.id);
  res.json({ deleted: removed.id });
});

// ─── Mode Switch, Fault Injection & Fail-Safe Latched Safeguard ───────────────
app.post('/api/machines/:id/mode', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin', 'Reliability Engineer', 'Operator'), (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });
  machine.mode = req.body.mode === 'LIVE' ? 'LIVE' : 'SIMULATION';
  recordAudit(db, saveDb, req.user, 'MODE_SWITCH', machine.id, machine.mode);
  io.to('prod').emit('machine_updated', machine);
  res.json(machine);
});

app.post('/api/machines/:id/fault', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer', 'Operator'), (req, res) => {
  if (isDemoUser(req.user)) {
    const machine = demoState.machines.find((m) => m.id === req.params.id);
    if (!machine) return res.status(404).json({ error: 'Demo machine not found' });
    machine.faultInjection = req.body.fault || 'normal';
    if (machine.faultInjection !== 'normal') {
      machine.safeguardTripped = false;
      const alert = {
        id: `DEMO-ALT-${Date.now().toString().slice(-5)}`,
        machineId: machine.id,
        machineName: machine.name,
        severity: machine.faultInjection === 'thermal_runaway' || machine.faultInjection === 'misalignment' ? 'CRITICAL' : 'WARNING',
        zone: machine.faultInjection === 'misalignment' ? 'Zone D' : 'Zone C',
        sourceType: 'DEMO_SIMULATED',
        message: `Demo simulated fault injected: ${machine.faultInjection.replace('_', ' ').toUpperCase()}`,
        timestamp: new Date().toISOString(),
        acknowledged: false
      };
      demoState.alerts.unshift(alert);
      demoState.alerts = demoState.alerts.slice(0, 50);
      io.to('demo').emit('new_alert', alert);
    }
    recordDemoAudit(req.user, 'DEMO_FAULT_INJECT', machine.id, machine.faultInjection);
    io.to('demo').emit('machine_updated', machine);
    return res.json(machine);
  }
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
    io.to('prod').emit('new_alert', alert);
  }
  saveDb();
  io.to('prod').emit('machine_updated', machine);
  res.json(machine);
});

app.post('/api/machines/:id/safeguard', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer', 'Operator'), (req, res) => {
  if (isDemoUser(req.user)) {
    const machine = demoState.machines.find((m) => m.id === req.params.id);
    if (!machine) return res.status(404).json({ error: 'Demo machine not found' });
    machine.safeguardTripped = true;
    machine.faultLatched = true;
    machine.status = 'SAFE_STANDBY';
    const alert = {
      id: `DEMO-ALT-${Date.now().toString().slice(-5)}`,
      machineId: machine.id,
      machineName: machine.name,
      severity: 'CRITICAL',
      zone: 'Zone D',
      sourceType: 'DEMO_SIMULATED',
      message: 'Demo Software Safeguard Relay Command Issued (Sandbox Only).',
      timestamp: new Date().toISOString(),
      acknowledged: false
    };
    demoState.alerts.unshift(alert);
    recordDemoAudit(req.user, 'DEMO_SAFEGUARD_TRIP', machine.id);
    io.to('demo').emit('new_alert', alert);
    io.to('demo').emit('machine_updated', machine);
    return res.json({ success: true, machine });
  }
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
  io.to('prod').emit('new_alert', alert);
  io.to('prod').emit('machine_updated', machine);
  res.json({ success: true, machine });
});

app.post('/api/machines/:id/reset', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer', 'Maintenance Engineer'), (req, res) => {
  if (isDemoUser(req.user)) {
    const machine = demoState.machines.find((m) => m.id === req.params.id);
    if (!machine) return res.status(404).json({ error: 'Demo machine not found' });
    machine.safeguardTripped = false;
    machine.faultLatched = false;
    machine.faultInjection = 'normal';
    machine.status = 'HEALTHY';
    machine.healthScore = 98;
    recordDemoAudit(req.user, 'DEMO_SAFEGUARD_RESET', machine.id);
    io.to('demo').emit('machine_updated', machine);
    return res.json({ success: true, machine });
  }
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
  io.to('prod').emit('machine_updated', machine);
  res.json({ success: true, machine });
});

// ─── Historical Telemetry Query API ───────────────────────────────────────────
app.get('/api/telemetry/history', requireAuth, async (req, res) => {
  const { machineId = 'MTR-001', range = '1h', from, to } = req.query;
  const now = Date.now();
  const rangeMs = { '1h': 3600000, '24h': 86400000, '7d': 7 * 86400000, '30d': 30 * 86400000 }[range] || 3600000;
  const startMs = from ? new Date(from).getTime() : now - rangeMs;
  const endMs = to ? new Date(to).getTime() : now;

  if (isDemoUser(req.user)) {
    const targetId = demoState.telemetryHistory[machineId] ? machineId : (demoState.machines[0]?.id || machineId);
    const list = (demoState.telemetryHistory[targetId] || []).filter((pt) => {
      const t = new Date(pt.timestamp).getTime();
      return t >= startMs && t <= endMs;
    });
    return res.json({ machineId: targetId, source: 'demo-sandbox', count: list.length, data: list.slice(-200) });
  }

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
app.post('/api/ai/what-if', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer', 'Operator'), async (req, res) => {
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

app.post('/api/ai/copilot', requireAuth, async (req, res) => {
  const { machineId, question } = req.body || {};
  const demoMode = isDemoUser(req.user);
  const db = demoMode ? demoState : getDb();
  const machine = db.machines.find((m) => m.id === machineId) || db.machines[0];
  const t = (!demoMode && machine.mode === 'LIVE')
    ? getLiveDeviceState(machine)
    : ((demoMode ? demoState.latestTelemetry[machine?.id] : latestTelemetry[machine?.id]) || generateTelemetryTick(machine, db.settings.calibration));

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
app.get('/api/alerts', requireAuth, (req, res) => {
  if (isDemoUser(req.user)) return res.json(demoState.alerts);
  res.json(getDb().alerts);
});

app.post('/api/alerts/:id/ack', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer', 'Operator'), (req, res) => {
  if (isDemoUser(req.user)) {
    const alert = demoState.alerts.find((a) => a.id === req.params.id);
    if (!alert) return res.status(404).json({ error: 'Demo alert not found' });
    alert.acknowledged = true;
    alert.acknowledgedBy = req.user.email;
    recordDemoAudit(req.user, 'DEMO_ALERT_ACK', alert.id);
    return res.json(alert);
  }
  const db = getDb();
  const alert = db.alerts.find((a) => a.id === req.params.id);
  if (!alert) return res.status(404).json({ error: 'Alert not found' });
  alert.acknowledged = true;
  alert.acknowledgedBy = req.user?.email || 'operator';
  recordAudit(db, saveDb, req.user, 'ALERT_ACK', alert.id);
  res.json(alert);
});

app.get('/api/maintenance', requireAuth, (req, res) => {
  if (isDemoUser(req.user)) return res.json(demoState.maintenance);
  res.json(getDb().maintenance);
});

app.post('/api/maintenance', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer', 'Maintenance Engineer'), (req, res) => {
  if (isDemoUser(req.user)) {
    const item = {
      id: `DEMO-MNT-${Date.now().toString().slice(-4)}`,
      machineId: req.body.machineId || 'DEMO-MTR-01',
      machineName: req.body.machineName || 'Demo Conveyor Motor A1',
      task: req.body.task || 'Demo Inspection',
      priority: req.body.priority || 'MEDIUM',
      status: 'SCHEDULED',
      dueDate: req.body.dueDate || new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0],
      rulHours: Number(req.body.rulHours) || 850
    };
    demoState.maintenance.unshift(item);
    recordDemoAudit(req.user, 'DEMO_WORK_ORDER_CREATE', item.id, item.task);
    return res.status(201).json(item);
  }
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

app.patch('/api/maintenance/:id', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer', 'Maintenance Engineer'), (req, res) => {
  if (isDemoUser(req.user)) {
    const item = demoState.maintenance.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Demo work order not found' });
    Object.assign(item, req.body);
    recordDemoAudit(req.user, 'DEMO_WORK_ORDER_UPDATE', item.id, item.status);
    return res.json(item);
  }
  const db = getDb();
  const item = db.maintenance.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Work order not found' });
  Object.assign(item, req.body);
  recordAudit(db, saveDb, req.user, 'WORK_ORDER_UPDATE', item.id, item.status);
  res.json(item);
});

app.get('/api/reports/summary', requireAuth, (req, res) => {
  const db = isDemoUser(req.user) ? demoState : getDb();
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

app.get('/api/reports/export', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  const demoMode = isDemoUser(req.user);
  const db = demoMode ? demoState : getDb();
  const telMap = demoMode ? demoState.latestTelemetry : latestTelemetry;
  const rows = ['MachineID,Name,Location,Mode,Status,HealthScore,RUL_Hours,RPM,Vibration_mm_s,Kurtosis,Temp_C,Current_A'];
  db.machines.forEach((m) => {
    const t = telMap[m.id] || {};
    rows.push(`${m.id},"${m.name}","${m.location}",${m.mode},${m.status},${m.healthScore},${m.rulHours},${t.rpm ?? 0},${t.vibrationRms ?? 0},${t.kurtosis ?? 3.0},${t.temperature ?? 0},${t.current ?? 0}`);
  });
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="nexustwin_audit_report.csv"');
  res.send(rows.join('\n'));
});

app.get('/api/settings', requireAuth, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
  if (isDemoUser(req.user)) {
    return res.json({ ...demoState.settings, mqttConnected: false, dbMode: 'demo-sandbox' });
  }
  res.json({ ...getDb().settings, mqttConnected, dbMode });
});

app.put('/api/settings', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin'), (req, res) => {
  const db = getDb();
  db.settings = { ...db.settings, ...req.body };
  recordAudit(db, saveDb, req.user, 'SETTINGS_UPDATE', 'system');
  if (req.body.mqttBrokerUrl && !process.env.VERCEL) connectMqtt(req.body.mqttBrokerUrl);
  res.json({ ...db.settings, mqttConnected, dbMode });
});

// ─── Design Studio & Digital Twin Registration Routes ─────────────────────────
app.get('/api/designs', requireAuth, (req, res) => {
  if (isDemoUser(req.user)) return res.json(demoState.designs);
  res.json(getDb().designs || []);
});

app.post('/api/designs', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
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

app.put('/api/designs/:id', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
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

app.post('/api/designs/:id/duplicate', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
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

app.delete('/api/designs/:id', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin'), (req, res) => {
  const db = getDb();
  const idx = (db.designs || []).findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Design not found' });
  const removed = db.designs.splice(idx, 1)[0];
  recordAudit(db, saveDb, req.user, 'DESIGN_DELETE', removed.id);
  res.json({ deleted: removed.id });
});

app.post('/api/designs/:id/register-twin', requireAuth, requireNonDemo, requireRole('Admin', 'Super Admin', 'Reliability Engineer'), (req, res) => {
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
  setInterval(async () => {
    const db = getDb();
    db.machines.forEach((machine) => {
      if (machine.mode === 'SIMULATION') {
        const packet = generateTelemetryTick(machine, db.settings.calibration);
        latestTelemetry[machine.id] = packet;
        appendTelemetryHistory(machine.id, packet);
        machine.status = packet.status;
        machine.healthScore = packet.status === 'HEALTHY' ? 96 : packet.status === 'ADVISORY' ? 78 : packet.status === 'WARNING' ? 58 : packet.status === 'SAFE_STANDBY' ? 85 : 32;
        io.to('prod').emit('telemetry', packet);
      } else {
        const liveState = getLiveDeviceState(machine);
        if (liveState.status === 'WAITING_FOR_DEVICE' || liveState.status === 'DEVICE_OFFLINE' || liveState.status === 'STALE_DATA') {
          io.to('prod').emit('telemetry', liveState);
        }
      }
    });

    const demoPackets = tickDemoTelemetry();
    demoPackets.forEach((pkt) => io.to('demo').emit('telemetry', pkt));

    // Re-validate active socket sessions so expired demo accounts or revoked sessions disconnect immediately
    for (const [, sock] of io.sockets.sockets) {
      if (!sock.cookieHeader) continue;
      const valid = await verifySocketSession(sock.cookieHeader).catch(() => null);
      if (!valid) {
        sock.emit('session_expired', { error: 'Session expired or revoked.' });
        sock.disconnect(true);
      }
    }
  }, 1000);
}

io.use(async (socket, next) => {
  try {
    const cookieHeader = socket.handshake?.headers?.cookie;
    const resolved = await verifySocketSession(cookieHeader);
    if (!resolved) {
      return next(new Error('Application session expired or required'));
    }
    socket.user = resolved.user;
    socket.sessionId = resolved.session.sid;
    socket.cookieHeader = cookieHeader;
    next();
  } catch {
    next(new Error('Invalid or expired socket session'));
  }
});

io.on('connection', (socket) => {
  const isDemo = isDemoUser(socket.user);
  socket.join(isDemo ? 'demo' : 'prod');
  const initialMap = isDemo ? demoState.latestTelemetry : latestTelemetry;
  Object.values(initialMap).forEach((pkt) => socket.emit('telemetry', pkt));
});

// ─── Structured Error Logging Middleware ─────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error(`[ERROR] ${new Date().toISOString()} ${req.method} ${req.originalUrl}:`, err.message);
  res.status(err.status || 500).json({ error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message });
});

if (!process.env.VERCEL) {
  server.listen(PORT, () => {
    console.log(`[NexusTwin Backend] Running on http://localhost:${PORT} (Socket.IO + REST + MQTT | DB: ${dbMode} | StrictAuth: true)`);
  });
}

module.exports = app;
