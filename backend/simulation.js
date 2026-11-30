// Physics-based DSP + PyTorch Autoencoder MSE surrogate + ISO 10816 classifier

function classifyISO10816(vRms) {
  if (vRms < 0.71) return { zone: 'Zone A', label: 'Good', color: 'green', severity: 'HEALTHY' };
  if (vRms < 1.8) return { zone: 'Zone B', label: 'Acceptable', color: 'green', severity: 'HEALTHY' };
  if (vRms <= 4.5) return { zone: 'Zone C', label: 'Unsatisfactory', color: 'orange', severity: 'WARNING' };
  return { zone: 'Zone D', label: 'Critical Danger', color: 'red', severity: 'CRITICAL' };
}

function computeAnomalyScore(rpm, ratedRpm, current, ratedCurrent, temp, vRms, kurtosis, crestFactor) {
  // Normalized feature vector residual (mimics Linear(8->16->8->4->8->16->8) Autoencoder MSE)
  const rpmRatio = Math.abs(rpm - ratedRpm) / Math.max(ratedRpm, 1);
  const currRatio = Math.max(0, (current - ratedCurrent) / Math.max(ratedCurrent, 0.1));
  const tempEx = Math.max(0, (temp - 42) / 35);
  const vibEx = Math.max(0, (vRms - 0.8) / 4.0);
  const kurtEx = Math.max(0, (kurtosis - 3.1) / 3.5);
  const cfEx = Math.max(0, (crestFactor - 3.2) / 3.0);

  const mse = (
    rpmRatio * rpmRatio * 0.4 +
    currRatio * currRatio * 0.8 +
    tempEx * tempEx * 0.7 +
    vibEx * vibEx * 1.4 +
    kurtEx * kurtEx * 1.6 +
    cfEx * cfEx * 0.6
  ) / 6;

  const confidence = Math.min(99.4, Math.max(5.0, Math.round((1 - Math.exp(-mse * 3.8)) * 1000) / 10));
  return { mse: Number(mse.toFixed(4)), confidence };
}

