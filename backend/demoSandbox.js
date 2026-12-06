const { generateTelemetryTick, classifyISO10816 } = require('./simulation');

/**
 * Completely isolated in-memory Demo Environment sandbox.
 * Demo accounts NEVER read or mutate production db.json, MongoDB collections,
 * real MQTT devices, or production Socket.IO rooms.
 */
function createInitialDemoState() {
  return {
    machines: [
      {
        id: 'DEMO-MTR-01',
        name: 'Demo Conveyor Motor A1',
        type: '3-Phase Induction Motor (Demo)',
        location: 'Demo Virtual Bay 1',
        ratedRpm: 1450,
        ratedCurrent: 3.5,
        deviceId: 'DEMO-ESP32-01',
        mode: 'SIMULATION',
        faultInjection: 'normal',
        safeguardTripped: false,
        faultLatched: false,
        status: 'HEALTHY',
        healthScore: 98,
        rulHours: 1420
      },
      {
        id: 'DEMO-MTR-02',
        name: 'Demo Hydraulic Pump B2',
        type: 'Centrifugal Pump Drive (Demo)',
        location: 'Demo Virtual Bay 2',
        ratedRpm: 1750,
        ratedCurrent: 4.2,
        deviceId: 'DEMO-ESP32-02',
        mode: 'SIMULATION',
        faultInjection: 'normal',
        safeguardTripped: false,
        faultLatched: false,
        status: 'HEALTHY',
        healthScore: 94,
        rulHours: 980
      },
      {
        id: 'DEMO-WOKWI-01',
        name: 'Demo Wokwi ESP32 Testbed',
        type: 'Wokwi Virtual ESP32 + MPU6050 (Demo)',
        location: 'Demo HIL Bench',
        ratedRpm: 1450,
        ratedCurrent: 8.0,
        deviceId: 'DEMO-NTX-01',
        mode: 'SIMULATION',
        faultInjection: 'normal',
        safeguardTripped: false,
        faultLatched: false,
        status: 'HEALTHY',
        healthScore: 97,
        rulHours: 1350
      }
    ],
    devices: [
      { deviceId: 'DEMO-ESP32-01', machineId: 'DEMO-MTR-01', status: 'ONLINE', lastSeenAt: new Date().toISOString(), connectionQuality: 100 },
      { deviceId: 'DEMO-ESP32-02', machineId: 'DEMO-MTR-02', status: 'ONLINE', lastSeenAt: new Date().toISOString(), connectionQuality: 100 },
      { deviceId: 'DEMO-NTX-01', machineId: 'DEMO-WOKWI-01', status: 'ONLINE', lastSeenAt: new Date().toISOString(), connectionQuality: 100 }
    ],
    alerts: [
      {
        id: 'DEMO-ALT-1001',
        machineId: 'DEMO-MTR-01',
        machineName: 'Demo Conveyor Motor A1',
        severity: 'INFO',
        zone: 'Zone A',
        sourceType: 'DEMO_SIMULATED',
        message: 'Demo Environment initialized. Simulated telemetry active.',
        timestamp: new Date().toISOString(),
        acknowledged: true
      }
    ],
    maintenance: [
      {
        id: 'DEMO-MNT-201',
        machineId: 'DEMO-MTR-01',
        machineName: 'Demo Conveyor Motor A1',
        task: 'Demo Bearing Lubrication Check',
        priority: 'LOW',
        status: 'SCHEDULED',
        dueDate: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
        rulHours: 1420
      }
    ],
    designs: [
      {
        id: 'DEMO-DSN-01',
        name: 'Demo 2.2kW TEFC Motor Assembly',
        workflow: 'motor',
        version: 1,
        linkedMachineId: 'DEMO-MTR-01',
        specs: { powerKw: 2.2, voltage: 415, frequencyHz: 50, ratedRpm: 1450 },
        assembly: [],
        sensorMappings: {}
      }
    ],
    settings: {
      calibration: { vibrationScale: 1.0, tempOffset: 0.0, currentScale: 1.0 },
      mqttBrokerUrl: 'demo://isolated-sandbox',
      isDemoSandbox: true
    },
    auditLogs: [],
    telemetryHistory: {},
    latestTelemetry: {}
  };
}

const demoState = createInitialDemoState();

