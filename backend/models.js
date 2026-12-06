const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  role: {
    type: String,
    enum: ['Super Admin', 'Admin', 'Reliability Engineer', 'Maintenance Engineer', 'Operator', 'Viewer'],
    default: 'Viewer'
  },
  provider: { type: String, default: 'cloudflare-access' },
  cloudflareSubject: { type: String, default: null },
  isDemo: { type: Boolean, default: false },
  passwordHash: { type: String, default: null },
  demoExpiresAt: { type: Date, default: null },
  isActive: { type: Boolean, default: true },
  lastLoginAt: { type: Date, default: null }
}, { timestamps: true });

const sessionSchema = new mongoose.Schema({
  sid: { type: String, required: true, unique: true, index: true },
  userId: { type: String, required: true, index: true },
  email: { type: String, required: true, lowercase: true },
  role: { type: String, required: true },
  provider: { type: String, default: 'cloudflare-access' },
  isDemo: { type: Boolean, default: false },
  csrfToken: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  revokedAt: { type: Date, default: null }
}, { timestamps: true });

const loginHistorySchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  userId: { type: String, index: true, default: null },
  email: { type: String, required: true, lowercase: true },
  eventType: { type: String, enum: ['LOGIN_SUCCESS', 'LOGIN_DENIED', 'PROVISIONED', 'LOGOUT'], required: true },
  ipAddress: { type: String, default: null },
  userAgent: { type: String, default: null },
  provider: { type: String, default: 'cloudflare-access' },
  createdAt: { type: Date, default: Date.now, index: true }
});

const deviceSchema = new mongoose.Schema({
  deviceId: { type: String, required: true, unique: true },
  machineId: { type: String, default: null },
  firmwareVersion: { type: String, default: '1.0.0' },
  status: { type: String, enum: ['WAITING_FOR_DEVICE', 'ONLINE', 'OFFLINE', 'STALE'], default: 'WAITING_FOR_DEVICE' },
  lastSeenAt: { type: Date, default: null },
  connectionQuality: { type: Number, default: 0 },
  apiKeyHash: { type: String, default: '' }
}, { timestamps: true });

const machineSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  type: { type: String, required: true },
  location: { type: String, default: 'Shop Floor' },
  ratedRpm: { type: Number, default: 1450 },
  ratedCurrent: { type: Number, default: 1.5 },
  deviceId: { type: String, default: '' },
  mode: { type: String, enum: ['SIMULATION', 'LIVE'], default: 'SIMULATION' },
  faultInjection: { type: String, default: 'normal' },
  safeguardTripped: { type: Boolean, default: false },
  faultLatched: { type: Boolean, default: false },
  status: { type: String, default: 'HEALTHY' },
  healthScore: { type: Number, default: 98 },
  rulHours: { type: Number, default: 1500 },
  designId: { type: String, default: null },
  designConfig: { type: mongoose.Schema.Types.Mixed, default: null }
}, { timestamps: true });

const telemetrySchema = new mongoose.Schema({
  deviceId: { type: String, index: true },
  machineId: { type: String, required: true, index: true },
  timestamp: { type: Date, default: Date.now, index: true },
  sourceType: { type: String, enum: ['LIVE', 'SIMULATED'], required: true },
  dataQuality: { type: String, enum: ['OK', 'STALE', 'SENSOR_FAULT'], default: 'OK' },
  temperature: { type: Number, required: true },
  vibrationRms: { type: Number, required: true },
  kurtosis: { type: Number, default: 3.0 },
  crestFactor: { type: Number, default: 2.0 },
  current: { type: Number, required: true },
  rpm: { type: Number, required: true },
  sensorHealth: { type: mongoose.Schema.Types.Mixed, default: {} },
  operatingStatus: { type: String, default: 'HEALTHY' }
});
telemetrySchema.index({ machineId: 1, timestamp: -1 });

const alertSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  machineId: { type: String, required: true, index: true },
  machineName: { type: String, required: true },
  severity: { type: String, enum: ['INFO', 'ADVISORY', 'WARNING', 'CRITICAL'], default: 'INFO' },
  zone: { type: String, default: 'Zone A' },
  message: { type: String, required: true },
  sourceType: { type: String, enum: ['LIVE', 'SIMULATED', 'SYSTEM'], default: 'SYSTEM' },
  acknowledged: { type: Boolean, default: false },
  acknowledgedBy: { type: String, default: null },
  resolved: { type: Boolean, default: false },
  timestamp: { type: Date, default: Date.now }
});

const maintenanceRecordSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  machineId: { type: String, required: true },
  machineName: { type: String, required: true },
  notes: { type: String, required: true },
  performedBy: { type: String, default: 'Maintenance Team' },
  costInr: { type: Number, default: 0 },
  performedAt: { type: Date, default: Date.now }
});

const workOrderSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  machineId: { type: String, required: true },
  machineName: { type: String, required: true },
  task: { type: String, required: true },
  priority: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'MEDIUM' },
  status: { type: String, enum: ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'], default: 'SCHEDULED' },
  assignedTo: { type: String, default: 'Unassigned' },
  dueDate: { type: String, required: true },
  rulHours: { type: Number, default: 1000 }
}, { timestamps: true });

const motorDesignSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  workflow: { type: String, enum: ['motor', 'equipment', 'machine'], default: 'motor' },
  version: { type: Number, default: 1 },
  linkedMachineId: { type: String, default: null },
  motorTemplateId: { type: String, default: 'ac-tefc-3ph' },
  params: { type: mongoose.Schema.Types.Mixed, default: {} },
  specs: { type: mongoose.Schema.Types.Mixed, default: {} },
  assembly: { type: Array, default: [] },
  sensorMappings: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });

const equipmentSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  category: { type: String, required: true },
  dimensionsMm: { type: String },
  material: { type: String },
  shaftDiaMm: { type: Number, default: 0 },
  specs: { type: String }
});

const assemblySchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  designId: { type: String, required: true },
  hierarchy: { type: Array, default: [] }
}, { timestamps: true });

const sensorMappingSchema = new mongoose.Schema({
  machineId: { type: String, required: true, unique: true },
  mappings: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });

const aiAnalysisSchema = new mongoose.Schema({
  machineId: { type: String, required: true, index: true },
  timestamp: { type: Date, default: Date.now },
  anomalyScore: { type: Number, required: true },
  modelVersion: { type: String, default: 'iforest-v1.0' },
  suspectedCause: { type: String, required: true },
  evidence: { type: mongoose.Schema.Types.Mixed, default: {} },
  recommendation: { type: String, required: true }
});

const auditLogSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  timestamp: { type: Date, default: Date.now, index: true },
  actor: { type: String, required: true },
  role: { type: String, required: true },
  action: { type: String, required: true },
  target: { type: String, required: true },
  details: { type: String, default: '' }
});

module.exports = {
  User: mongoose.model('User', userSchema),
  Device: mongoose.model('Device', deviceSchema),
  Machine: mongoose.model('Machine', machineSchema),
  Telemetry: mongoose.model('Telemetry', telemetrySchema),
  Alert: mongoose.model('Alert', alertSchema),
  MaintenanceRecord: mongoose.model('MaintenanceRecord', maintenanceRecordSchema),
  WorkOrder: mongoose.model('WorkOrder', workOrderSchema),
  MotorDesign: mongoose.model('MotorDesign', motorDesignSchema),
  Equipment: mongoose.model('Equipment', equipmentSchema),
  Assembly: mongoose.model('Assembly', assemblySchema),
  SensorMapping: mongoose.model('SensorMapping', sensorMappingSchema),
  AIAnalysis: mongoose.model('AIAnalysis', aiAnalysisSchema),
  AuditLog: mongoose.model('AuditLog', auditLogSchema),
  Session: mongoose.model('Session', sessionSchema),
  LoginHistory: mongoose.model('LoginHistory', loginHistorySchema)
};