function generateTelemetryTick(machine, calibration = { vibrationOffset: 0, tempOffset: 0, currentOffset: 0 }) {
  const noise = (amp) => (Math.random() - 0.5) * 2 * amp;

  if (machine.safeguardTripped) {
    return {
      machineId: machine.id,
      timestamp: new Date().toISOString(),
      mode: machine.mode,
      rpm: 0,
      vibrationRms: 0.04,
      kurtosis: 3.0,
      crestFactor: 1.4,
      temperature: Number((34.5 + noise(0.3)).toFixed(1)),
      current: 0.0,
      isoZone: 'Zone A',
      status: 'SAFE_STANDBY',
      color: 'blue',
      anomalyScore: 0.0,
      confidence: 0,
      affectedComponent: 'NONE',
      componentHeat: { driveBearing: 0.05, nonDriveBearing: 0.05, stator: 0.08, rotor: 0.05 },
      faultType: 'Safeguard Tripped (<10ms Relay Cutoff)'
    };
  }

  let rpm = machine.ratedRpm + noise(18);
  let vibrationRms = 0.42 + Math.abs(noise(0.15));
  let kurtosis = 3.0 + noise(0.18);
  let crestFactor = 2.8 + noise(0.2);
  let temperature = 31.5 + Math.abs(noise(1.2));
  let current = machine.ratedCurrent + noise(0.03);
  let affectedComponent = 'NONE';
  let faultType = 'Nominal Baseline Operation';
  let componentHeat = { driveBearing: 0.12, nonDriveBearing: 0.1, stator: 0.18, rotor: 0.14 };

  switch (machine.faultInjection) {
    case 'imbalance':
      rpm = machine.ratedRpm - 45 + noise(25);
      vibrationRms = 3.85 + noise(0.35);
      kurtosis = 5.2 + noise(0.4);
      crestFactor = 4.9 + noise(0.3);
      temperature = 49.0 + noise(1.8);
      current = machine.ratedCurrent * 1.38 + noise(0.05);
      affectedComponent = 'DRIVE_END_BEARING';
      faultType = 'Mechanical Imbalance & Drive-End Bearing Impact';
      componentHeat = { driveBearing: 0.92, nonDriveBearing: 0.35, stator: 0.45, rotor: 0.65 };
      break;

    case 'bearing_spall':
      rpm = machine.ratedRpm - 20 + noise(15);
      vibrationRms = 2.95 + noise(0.3);
      kurtosis = 6.1 + noise(0.45);
      crestFactor = 5.8 + noise(0.35);
      temperature = 58.0 + noise(1.5);
      current = machine.ratedCurrent * 1.24 + noise(0.04);
      affectedComponent = 'DRIVE_END_BEARING';
      faultType = 'Localized Bearing Outer-Race Micro-Spall';
      componentHeat = { driveBearing: 0.88, nonDriveBearing: 0.25, stator: 0.35, rotor: 0.4 };
      break;

    case 'thermal_runaway':
      rpm = machine.ratedRpm - 80 + noise(20);
      vibrationRms = 2.1 + noise(0.25);
      kurtosis = 3.7 + noise(0.25);
      crestFactor = 3.4 + noise(0.2);
      temperature = 76.5 + noise(2.0);
      current = machine.ratedCurrent * 1.65 + noise(0.08);
      affectedComponent = 'STATOR_WINDING';
      faultType = 'Stator Winding Thermal Overload & Current Surge';
      componentHeat = { driveBearing: 0.52, nonDriveBearing: 0.48, stator: 0.96, rotor: 0.78 };
      break;

    case 'misalignment':
      rpm = machine.ratedRpm - 30 + noise(22);
      vibrationRms = 4.75 + noise(0.4);
      kurtosis = 4.6 + noise(0.35);
      crestFactor = 4.4 + noise(0.25);
      temperature = 54.0 + noise(1.5);
      current = machine.ratedCurrent * 1.45 + noise(0.06);
      affectedComponent = 'ROTOR_SHAFT';
      faultType = 'Critical Shaft Misalignment (ISO Zone D)';
      componentHeat = { driveBearing: 0.78, nonDriveBearing: 0.72, stator: 0.42, rotor: 0.95 };
      break;
  }

  vibrationRms = Math.max(0.05, Number((vibrationRms + (calibration.vibrationOffset || 0)).toFixed(2)));
  temperature = Number((temperature + (calibration.tempOffset || 0)).toFixed(1));
  current = Math.max(0, Number((current + (calibration.currentOffset || 0)).toFixed(2)));
  kurtosis = Number(kurtosis.toFixed(2));
  crestFactor = Number(crestFactor.toFixed(2));
  rpm = Math.max(0, Math.round(rpm));

  const iso = classifyISO10816(vibrationRms);
  const { mse, confidence } = computeAnomalyScore(
    rpm, machine.ratedRpm, current, machine.ratedCurrent, temperature, vibrationRms, kurtosis, crestFactor
  );

  let status = iso.severity;
  let color = iso.color;
  if (temperature > 70) {
    status = 'CRITICAL';
    color = 'red';
  } else if (kurtosis > 3.5 && status === 'HEALTHY') {
    status = 'ADVISORY';
    color = 'yellow';
  }

  return {
    machineId: machine.id,
    timestamp: new Date().toISOString(),
    mode: machine.mode,
    rpm,
    vibrationRms,
    kurtosis,
    crestFactor,
    temperature,
    current,
    isoZone: iso.zone,
    isoLabel: iso.label,
    status,
    color,
    anomalyScore: mse,
    confidence,
    affectedComponent,
    componentHeat,
    faultType
  };
}

function runWhatIfSimulation({ loadPercent = 0, ambientTemp = 30, bearingWear = 0 }) {
  // Physics-informed numerical thermal diffusion & fatigue surrogate
  const baseTemp = ambientTemp + 8;
  const loadHeat = (loadPercent / 100) * 28;
  const wearHeat = (bearingWear / 100) * 34;
  const predictedSteadyTemp = baseTemp + loadHeat + wearHeat;
  const predictedVib = 0.45 + (loadPercent / 100) * 1.4 + (bearingWear / 100) * 4.2;
  const iso = classifyISO10816(predictedVib);

  // Time to seizure / critical 75C threshold in minutes
  let minutesToCritical = null;
  if (predictedSteadyTemp > 70 || predictedVib > 4.5) {
    const excess = Math.max(predictedSteadyTemp - 65, (predictedVib - 3.5) * 12, 2);
    minutesToCritical = Math.max(3, Math.round(180 / excess));
  }

  const curve = [];
  for (let m = 0; m <= 30; m += 5) {
    const progress = 1 - Math.exp(-m / 12);
    curve.push({
      minute: `+${m}m`,
      temp: Number((34 + (predictedSteadyTemp - 34) * progress).toFixed(1)),
      vibration: Number((0.45 + (predictedVib - 0.45) * progress).toFixed(2))
    });
  }

  return {
    predictedSteadyTemp: Number(predictedSteadyTemp.toFixed(1)),
    predictedVibration: Number(predictedVib.toFixed(2)),
    projectedIsoZone: iso.zone,
    minutesToCritical,
    riskLevel: minutesToCritical ? (minutesToCritical < 20 ? 'CRITICAL' : 'ELEVATED') : 'NOMINAL',
    curve
  };
}

module.exports = {
  classifyISO10816,
  computeAnomalyScore,
  generateTelemetryTick,
  runWhatIfSimulation
};
