require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const mqtt = require('mqtt');
const { Server } = require('socket.io');
const { getDb, saveDb } = require('./store');
const { generateTelemetryTick, runWhatIfSimulation, classifyISO10816 } = require('./simulation');

const mongoose = require('mongoose');
const app = express();
const server = http.createServer(app);
const ALLOWED_ORIGIN = process.env.FRONTEND_ORIGIN || '*';
const io = new Server(server, {
  cors: { origin: ALLOWED_ORIGIN, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }
});

app.use(cors({ origin: ALLOWED_ORIGIN }));
app.use(express.json());

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'nexustwin_cih4_secret_key_2026';

// Optional MongoDB connection (falls back to persistent JSON store if MONGODB_URI is unset)
let dbMode = 'json-store';
if (process.env.MONGODB_URI) {
  mongoose
    .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 4000 })
    .then(() => {
      dbMode = 'mongodb';
      console.log('[DB] Connected to MongoDB');
    })
    .catch((err) => {
      console.warn('[DB] MongoDB unavailable, using JSON store fallback:', err.message);
    });
}

// Latest live telemetry cache per machine
const latestTelemetry = {};

// ─── MQTT Bridge (Graceful fallback if broker offline) ─────────────────────────
let mqttClient = null;
let mqttConnected = false;

function connectMqtt(brokerUrl) {
  try {
    if (mqttClient) mqttClient.end(true);
    mqttClient = mqtt.connect(brokerUrl, { reconnectPeriod: 10000, connectTimeout: 3000 });
    mqttClient.on('connect', () => {
      mqttConnected = true;
      console.log(`[MQTT] Connected to ${brokerUrl}`);
      mqttClient.subscribe('nexustwin/+/telemetry', { qos: 1 });
    });
    mqttClient.on('error', () => {
      mqttConnected = false;
    });
    mqttClient.on('close', () => {
      mqttConnected = false;
    });
    mqttClient.on('message', (topic, payload) => {
      try {
        const data = JSON.parse(payload.toString());
        const db = getDb();
        const machine = db.machines.find(
          (m) => m.deviceId === data.deviceId || m.id === data.machineId
        );
        if (machine && machine.mode === 'LIVE') {
          const iso = classifyISO10816(data.vibrationRms || 0);
          const packet = {
            ...data,
            machineId: machine.id,
            mode: 'LIVE',
            isoZone: iso.zone,
            isoLabel: iso.label,
            status: iso.severity,
            color: iso.color,
            timestamp: new Date().toISOString()
          };
          latestTelemetry[machine.id] = packet;
          io.emit('telemetry', packet);
        }
      } catch (err) {
        console.error('[MQTT] Parse error:', err.message);
      }
    });
  } catch {
    mqttConnected = false;
  }
}

if (!process.env.VERCEL) {
  connectMqtt(getDb().settings.mqttBrokerUrl);
}

// ─── Auth Routes ──────────────────────────────────────────────────────────────
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const db = getDb();
  const user = db.users.find((u) => u.email === email);
  if (!user || !bcrypt.compareSync(password || '', user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: '24h' });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

app.get('/api/auth/me', (req, res) => {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    res.json({ user: decoded });
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    service: 'NexusTwin AI Backend',
    dbMode,
    mqttConnected,
    aiServiceUrl: process.env.AI_SERVICE_URL || 'http://localhost:8000',
    machinesCount: getDb().machines.length,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

// ─── Machine Fleet CRUD ───────────────────────────────────────────────────────
app.get('/api/machines', (req, res) => {
  const db = getDb();
  const enriched = db.machines.map((m) => {
    const tick =
      m.mode === 'SIMULATION'
        ? generateTelemetryTick(m, db.settings.calibration)
        : latestTelemetry[m.id] || generateTelemetryTick(m, db.settings.calibration);
    latestTelemetry[m.id] = tick;
    return {
      ...m,
      status: tick.status,
      latest: tick
    };
  });
  res.json(enriched);
});

app.post('/api/machines', (req, res) => {
  const db = getDb();
  const { name, type, location, ratedRpm, ratedCurrent, deviceId } = req.body;
  if (!name) return res.status(400).json({ error: 'Machine name is required' });

  const newMachine = {
    id: `MTR-${String(db.machines.length + 1).padStart(3, '0')}`,
    name,
    type: type || '3-Phase Induction Motor',
    location: location || 'Shop Floor Bay 1',
    ratedRpm: Number(ratedRpm) || 1450,
    ratedCurrent: Number(ratedCurrent) || 1.2,
    deviceId: deviceId || `ESP32-NODE-0${db.machines.length + 1}`,
    mode: 'SIMULATION',
    faultInjection: 'normal',
    safeguardTripped: false,
    status: 'HEALTHY',
    healthScore: 99,
    rulHours: 1600
  };
  db.machines.push(newMachine);
  saveDb();
  res.status(201).json(newMachine);
});

app.patch('/api/machines/:id', (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });

  Object.assign(machine, req.body);
  saveDb();
  io.emit('machine_updated', machine);
  res.json(machine);
});

