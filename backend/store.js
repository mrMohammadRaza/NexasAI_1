const fs = require('fs');
const path = require('path');

const os = require('os');
const DB_FILE = process.env.VERCEL
  ? path.join(os.tmpdir(), 'nexustwin_db.json')
  : path.join(__dirname, 'data', 'db.json');

const IS_PROD = process.env.NODE_ENV === 'production';

const defaultUsers = IS_PROD
  ? []
  : [
      {
        id: 'usr-0',
        name: 'Super Admin',
        email: 'superadmin@nexustwin.ai',
        role: 'Super Admin',
        provider: 'cloudflare-access',
        cloudflareSubject: null,
        isActive: true,
        lastLoginAt: null,
        createdAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'usr-1',
        name: 'Admin Engineer',
        email: 'admin@nexustwin.ai',
        role: 'Admin',
        provider: 'cloudflare-access',
        cloudflareSubject: null,
        isActive: true,
        lastLoginAt: null,
        createdAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'usr-2',
        name: 'Reliability Lead',
        email: 'engineer@nexustwin.ai',
        role: 'Reliability Engineer',
        provider: 'cloudflare-access',
        cloudflareSubject: null,
        isActive: true,
        lastLoginAt: null,
        createdAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'usr-3',
        name: 'Maintenance Lead',
        email: 'maint@nexustwin.ai',
        role: 'Maintenance Engineer',
        provider: 'cloudflare-access',
        cloudflareSubject: null,
        isActive: true,
        lastLoginAt: null,
        createdAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'usr-4',
        name: 'Floor Operator',
        email: 'operator@nexustwin.ai',
        role: 'Operator',
        provider: 'cloudflare-access',
        cloudflareSubject: null,
        isActive: true,
        lastLoginAt: null,
        createdAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'usr-5',
        name: 'Plant Viewer',
        email: 'viewer@nexustwin.ai',
        role: 'Viewer',
        provider: 'cloudflare-access',
        cloudflareSubject: null,
        isActive: true,
        lastLoginAt: null,
        createdAt: '2026-01-01T00:00:00.000Z'
      }
    ];

const defaultData = {
  users: defaultUsers,
  devices: [
    { deviceId: 'ESP32-NODE-01', machineId: 'MTR-001', status: 'WAITING_FOR_DEVICE', lastSeenAt: null, connectionQuality: 0 },
    { deviceId: 'ESP32-NODE-02', machineId: 'MTR-002', status: 'WAITING_FOR_DEVICE', lastSeenAt: null, connectionQuality: 0 },
    { deviceId: 'ESP32-NODE-03', machineId: 'MTR-003', status: 'WAITING_FOR_DEVICE', lastSeenAt: null, connectionQuality: 0 },
    { deviceId: 'NTX-MOTOR-01', machineId: 'MTR-004', status: 'WAITING_FOR_DEVICE', lastSeenAt: null, connectionQuality: 0 }
  ],
  auditLogs: [],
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
    },
    {
      id: 'MTR-004',
      name: 'Wokwi ESP32 Motor Testbed',
      type: 'Wokwi Virtual ESP32 + MPU6050 + DS18B20',
      location: 'Wokwi Cloud / HIL Bench',
      ratedRpm: 1450,
      ratedCurrent: 8.0,
      deviceId: 'NTX-MOTOR-01',
      mode: 'SIMULATION',
      faultInjection: 'normal',
      safeguardTripped: false,
      status: 'HEALTHY',
      healthScore: 97,
      rulHours: 1350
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
  designs: [
    {
      id: 'DSN-101',
      name: 'TEFC 3-Phase Conveyor Drive Assembly',
      workflow: 'machine',
      version: 1,
      updatedAt: new Date().toISOString(),
      linkedMachineId: 'MTR-001',
      motorTemplateId: 'ac-tefc-3ph',
      params: {
        housingLength: 220,
        housingDia: 180,
        finCount: 16,
        finThickness: 4,
        shaftDia: 28,
        shaftLength: 75,
        rotorDia: 112,
        fanDia: 150,
        fanBlades: 6,
        terminalW: 72,
        terminalH: 46,
        mountingStyle: 'foot',
        housingStyle: 'finned',
        hasGearhead: false,
        hasEncoderCap: false,
        materialId: 'cast-iron'
      },
      specs: {
        powerKw: 2.2,
        voltage: 415,
        frequencyHz: 50,
        ratedRpm: 1450,
        poles: 4,
        efficiencyPct: 89.5,
        ipRating: 'IP55',
        coolingMethod: 'IC411 (TEFC)'
      },
      assembly: [
        { uid: 'ASM-1', equipmentId: 'base-steel', name: 'Steel Mounting Baseplate', category: 'mechanical', x: 0, y: -1.15, z: 0, rotY: 0, shaftDiaMm: 0 },
        { uid: 'ASM-2', equipmentId: 'motor-core', name: 'TEFC 3-Phase Induction Motor', category: 'motor', x: -0.9, y: 0, z: 0, rotY: 0, shaftDiaMm: 28 },
        { uid: 'ASM-3', equipmentId: 'coupling-jaw', name: 'Flexible Jaw Coupling', category: 'mechanical', x: 0.75, y: 0, z: 0, rotY: 0, shaftDiaMm: 28 },
        { uid: 'ASM-4', equipmentId: 'pump-centrifugal', name: 'Centrifugal Process Pump', category: 'mechanical', x: 1.85, y: 0, z: 0, rotY: 0, shaftDiaMm: 28 },
        { uid: 'ASM-5', equipmentId: 'sensor-mpu6050', name: 'MPU6050 Vibration Node', category: 'iot', x: 0.25, y: 0.55, z: 0.3, rotY: 0, targetComponent: 'DRIVE_END_BEARING' }
      ],
      sensorMappings: {
        vibration: 'DRIVE_END_BEARING',
        temperature: 'STATOR_WINDING',
        rpm: 'ROTOR_SHAFT',
        current: 'TERMINAL_BOX'
      }
    }
  ],
  telemetryHistory: {},
  sessions: [],
  loginHistory: []
};