function appendDemoTelemetry(machineId, packet) {
  if (!demoState.telemetryHistory[machineId]) demoState.telemetryHistory[machineId] = [];
  demoState.telemetryHistory[machineId].push({
    timestamp: packet.timestamp,
    rpm: packet.rpm,
    vibrationRms: packet.vibrationRms,
    kurtosis: packet.kurtosis,
    crestFactor: packet.crestFactor,
    temperature: packet.temperature,
    current: packet.current,
    status: packet.status,
    sourceType: 'DEMO_SIMULATED'
  });
  if (demoState.telemetryHistory[machineId].length > 200) {
    demoState.telemetryHistory[machineId] = demoState.telemetryHistory[machineId].slice(-200);
  }
}

function tickDemoTelemetry(calibration = demoState.settings.calibration) {
  const packets = [];
  for (const machine of demoState.machines) {
    const packet = {
      ...generateTelemetryTick(machine, calibration),
      sourceType: 'DEMO_SIMULATED',
      isDemo: true
    };
    demoState.latestTelemetry[machine.id] = packet;
    appendDemoTelemetry(machine.id, packet);
    machine.status = packet.status;
    machine.healthScore =
      packet.status === 'HEALTHY' ? 96 :
      packet.status === 'ADVISORY' ? 78 :
      packet.status === 'WARNING' ? 58 :
      packet.status === 'SAFE_STANDBY' ? 85 : 32;
    packets.push(packet);
  }
  return packets;
}

function recordDemoAudit(user, action, target, details = '') {
  demoState.auditLogs.unshift({
    id: `DEMO-AUD-${Date.now().toString().slice(-6)}`,
    timestamp: new Date().toISOString(),
    actor: user?.email || 'demo',
    role: user?.role || 'demo',
    action,
    target,
    details
  });
  demoState.auditLogs = demoState.auditLogs.slice(0, 100);
}

function ingestDemoWokwiPacket({ rec, machineId }) {
  const targetId = machineId || 'DEMO-WOKWI-01';
  const machine = demoState.machines.find((m) => m.id === targetId) || demoState.machines[0];
  if (!machine) return null;

  const temp = Number(rec.temperatureC ?? rec.temperature);
  const vib = Number(rec.vibrationMps2 ?? rec.vibration ?? rec.vibrationRms);
  const current = Number(rec.currentA ?? rec.current);
  const rpm = Number(rec.rpm ?? 0);
  if (
    !Number.isFinite(temp) || temp < -55 || temp > 200 ||
    !Number.isFinite(vib) || vib < 0 || vib > 100 ||
    !Number.isFinite(current) || current < 0 || current > 500 ||
    !Number.isFinite(rpm) || rpm < 0 || rpm > 30000
  ) {
    return null;
  }

  const iso = classifyISO10816(vib);
  const faultInjected = Boolean(rec.faultInjected);
  let severity = iso.severity;
  if (faultInjected || String(rec.state).toUpperCase() === 'CRITICAL' || temp >= 80 || current >= 9.5 || vib >= 5.0) {
    severity = 'CRITICAL';
  } else if (String(rec.state).toUpperCase() === 'WARNING' || temp >= 65 || current >= 8.0 || vib >= 2.5) {
    if (severity === 'HEALTHY' || severity === 'ADVISORY') severity = 'WARNING';
  }

  const packet = {
    machineId: machine.id,
    deviceId: machine.deviceId,
    source: 'DEMO_WOKWI_SIM',
    isDemo: true,
    timestamp: rec.timestamp || new Date().toISOString(),
    mode: 'SIMULATION',
    dataQuality: 'OK',
    rpm: Number(rpm.toFixed(1)),
    vibrationRms: Number(vib.toFixed(3)),
    kurtosis: severity === 'CRITICAL' ? 5.2 : 3.0,
    crestFactor: severity === 'CRITICAL' ? 3.8 : 2.1,
    temperature: Number(temp.toFixed(2)),
    current: Number(current.toFixed(2)),
    isoZone: iso.zone,
    isoLabel: iso.label,
    status: severity,
    color: severity === 'CRITICAL' ? 'red' : severity === 'WARNING' ? 'amber' : iso.color
  };

  machine.status = severity;
  demoState.latestTelemetry[machine.id] = packet;
  appendDemoTelemetry(machine.id, packet);
  return packet;
}

module.exports = {
  demoState,
  tickDemoTelemetry,
  appendDemoTelemetry,
  recordDemoAudit,
  ingestDemoWokwiPacket
};