app.delete('/api/machines/:id', (req, res) => {
  const db = getDb();
  const idx = db.machines.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Machine not found' });
  const removed = db.machines.splice(idx, 1)[0];
  saveDb();
  res.json({ deleted: removed.id });
});

// ─── Mode Switch, Fault Injection & Autonomous Safeguard ──────────────────────
app.post('/api/machines/:id/mode', (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });
  machine.mode = req.body.mode === 'LIVE' ? 'LIVE' : 'SIMULATION';
  saveDb();
  io.emit('machine_updated', machine);
  res.json(machine);
});

app.post('/api/machines/:id/fault', (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });

  machine.faultInjection = req.body.fault || 'normal';
  machine.safeguardTripped = false;
  if (machine.faultInjection !== 'normal') {
    const alert = {
      id: `ALT-${Date.now().toString().slice(-5)}`,
      machineId: machine.id,
      machineName: machine.name,
      severity: machine.faultInjection === 'thermal_runaway' || machine.faultInjection === 'misalignment' ? 'CRITICAL' : 'WARNING',
      zone: machine.faultInjection === 'misalignment' ? 'Zone D' : 'Zone C',
      message: `Fault injected/detected: ${machine.faultInjection.replace('_', ' ').toUpperCase()}`,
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

app.post('/api/machines/:id/safeguard', (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });

  machine.safeguardTripped = true;
  machine.status = 'SAFE_STANDBY';
  if (mqttConnected && mqttClient) {
    mqttClient.publish(`nexustwin/${machine.deviceId}/command`, JSON.stringify({ action: 'TRIP_RELAY', throttleRpm: 0 }), { qos: 1 });
  }
  const alert = {
    id: `ALT-${Date.now().toString().slice(-5)}`,
    machineId: machine.id,
    machineName: machine.name,
    severity: 'CRITICAL',
    zone: 'Zone D',
    message: 'Autonomous Safeguard Relay Tripped (<10ms). Motor placed in Safe Standby.',
    timestamp: new Date().toISOString(),
    acknowledged: false
  };
  db.alerts.unshift(alert);
  saveDb();
  io.emit('new_alert', alert);
  io.emit('machine_updated', machine);
  res.json({ success: true, machine });
});

app.post('/api/machines/:id/reset', (req, res) => {
  const db = getDb();
  const machine = db.machines.find((m) => m.id === req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });

  machine.safeguardTripped = false;
  machine.faultInjection = 'normal';
  machine.status = 'HEALTHY';
  machine.healthScore = 98;
  if (mqttConnected && mqttClient) {
    mqttClient.publish(`nexustwin/${machine.deviceId}/command`, JSON.stringify({ action: 'RESET_RELAY' }), { qos: 1 });
  }
  saveDb();
  io.emit('machine_updated', machine);
  res.json({ success: true, machine });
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
  res.json({ ...localResult, source: 'local-fallback' });
});

app.post('/api/ai/copilot', async (req, res) => {
  const { machineId, question } = req.body || {};
  const db = getDb();
  const machine = db.machines.find((m) => m.id === machineId) || db.machines[0];
  const t = latestTelemetry[machine?.id] || generateTelemetryTick(machine, db.settings.calibration);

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

  const effectiveScore = aiDiag?.anomaly_mse ?? t.anomalyScore;
  const effectiveConf = aiDiag?.confidence ?? t.confidence;

  // Strictly grounded RAG response citing live telemetry + ISO 10816 guidelines
  let diagnosis = '';
  let recommendation = '';
  if (t.status === 'SAFE_STANDBY') {
    diagnosis = `${machine.name} is currently in SAFE STANDBY (0 RPM). The 5V optocoupled relay tripped in <10ms to protect the rotor and bearings.`;
    recommendation = 'Inspect the Drive-End Bearing housing and shaft coupler before issuing a Remote Reset.';
  } else if (t.status === 'CRITICAL' || t.status === 'WARNING' || t.kurtosis > 3.5) {
    diagnosis = `Anomaly Detected (Autoencoder MSE: ${effectiveScore}, Confidence: ${effectiveConf}%). Primary Cause: ${t.faultType}. Live RMS Vibration is ${t.vibrationRms} mm/s (${t.isoZone} - ${t.isoLabel}) with Kurtosis at ${t.kurtosis} (threshold > 3.5 indicates impulsive bearing/impact stress) and Bearing Temp at ${t.temperature}°C.`;
    recommendation = 'Approve Autonomous Safeguard to de-energize relay (<10ms) or throttle load immediately; schedule bearing alignment/replacement.';
  } else {
    diagnosis = `${machine.name} is operating normally in ${t.isoZone} (${t.isoLabel}). Vibration RMS is ${t.vibrationRms} mm/s (< 1.8 mm/s limit), Kurtosis is ${t.kurtosis} (Gaussian ~3.0), Temperature is ${t.temperature}°C, and Current is ${t.current}A at ${t.rpm} RPM.`;
    recommendation = 'No intervention required. Continue predictive telemetry monitoring.';
  }

  res.json({
    machineId: machine.id,
    question: question || 'Run grounded diagnostic analysis',
    aiServiceUsed: Boolean(aiDiag),
    groundedTelemetry: {
      rpm: t.rpm,
      vibrationRms: t.vibrationRms,
      kurtosis: t.kurtosis,
      temperature: t.temperature,
      current: t.current,
      isoZone: t.isoZone,
      anomalyScore: effectiveScore,
      confidence: effectiveConf
    },
    diagnosis,
    recommendation,
    standardReference: 'ISO 10816-3 Industrial Rotating Machinery Vibration Severity'
  });
});

