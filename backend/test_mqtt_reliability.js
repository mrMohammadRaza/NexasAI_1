const assert = require('node:assert/strict');
const { createMqttMessageProcessor } = require('./mqttHandler');
const { classifyISO10816 } = require('./simulation');

// Isolated in-memory test harness (does not mutate production data)
const mockDb = {
  devices: [
    { deviceId: 'ESP32-NODE-01', machineId: 'MTR-001', status: 'WAITING_FOR_DEVICE', lastSeenAt: null, connectionQuality: 0 }
  ],
  machines: [
    { id: 'MTR-001', name: 'Test Motor', deviceId: 'ESP32-NODE-01', mode: 'LIVE' }
  ],
  alerts: [],
  telemetryHistory: {}
};

const emitted = [];
const latestTelemetry = {};
const mockIo = { emit: (ev, data) => emitted.push({ ev, data }) };

const processMsg = createMqttMessageProcessor({
  getDb: () => mockDb,
  saveDb: () => {},
  latestTelemetry,
  appendTelemetryHistory: (id, pkt) => {
    mockDb.telemetryHistory[id] = mockDb.telemetryHistory[id] || [];
    mockDb.telemetryHistory[id].push(pkt);
  },
  classifyISO10816,
  io: mockIo
});

console.log('=== MQTT RELIABILITY & TELEMETRY VALIDATION TESTS ===');

// 1. Legacy topic rejected
assert.equal(processMsg('nexustwin/ESP32-NODE-01/telemetry', '{}').reason, 'INVALID_TOPIC');
console.log('✓ 1. Legacy/malformed topics rejected');

// 2. Topic vs payload deviceId mismatch rejected
const mismatch = processMsg('nexustwin/devices/ESP32-NODE-01/telemetry', JSON.stringify({
  deviceId: 'ESP32-SPOOF',
  sensors: { temperature: 32, vibration: 0.5, current: 0.4, rpm: 1450 }
}));
assert.equal(mismatch.ok, false);
assert.equal(mismatch.reason, 'DEVICE_ID_MISMATCH');
console.log('✓ 2. Topic vs payload deviceId mismatch rejected');

// 3. Missing or invalid/non-finite sensor values rejected (never replaced with 0)
const missingTemp = processMsg('nexustwin/devices/ESP32-NODE-01/telemetry', JSON.stringify({
  deviceId: 'ESP32-NODE-01',
  sensors: { vibration: 0.5, current: 0.4, rpm: 1450 }
}));
assert.equal(missingTemp.ok, false);
assert.equal(missingTemp.reason, 'INVALID_OR_MISSING_SENSOR_VALUES');

const impossibleRpm = processMsg('nexustwin/devices/ESP32-NODE-01/telemetry', JSON.stringify({
  deviceId: 'ESP32-NODE-01',
  sensors: { temperature: 32, vibration: 0.5, current: 0.4, rpm: -50 }
}));
assert.equal(impossibleRpm.ok, false);
assert.equal(impossibleRpm.reason, 'INVALID_OR_MISSING_SENSOR_VALUES');
console.log('✓ 3. Missing & physically impossible sensor values rejected (no 0 substitution)');

// 4. Valid telemetry accepted + sequence number duplicate rejected
const valid1 = processMsg('nexustwin/devices/ESP32-NODE-01/telemetry', JSON.stringify({
  deviceId: 'ESP32-NODE-01',
  seq: 10,
  firmwareVersion: '2.1.0',
  sensors: { temperature: 33.4, vibration: 0.65, kurtosis: 3.05, crestFactor: 2.1, current: 0.38, rpm: 1450 },
  health: { temperatureSensor: 'OK', vibrationSensor: 'OK' }
}));
assert.equal(valid1.ok, true);
assert.equal(valid1.packet.status, 'HEALTHY');

const dupSeq = processMsg('nexustwin/devices/ESP32-NODE-01/telemetry', JSON.stringify({
  deviceId: 'ESP32-NODE-01',
  seq: 10,
  sensors: { temperature: 33.4, vibration: 0.65, current: 0.38, rpm: 1450 }
}));
assert.equal(dupSeq.ok, false);
assert.equal(dupSeq.reason, 'DUPLICATE_OR_OUT_OF_ORDER_SEQ');
console.log('✓ 4. Valid telemetry accepted & duplicate/out-of-order seq rejected');

// 5. SENSOR_FAULT detection
const faultPkt = processMsg('nexustwin/devices/ESP32-NODE-01/telemetry', JSON.stringify({
  deviceId: 'ESP32-NODE-01',
  seq: 11,
  sensors: { temperature: 33.4, vibration: 0.65, current: 0.38, rpm: 1450 },
  health: { vibrationSensor: 'FAULT' }
}));
assert.equal(faultPkt.ok, true);
assert.equal(faultPkt.packet.status, 'SENSOR_FAULT');
console.log('✓ 5. SENSOR_FAULT state preserved when sensor health reports FAULT');

// 6. Events channel creates alert without overwriting telemetry
const evt = processMsg('nexustwin/devices/ESP32-NODE-01/events', JSON.stringify({
  deviceId: 'ESP32-NODE-01',
  severity: 'CRITICAL',
  message: 'Hardware E-Stop pressed'
}));
assert.equal(evt.ok, true);
assert.equal(evt.channel, 'events');
assert.equal(mockDb.alerts.length, 1);
console.log('✓ 6. Events channel handled separately from telemetry');

// 7. OFFLINE status does NOT update lastSeenAt
const prevSeen = mockDb.devices[0].lastSeenAt;
const off = processMsg('nexustwin/devices/ESP32-NODE-01/status', 'OFFLINE');
assert.equal(off.ok, true);
assert.equal(mockDb.devices[0].status, 'OFFLINE');
assert.equal(mockDb.devices[0].lastSeenAt, prevSeen);
console.log('✓ 7. OFFLINE status preserves previous lastSeenAt without refreshing timestamp');

console.log('\nALL MQTT RELIABILITY TESTS PASSED!');
