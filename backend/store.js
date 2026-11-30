const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const os = require('os');
const DB_FILE = process.env.VERCEL
  ? path.join(os.tmpdir(), 'nexustwin_db.json')
  : path.join(__dirname, 'data', 'db.json');

const defaultData = {
  users: [
    {
      id: 'usr-1',
      name: 'Admin Engineer',
      email: 'admin@nexustwin.ai',
      passwordHash: bcrypt.hashSync('admin123', 8),
      role: 'Admin'
    },
    {
      id: 'usr-2',
      name: 'Reliability Lead',
      email: 'engineer@nexustwin.ai',
      passwordHash: bcrypt.hashSync('engineer123', 8),
      role: 'Reliability Engineer'
    }
  ],
  machines: [
    {
      id: 'MTR-001',
      name: 'Conveyor Drive Motor A1',
      type: '3-Phase Induction Motor (12V Testbed)',
      location: 'Nagpur MIDC Bay 1',
      ratedRpm: 1450,
      ratedCurrent: 0.35,
      deviceId: 'ESP32-NODE-01',
      mode: 'SIMULATION',
      faultInjection: 'normal',
      safeguardTripped: false,
      status: 'HEALTHY',
      healthScore: 98,
      rulHours: 1420
    },
    {
      id: 'MTR-002',
      name: 'Hydraulic Pump Motor B2',
      type: 'Centrifugal Pump Drive (5 HP)',
      location: 'Nagpur MIDC Bay 2',
      ratedRpm: 1750,
      ratedCurrent: 4.2,
      deviceId: 'ESP32-NODE-02',
      mode: 'SIMULATION',
      faultInjection: 'normal',
      safeguardTripped: false,
      status: 'HEALTHY',
      healthScore: 94,
      rulHours: 980
    },
    {
      id: 'MTR-003',
      name: 'CNC Spindle Motor C1',
      type: 'High-Speed AC Servo (3 kW)',
      location: 'Machining Cell 3',
      ratedRpm: 2800,
      ratedCurrent: 3.1,
      deviceId: 'ESP32-NODE-03',
      mode: 'SIMULATION',
      faultInjection: 'normal',
      safeguardTripped: false,
      status: 'HEALTHY',
      healthScore: 91,
      rulHours: 760
    }
  ],
  alerts: [
    {
      id: 'ALT-1001',
      machineId: 'MTR-001',
      machineName: 'Conveyor Drive Motor A1',
      severity: 'INFO',
      zone: 'Zone A',
      message: 'Baseline calibration completed. Autoencoder MSE within 99th percentile.',
      timestamp: new Date(Date.now() - 3600000).toISOString(),
      acknowledged: true
    }
  ],
  maintenance: [
    {
      id: 'MNT-201',
      machineId: 'MTR-001',
      machineName: 'Conveyor Drive Motor A1',
      task: 'Drive-End Bearing Lubrication & Alignment Check',
      priority: 'LOW',
      status: 'SCHEDULED',
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
      rulHours: 1420
    },
    {
      id: 'MNT-202',
      machineId: 'MTR-002',
      machineName: 'Hydraulic Pump Motor B2',
      task: 'Shaft Coupler Inspection & Seal Replacement',
      priority: 'MEDIUM',
      status: 'IN_PROGRESS',
      dueDate: new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0],
      rulHours: 980
    }
  ],
  settings: {
    mqttBrokerUrl: process.env.MQTT_BROKER_URL || 'mqtt://localhost:1883',
    samplingRateHz: 1000,
    isoThresholds: {
      zoneA: 0.71,
      zoneB: 1.8,
      zoneC: 4.5
    },
    calibration: {
      vibrationOffset: 0.0,
      tempOffset: 0.0,
      currentOffset: 0.0
    },
    autoSafeguardEnabled: true
  },
  telemetryHistory: {}
};

function ensureDb() {
  try {
    const dir = path.dirname(DB_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(DB_FILE)) {
      fs.writeFileSync(DB_FILE, JSON.stringify(defaultData, null, 2));
      return JSON.parse(JSON.stringify(defaultData));
    }
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return JSON.parse(JSON.stringify(defaultData));
  }
}

let db = ensureDb();

function saveDb() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch {
    // Ignore write errors on read-only serverless filesystems
  }
}

function getDb() {
  return db;
}

module.exports = {
  getDb,
  saveDb
};
