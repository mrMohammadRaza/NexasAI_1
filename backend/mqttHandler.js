const crypto = require('crypto');

function isValidFiniteNumber(val, min, max) {
  return typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
}

function parseDeviceTopic(topic) {
  if (typeof topic !== 'string') return null;
  const parts = topic.split('/');
  // Strict format: nexustwin/devices/{deviceId}/{channel}
  if (parts.length !== 4 || parts[0] !== 'nexustwin' || parts[1] !== 'devices' || !parts[2]) {
    return null;
  }
  return { deviceId: parts[2], channel: parts[3] };
}

function createMqttMessageProcessor({ getDb, saveDb, latestTelemetry, appendTelemetryHistory, classifyISO10816, io }) {
  return function processMqttMessage(topic, payloadBuffer) {
    const parsedTopic = parseDeviceTopic(topic);
    if (!parsedTopic) {
      return { ok: false, reason: 'INVALID_TOPIC' };
    }
    const { deviceId: topicDeviceId, channel } = parsedTopic;
    const raw = Buffer.isBuffer(payloadBuffer) ? payloadBuffer.toString('utf8') : String(payloadBuffer);
    const db = getDb();
    const dev = (db.devices || []).find((d) => d.deviceId === topicDeviceId);
    if (!dev) {
      return { ok: false, reason: 'UNREGISTERED_DEVICE' };
    }

    // 1. STATUS CHANNEL
    if (channel === 'status') {
      const normalized = raw.trim().toUpperCase();
      if (normalized === 'OFFLINE') {
        dev.status = 'OFFLINE';
        dev.connectionQuality = 0;
        // Do NOT update lastSeenAt when receiving OFFLINE
        saveDb();
        return { ok: true, channel: 'status', status: 'OFFLINE' };
      }
      if (normalized === 'ONLINE') {
        dev.status = 'ONLINE';
        dev.lastSeenAt = new Date().toISOString();
        dev.connectionQuality = 100;
        saveDb();
        return { ok: true, channel: 'status', status: 'ONLINE' };
      }
      return { ok: false, reason: 'INVALID_STATUS_PAYLOAD' };
    }

    // Parse JSON for events & telemetry
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return { ok: false, reason: 'INVALID_JSON' };
    }

    if (!data || typeof data !== 'object' || data.deviceId !== topicDeviceId) {
      return { ok: false, reason: 'DEVICE_ID_MISMATCH' };
    }

    // Optional per-device token authentication
    if (dev.apiKeyHash) {
      const providedHash = data.deviceToken
        ? crypto.createHash('sha256').update(String(data.deviceToken)).digest('hex')
        : '';
      if (providedHash !== dev.apiKeyHash) {
        return { ok: false, reason: 'DEVICE_AUTH_FAILED' };
      }
    }

    // 2. EVENTS CHANNEL (never treated as telemetry)
    if (channel === 'events') {
      const machine = db.machines.find((m) => m.deviceId === topicDeviceId || m.id === data.machineId);
      const alert = {
        id: `ALT-${Date.now().toString().slice(-5)}`,
        machineId: machine?.id || data.machineId || topicDeviceId,
        machineName: machine?.name || topicDeviceId,
        severity: data.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
        zone: data.zone || 'Zone C',
        sourceType: 'LIVE',
        message: String(data.message || data.eventType || 'Device event received'),
        timestamp: data.timestamp || new Date().toISOString(),
        acknowledged: false
      };
      db.alerts.unshift(alert);
      db.alerts = db.alerts.slice(0, 100);
      saveDb();
      io.emit('new_alert', alert);
      return { ok: true, channel: 'events', alertId: alert.id };
    }

    // 3. TELEMETRY CHANNEL
    if (channel !== 'telemetry') {
      return { ok: false, reason: 'UNSUPPORTED_CHANNEL' };
    }

    const sensors = data.sensors;
    if (!sensors || typeof sensors !== 'object') {
      return { ok: false, reason: 'MISSING_SENSORS_OBJECT' };
    }

    const temp = sensors.temperature;
    const vib = sensors.vibration ?? sensors.vibrationRms;
    const current = sensors.current;
    const rpm = sensors.rpm;

    // Never replace missing sensor values with 0; reject non-finite or physically impossible readings
    if (
      !isValidFiniteNumber(temp, -55, 200) ||
      !isValidFiniteNumber(vib, 0, 100) ||
      !isValidFiniteNumber(current, 0, 500) ||
      !isValidFiniteNumber(rpm, 0, 30000)
    ) {
      return { ok: false, reason: 'INVALID_OR_MISSING_SENSOR_VALUES' };
    }

    // Sequence number check (duplicate / out-of-order detection)
    if (typeof data.seq === 'number' && typeof dev.lastSeq === 'number' && data.seq <= dev.lastSeq) {
      return { ok: false, reason: 'DUPLICATE_OR_OUT_OF_ORDER_SEQ' };
    }
    if (typeof data.seq === 'number') dev.lastSeq = data.seq;

    const health = data.health || {};
    const hasSensorFault = Object.values(health).some((v) => v === 'FAULT');

    dev.status = 'ONLINE';
    dev.lastSeenAt = new Date().toISOString();
    dev.connectionQuality = 100;
    if (data.firmwareVersion) dev.firmwareVersion = String(data.firmwareVersion);

    const machine = db.machines.find((m) => m.deviceId === topicDeviceId || m.id === data.machineId);
    if (!machine || machine.mode !== 'LIVE') {
      saveDb();
      return { ok: true, channel: 'telemetry', storedDeviceOnly: true };
    }

    const iso = classifyISO10816(vib);
    const packet = {
      machineId: machine.id,
      deviceId: topicDeviceId,
      seq: data.seq ?? null,
      firmwareVersion: dev.firmwareVersion || null,
      timestamp: data.timestamp || new Date().toISOString(),
      mode: 'LIVE',
      dataQuality: hasSensorFault ? 'SENSOR_FAULT' : 'OK',
      rpm,
      vibrationRms: vib,
      kurtosis: isValidFiniteNumber(sensors.kurtosis, 0, 100) ? sensors.kurtosis : 3.0,
      crestFactor: isValidFiniteNumber(sensors.crestFactor, 0, 100) ? sensors.crestFactor : 2.0,
      temperature: temp,
      current,
      sensorHealth: health,
      isoZone: iso.zone,
      isoLabel: iso.label,
      status: hasSensorFault ? 'SENSOR_FAULT' : iso.severity,
      color: hasSensorFault ? 'orange' : iso.color
    };

    latestTelemetry[machine.id] = packet;
    appendTelemetryHistory(machine.id, packet);
    saveDb();
    io.emit('telemetry', packet);
    return { ok: true, channel: 'telemetry', packet };
  };
}

module.exports = {
  parseDeviceTopic,
  createMqttMessageProcessor
};