function ensureDb() {
  try {
    const dir = path.dirname(DB_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(DB_FILE)) {
      fs.writeFileSync(DB_FILE, JSON.stringify(defaultData, null, 2));
      return JSON.parse(JSON.stringify(defaultData));
    }
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (!parsed.users || !parsed.users.length) {
      parsed.users = JSON.parse(JSON.stringify(defaultData.users));
    }
    if (!parsed.designs || !parsed.designs.length) {
      parsed.designs = JSON.parse(JSON.stringify(defaultData.designs));
    }
    if (!parsed.devices) parsed.devices = JSON.parse(JSON.stringify(defaultData.devices));
    if (!parsed.devices.some((d) => d.deviceId === 'NTX-MOTOR-01')) {
      parsed.devices.push({
        deviceId: 'NTX-MOTOR-01',
        machineId: 'MTR-004',
        status: 'WAITING_FOR_DEVICE',
        lastSeenAt: null,
        connectionQuality: 0
      });
    }
    if (Array.isArray(parsed.machines) && !parsed.machines.some((m) => m.deviceId === 'NTX-MOTOR-01')) {
      const wokwiMachine = defaultData.machines.find((m) => m.deviceId === 'NTX-MOTOR-01');
      if (wokwiMachine) parsed.machines.push(JSON.parse(JSON.stringify(wokwiMachine)));
    }
    if (!parsed.auditLogs) parsed.auditLogs = [];
    if (!parsed.telemetryHistory) parsed.telemetryHistory = {};
    if (!parsed.sessions) parsed.sessions = [];
    if (!parsed.loginHistory) parsed.loginHistory = [];
    if (Array.isArray(parsed.users)) {
      parsed.users = parsed.users.map((u) => {
        if (u.isDemo || u.provider === 'demo') {
          return {
            provider: 'demo',
            isDemo: true,
            isActive: true,
            lastLoginAt: null,
            ...u
          };
        }
        const { passwordHash, ...rest } = u;
        return {
          provider: 'cloudflare-access',
          cloudflareSubject: null,
          isActive: true,
          lastLoginAt: null,
          ...rest
        };
      });
    }
    return parsed;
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