// ─── Alerts, Maintenance, Reports & Settings ──────────────────────────────────
app.get('/api/alerts', (req, res) => res.json(getDb().alerts));

app.post('/api/alerts/:id/ack', (req, res) => {
  const db = getDb();
  const alert = db.alerts.find((a) => a.id === req.params.id);
  if (!alert) return res.status(404).json({ error: 'Alert not found' });
  alert.acknowledged = true;
  saveDb();
  res.json(alert);
});

app.get('/api/maintenance', (req, res) => res.json(getDb().maintenance));

app.post('/api/maintenance', (req, res) => {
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
  saveDb();
  res.status(201).json(item);
});

app.patch('/api/maintenance/:id', (req, res) => {
  const db = getDb();
  const item = db.maintenance.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Work order not found' });
  Object.assign(item, req.body);
  saveDb();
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
    rows.push(`${m.id},"${m.name}","${m.location}",${m.mode},${m.status},${m.healthScore},${m.rulHours},${t.rpm || m.ratedRpm},${t.vibrationRms || 0.4},${t.kurtosis || 3.0},${t.temperature || 32},${t.current || m.ratedCurrent}`);
  });
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="nexustwin_audit_report.csv"');
  res.send(rows.join('\n'));
});

app.get('/api/settings', (req, res) => res.json({ ...getDb().settings, mqttConnected }));

app.put('/api/settings', (req, res) => {
  const db = getDb();
  db.settings = { ...db.settings, ...req.body };
  saveDb();
  if (req.body.mqttBrokerUrl) connectMqtt(req.body.mqttBrokerUrl);
  res.json({ ...db.settings, mqttConnected });
});

// ─── Design Studio & Digital Twin Registration Routes ─────────────────────────
app.get('/api/designs', (req, res) => {
  const db = getDb();
  res.json(db.designs || []);
});

app.post('/api/designs', (req, res) => {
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
  saveDb();
  res.status(201).json(design);
});

app.put('/api/designs/:id', (req, res) => {
  const db = getDb();
  const design = (db.designs || []).find((d) => d.id === req.params.id);
  if (!design) return res.status(404).json({ error: 'Design not found' });
  Object.assign(design, req.body, {
    version: (design.version || 1) + 1,
    updatedAt: new Date().toISOString()
  });
  saveDb();
  res.json(design);
});

app.post('/api/designs/:id/duplicate', (req, res) => {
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

app.delete('/api/designs/:id', (req, res) => {
  const db = getDb();
  const idx = (db.designs || []).findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Design not found' });
  const removed = db.designs.splice(idx, 1)[0];
  saveDb();
  res.json({ deleted: removed.id });
});

app.post('/api/designs/:id/register-twin', (req, res) => {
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
  saveDb();
  io.emit('machine_updated', machine);
  res.json({ success: true, machine, design });
});

// ─── Real-Time Telemetry Simulation & Broadcast Loop (Local / Docker only) ─────
if (!process.env.VERCEL) {
  setInterval(() => {
    const db = getDb();
    db.machines.forEach((machine) => {
      if (machine.mode === 'SIMULATION') {
        const packet = generateTelemetryTick(machine, db.settings.calibration);
        latestTelemetry[machine.id] = packet;
        machine.status = packet.status;
        machine.healthScore = packet.status === 'HEALTHY' ? 96 : packet.status === 'ADVISORY' ? 78 : packet.status === 'WARNING' ? 58 : packet.status === 'SAFE_STANDBY' ? 85 : 32;
        io.emit('telemetry', packet);
      }
    });
  }, 1000);
}

io.on('connection', (socket) => {
  // Send immediate snapshot on connect
  Object.values(latestTelemetry).forEach((pkt) => socket.emit('telemetry', pkt));
});

// ─── Structured Error Logging Middleware ─────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error(`[ERROR] ${new Date().toISOString()} ${req.method} ${req.originalUrl}:`, err.message);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

if (!process.env.VERCEL) {
  server.listen(PORT, () => {
    console.log(`[NexusTwin Backend] Running on http://localhost:${PORT} (Socket.IO + REST + MQTT Bridge | DB: ${dbMode})`);
  });
}

module.exports = app;
