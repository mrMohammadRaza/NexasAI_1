// Industrial CAD Catalog: Materials, 15 Distinct Motor Templates, 16 Mechanical/IoT Equipment & Engineering Validators

export const PBR_MATERIALS = [
  { id: 'cast-iron', name: 'Cast Iron (Industrial)', color: '#334155', metalness: 0.78, roughness: 0.52, category: 'Ferrous' },
  { id: 'aluminum', name: 'Brushed Aluminum 6061', color: '#cbd5e1', metalness: 0.88, roughness: 0.26, category: 'Alloy' },
  { id: 'stainless-steel', name: 'Stainless Steel 316L', color: '#e2e8f0', metalness: 0.94, roughness: 0.18, category: 'Steel' },
  { id: 'machined-steel', name: 'Machined Carbon Steel', color: '#94a3b8', metalness: 0.92, roughness: 0.22, category: 'Steel' },
  { id: 'copper', name: 'Electrolytic Copper', color: '#b45309', metalness: 0.88, roughness: 0.24, category: 'Conductive' },
  { id: 'industrial-blue', name: 'ABB Industrial Blue Paint', color: '#0369a1', metalness: 0.35, roughness: 0.42, category: 'Coating' },
  { id: 'safety-orange', name: 'Safety Enamel Orange', color: '#c2410c', metalness: 0.3, roughness: 0.45, category: 'Coating' },
  { id: 'rubber', name: 'Neoprene Elastomer', color: '#1e293b', metalness: 0.05, roughness: 0.86, category: 'Polymer' }
];

export const MOTOR_LIBRARY = [
  // ── AC MOTORS (7) ──
  {
    id: 'ac-tefc-3ph',
    name: '3-Phase TEFC Induction Motor',
    category: 'AC Motors',
    frame: 'IEC 100L',
    description: 'Totally Enclosed Fan Cooled squirrel-cage motor with axial cast-iron cooling fins and B3 foot mount.',
    params: { housingLength: 220, housingDia: 180, finCount: 16, finThickness: 4, shaftDia: 28, shaftLength: 75, rotorDia: 112, fanDia: 150, fanBlades: 6, terminalW: 72, terminalH: 46, mountingStyle: 'foot', housingStyle: 'finned', hasGearhead: false, hasEncoderCap: false, materialId: 'cast-iron' },
    specs: { powerKw: 2.2, voltage: 415, frequencyHz: 50, ratedRpm: 1450, ratedCurrent: 4.5, poles: 4, efficiencyPct: 89.5, ipRating: 'IP55', coolingMethod: 'IC411 (TEFC)' }
  },
  {
    id: 'ac-1ph-cap',
    name: 'Single-Phase Capacitor-Start Motor',
    category: 'AC Motors',
    frame: 'IEC 80M',
    description: 'Compact single-phase AC motor with top-mounted dual capacitor housing and rolled steel shell.',
    params: { housingLength: 175, housingDia: 148, finCount: 10, finThickness: 3, shaftDia: 19, shaftLength: 55, rotorDia: 92, fanDia: 120, fanBlades: 5, terminalW: 85, terminalH: 54, mountingStyle: 'foot', housingStyle: 'finned', hasGearhead: false, hasEncoderCap: false, materialId: 'industrial-blue' },
    specs: { powerKw: 0.75, voltage: 230, frequencyHz: 50, ratedRpm: 1420, ratedCurrent: 4.8, poles: 4, efficiencyPct: 78.0, ipRating: 'IP44', coolingMethod: 'IC411 (TEFC)' }
  },
  {
    id: 'ac-squirrel-cage',
    name: 'Heavy-Duty Squirrel Cage Motor',
    category: 'AC Motors',
    frame: 'IEC 160M',
    description: 'High-inertia cast-iron frame with deep radial fins, eyebolt lifting lugs, and oversized DE bearing.',
    params: { housingLength: 290, housingDia: 240, finCount: 22, finThickness: 5, shaftDia: 42, shaftLength: 105, rotorDia: 150, fanDia: 195, fanBlades: 8, terminalW: 90, terminalH: 58, mountingStyle: 'foot', housingStyle: 'finned', hasGearhead: false, hasEncoderCap: false, materialId: 'cast-iron' },
    specs: { powerKw: 11.0, voltage: 415, frequencyHz: 50, ratedRpm: 1470, ratedCurrent: 20.5, poles: 4, efficiencyPct: 92.4, ipRating: 'IP55', coolingMethod: 'IC411 (TEFC)' }
  },
  {
    id: 'ac-tefc-alu',
    name: 'TEFC Extruded Aluminum Motor',
    category: 'AC Motors',
    frame: 'IEC 90S',
    description: 'Lightweight anodized aluminum extruded fin body for high thermal dissipation and cleanroom use.',
    params: { housingLength: 195, housingDia: 162, finCount: 18, finThickness: 3, shaftDia: 24, shaftLength: 65, rotorDia: 100, fanDia: 135, fanBlades: 6, terminalW: 66, terminalH: 42, mountingStyle: 'foot', housingStyle: 'finned', hasGearhead: false, hasEncoderCap: false, materialId: 'aluminum' },
    specs: { powerKw: 1.5, voltage: 415, frequencyHz: 50, ratedRpm: 2880, ratedCurrent: 3.1, poles: 2, efficiencyPct: 87.2, ipRating: 'IP55', coolingMethod: 'IC411 (TEFC)' }
  },
  {
    id: 'ac-odp',
    name: 'Open Drip-Proof (ODP) Motor',
    category: 'AC Motors',
    frame: 'NEMA 184T',
    description: 'Smooth ventilated cylindrical shell with louvered end-bell intake slots for dry indoor plants.',
    params: { housingLength: 215, housingDia: 175, finCount: 0, finThickness: 3, shaftDia: 28, shaftLength: 75, rotorDia: 110, fanDia: 140, fanBlades: 6, terminalW: 70, terminalH: 44, mountingStyle: 'foot', housingStyle: 'slotted', hasGearhead: false, hasEncoderCap: false, materialId: 'industrial-blue' },
    specs: { powerKw: 3.7, voltage: 460, frequencyHz: 60, ratedRpm: 1750, ratedCurrent: 6.2, poles: 4, efficiencyPct: 89.5, ipRating: 'IP23', coolingMethod: 'IC01 (ODP)' }
  },
  {
    id: 'ac-flange-b5',
    name: 'B5 Flange-Mounted Motor',
    category: 'AC Motors',
    frame: 'IEC 112M-B5',
    description: 'Precision machined front B5 bolt-flange for direct coupling to gearboxes and centrifugal pumps.',
    params: { housingLength: 230, housingDia: 185, finCount: 16, finThickness: 4, shaftDia: 28, shaftLength: 70, rotorDia: 115, fanDia: 152, fanBlades: 6, terminalW: 72, terminalH: 46, mountingStyle: 'flange', housingStyle: 'finned', hasGearhead: false, hasEncoderCap: false, materialId: 'cast-iron' },
    specs: { powerKw: 4.0, voltage: 415, frequencyHz: 50, ratedRpm: 1445, ratedCurrent: 7.9, poles: 4, efficiencyPct: 88.6, ipRating: 'IP55', coolingMethod: 'IC411 (TEFC)' }
  },
  {
    id: 'ac-foot-b3',
    name: 'B3 Foot-Mounted Process Motor',
    category: 'AC Motors',
    frame: 'IEC 132S-B3',
    description: 'Reinforced cast-iron B3 base feet with 4-bolt anchor pads for belt and conveyor drives.',
    params: { housingLength: 250, housingDia: 205, finCount: 18, finThickness: 4, shaftDia: 38, shaftLength: 85, rotorDia: 130, fanDia: 170, fanBlades: 7, terminalW: 80, terminalH: 50, mountingStyle: 'foot', housingStyle: 'finned', hasGearhead: false, hasEncoderCap: false, materialId: 'safety-orange' },
    specs: { powerKw: 5.5, voltage: 415, frequencyHz: 50, ratedRpm: 1460, ratedCurrent: 10.6, poles: 4, efficiencyPct: 90.2, ipRating: 'IP55', coolingMethod: 'IC411 (TEFC)' }
  },

  // ── DC MOTORS (3) ──
  {
    id: 'dc-brushed',
    name: 'Brushed Industrial DC Motor',
    category: 'DC Motors',
    frame: 'IEC DC-100',
    description: 'Smooth cylindrical DC frame with rear commutator brush-access inspection ports.',
    params: { housingLength: 210, housingDia: 156, finCount: 0, finThickness: 3, shaftDia: 24, shaftLength: 68, rotorDia: 96, fanDia: 115, fanBlades: 4, terminalW: 62, terminalH: 38, mountingStyle: 'foot', housingStyle: 'smooth', hasGearhead: false, hasEncoderCap: false, materialId: 'machined-steel' },
    specs: { powerKw: 1.8, voltage: 180, frequencyHz: 0, ratedRpm: 1750, ratedCurrent: 11.2, poles: 2, efficiencyPct: 84.0, ipRating: 'IP44', coolingMethod: 'IC410 (Surface)' }
  },
  {
    id: 'dc-bldc',
    name: 'Brushless DC (BLDC) Drive Motor',
    category: 'DC Motors',
    frame: 'BLDC-90',
    description: 'Compact high-efficiency permanent-magnet BLDC motor with integrated Hall sensor end-cap.',
    params: { housingLength: 155, housingDia: 130, finCount: 12, finThickness: 3, shaftDia: 19, shaftLength: 52, rotorDia: 82, fanDia: 0, fanBlades: 0, terminalW: 48, terminalH: 30, mountingStyle: 'flange', housingStyle: 'finned', hasGearhead: false, hasEncoderCap: true, materialId: 'aluminum' },
    specs: { powerKw: 1.2, voltage: 48, frequencyHz: 0, ratedRpm: 3000, ratedCurrent: 27.0, poles: 8, efficiencyPct: 93.0, ipRating: 'IP65', coolingMethod: 'IC410 (Natural)' }
  },
  {
    id: 'dc-pmdc-12v',
    name: '12V PMDC Testbed Motor',
    category: 'DC Motors',
    frame: 'CIH-12V-RIG',
    description: 'Physical CIH 4.0 hackathon testbed motor coupled with inertial flywheel and ESP32 sensor mount.',
    params: { housingLength: 140, housingDia: 110, finCount: 0, finThickness: 2, shaftDia: 14, shaftLength: 55, rotorDia: 70, fanDia: 0, fanBlades: 0, terminalW: 40, terminalH: 26, mountingStyle: 'foot', housingStyle: 'smooth', hasGearhead: false, hasEncoderCap: false, materialId: 'stainless-steel' },
    specs: { powerKw: 0.08, voltage: 12, frequencyHz: 0, ratedRpm: 1450, ratedCurrent: 0.35, poles: 2, efficiencyPct: 79.0, ipRating: 'IP40', coolingMethod: 'IC00 (Free Air)' }
  },

  // ── SPECIAL MOTORS (5) ──
  {
    id: 'special-servo',
    name: 'Industrial AC Servo Motor',
    category: 'Special Motors',
    frame: '130ST-M100',
    description: 'Square-flange precision servo with rear 2500-PPR optical encoder cap and military-spec aviation connectors.',
    params: { housingLength: 195, housingDia: 130, finCount: 0, finThickness: 3, shaftDia: 22, shaftLength: 58, rotorDia: 84, fanDia: 0, fanBlades: 0, terminalW: 44, terminalH: 32, mountingStyle: 'flange', housingStyle: 'square', hasGearhead: false, hasEncoderCap: true, materialId: 'cast-iron' },
    specs: { powerKw: 1.5, voltage: 220, frequencyHz: 50, ratedRpm: 2500, ratedCurrent: 6.0, poles: 8, efficiencyPct: 94.0, ipRating: 'IP65', coolingMethod: 'IC410 (Natural)' }
  },
  {
    id: 'special-stepper',
    name: 'NEMA 34 High-Torque Stepper',
    category: 'Special Motors',
    frame: 'NEMA-34',
    description: 'Stacked laminated square stator body with exposed corner tie-rods for CNC and robotic axes.',
    params: { housingLength: 150, housingDia: 115, finCount: 0, finThickness: 2, shaftDia: 14, shaftLength: 45, rotorDia: 72, fanDia: 0, fanBlades: 0, terminalW: 36, terminalH: 24, mountingStyle: 'flange', housingStyle: 'square', hasGearhead: false, hasEncoderCap: true, materialId: 'machined-steel' },
    specs: { powerKw: 0.45, voltage: 48, frequencyHz: 0, ratedRpm: 600, ratedCurrent: 5.5, poles: 50, efficiencyPct: 82.0, ipRating: 'IP54', coolingMethod: 'IC410 (Natural)' }
  },
  {
    id: 'special-sync',
    name: 'Permanent Magnet Synchronous Motor',
    category: 'Special Motors',
    frame: 'IE4-132M',
    description: 'Ultra-premium IE4 synchronous motor with deep cooling ribs and zero-slip rotor dynamics.',
    params: { housingLength: 265, housingDia: 200, finCount: 20, finThickness: 4, shaftDia: 38, shaftLength: 82, rotorDia: 126, fanDia: 165, fanBlades: 7, terminalW: 78, terminalH: 48, mountingStyle: 'foot', housingStyle: 'finned', hasGearhead: false, hasEncoderCap: true, materialId: 'industrial-blue' },
    specs: { powerKw: 7.5, voltage: 415, frequencyHz: 50, ratedRpm: 1500, ratedCurrent: 12.8, poles: 4, efficiencyPct: 95.1, ipRating: 'IP55', coolingMethod: 'IC411 (TEFC)' }
  },
  {
    id: 'special-gear',
    name: 'Helical Inline Gear Motor',
    category: 'Special Motors',
    frame: 'R47-90L',
    description: 'Integrated coaxial helical reduction gearbox bolted directly to the motor drive-end flange.',
    params: { housingLength: 205, housingDia: 165, finCount: 14, finThickness: 4, shaftDia: 30, shaftLength: 75, rotorDia: 102, fanDia: 138, fanBlades: 6, terminalW: 68, terminalH: 44, mountingStyle: 'foot', housingStyle: 'finned', hasGearhead: true, hasEncoderCap: false, materialId: 'cast-iron' },
    specs: { powerKw: 1.5, voltage: 415, frequencyHz: 50, ratedRpm: 145, ratedCurrent: 3.4, poles: 4, efficiencyPct: 86.5, ipRating: 'IP55', coolingMethod: 'IC411 (TEFC)' }
  },
  {
    id: 'special-hightorque',
    name: 'Direct-Drive High-Torque Motor',
    category: 'Special Motors',
    frame: 'DD-220',
    description: 'Large-diameter, short-axial-length pancake topology engineered for direct-drive extruders and mixers.',
    params: { housingLength: 145, housingDia: 245, finCount: 24, finThickness: 4, shaftDia: 48, shaftLength: 85, rotorDia: 165, fanDia: 200, fanBlades: 8, terminalW: 82, terminalH: 46, mountingStyle: 'flange', housingStyle: 'finned', hasGearhead: false, hasEncoderCap: true, materialId: 'cast-iron' },
    specs: { powerKw: 9.2, voltage: 415, frequencyHz: 50, ratedRpm: 450, ratedCurrent: 17.5, poles: 12, efficiencyPct: 91.8, ipRating: 'IP54', coolingMethod: 'IC411 (TEFC)' }
  }
];

export const EQUIPMENT_LIBRARY = [
  // Mechanical Equipment
  { id: 'gearbox-helical', name: 'Helical Reduction Gearbox', category: 'mechanical', shape: 'gearbox', dimensionsMm: '220 × 190 × 195', material: 'Cast Iron', shaftDiaMm: 28, compatibleWith: ['motor-core', 'coupling-jaw'], specs: 'Ratio 10:1, Max Torque 420 Nm' },
  { id: 'pump-centrifugal', name: 'Centrifugal Process Pump', category: 'mechanical', shape: 'pump', dimensionsMm: '240 × 210 × 230', material: 'Stainless Steel 316L', shaftDiaMm: 28, compatibleWith: ['coupling-jaw', 'gearbox-helical'], specs: 'Flow 45 m³/h, Head 32 m' },
  { id: 'coupling-jaw', name: 'Flexible Jaw Coupling', category: 'mechanical', shape: 'coupling', dimensionsMm: '95 × 80 × 80', material: 'Steel + Polyurethane Spider', shaftDiaMm: 28, compatibleWith: ['motor-core', 'gearbox-helical', 'pump-centrifugal'], specs: 'Bore 28mm, Max 4500 RPM' },
  { id: 'bearing-pillow', name: 'Pillow-Block Bearing Unit', category: 'mechanical', shape: 'bearing', dimensionsMm: '140 × 70 × 90', material: 'Cast Iron + 6206 Steel', shaftDiaMm: 28, compatibleWith: ['shaft-drive', 'conveyor-drive'], specs: 'Dynamic Load 19.5 kN' },
  { id: 'shaft-drive', name: 'Precision Drive Shaft', category: 'mechanical', shape: 'shaft', dimensionsMm: '220 × 28 × 28', material: 'Machined Carbon Steel', shaftDiaMm: 28, compatibleWith: ['coupling-jaw', 'bearing-pillow'], specs: 'Keyway DIN 6885' },
  { id: 'blower-centrifugal', name: 'Industrial Centrifugal Blower', category: 'mechanical', shape: 'blower', dimensionsMm: '260 × 240 × 260', material: 'Painted Steel', shaftDiaMm: 28, compatibleWith: ['coupling-jaw', 'motor-core'], specs: 'Airflow 1800 CFM' },
  { id: 'compressor-rotary', name: 'Rotary Screw Compressor', category: 'mechanical', shape: 'compressor', dimensionsMm: '280 × 220 × 210', material: 'Cast Iron', shaftDiaMm: 38, compatibleWith: ['coupling-jaw', 'motor-core'], specs: '8.5 bar, 1.2 m³/min' },
  { id: 'conveyor-drive', name: 'Belt Conveyor Head Roller', category: 'mechanical', shape: 'conveyor', dimensionsMm: '320 × 180 × 120', material: 'Vulcanized Steel', shaftDiaMm: 28, compatibleWith: ['gearbox-helical', 'coupling-jaw'], specs: 'Belt Speed 1.4 m/s' },
  { id: 'base-steel', name: 'Steel Mounting Baseplate', category: 'mechanical', shape: 'baseplate', dimensionsMm: '780 × 380 × 30', material: 'Structural Steel', shaftDiaMm: 0, compatibleWith: ['motor-core', 'pump-centrifugal', 'gearbox-helical'], specs: 'Vibration-Damped Channel Frame' },
  { id: 'guard-safety', name: 'Coupling Safety Guard', category: 'mechanical', shape: 'guard', dimensionsMm: '140 × 130 × 130', material: 'Safety Orange Steel Mesh', shaftDiaMm: 0, compatibleWith: ['coupling-jaw'], specs: 'ISO 14120 Compliant' },

  // IoT Equipment
  { id: 'sensor-mpu6050', name: 'MPU6050 6-DOF Vibration Node', category: 'iot', shape: 'sensor-vib', dimensionsMm: '21 × 16 × 3', material: 'PCB + Aluminum Bracket', shaftDiaMm: 0, compatibleWith: ['DRIVE_END_BEARING', 'NON_DRIVE_BEARING'], specs: '1 kHz I2C Sampling, Kurtosis/RMS' },
  { id: 'sensor-ds18b20', name: 'DS18B20 Waterproof Temp Probe', category: 'iot', shape: 'sensor-temp', dimensionsMm: '50 × 6 × 6', material: 'Stainless Steel Probe', shaftDiaMm: 0, compatibleWith: ['STATOR_WINDING', 'DRIVE_END_BEARING'], specs: '-55°C to +125°C, 1-Wire' },
  { id: 'sensor-acs712', name: 'ACS712 Hall-Effect Current Sensor', category: 'iot', shape: 'sensor-curr', dimensionsMm: '31 × 13 × 12', material: 'FR4 PCB', shaftDiaMm: 0, compatibleWith: ['TERMINAL_BOX'], specs: '5A / 20A Isolated Hall-Effect' },
  { id: 'sensor-tach', name: 'IR Optical Tachometer', category: 'iot', shape: 'sensor-rpm', dimensionsMm: '32 × 14 × 10', material: 'ABS + IR Optocoupler', shaftDiaMm: 0, compatibleWith: ['ROTOR_SHAFT'], specs: 'Hardware Interrupt GPIO 18' },
  { id: 'sensor-pressure', name: 'Analog Pressure Transducer', category: 'iot', shape: 'sensor-press', dimensionsMm: '48 × 24 × 24', material: 'Stainless Steel', shaftDiaMm: 0, compatibleWith: ['pump-centrifugal', 'compressor-rotary'], specs: '0–1.2 MPa, 0.5–4.5V' },
  { id: 'iot-esp32', name: 'ESP32 Edge Gateway & Relay', category: 'iot', shape: 'esp32', dimensionsMm: '65 × 40 × 22', material: 'Polycarbonate IP65 Box', shaftDiaMm: 0, compatibleWith: ['TERMINAL_BOX'], specs: 'Dual-Core 240MHz FreeRTOS + <10ms Relay' }
];

export function validateMotorParams(params) {
  const warnings = [];
  if (params.rotorDia >= params.housingDia - 24) {
    warnings.push({ level: 'error', msg: `Rotor diameter (${params.rotorDia}mm) leaves insufficient stator wall clearance (<12mm) inside ${params.housingDia}mm housing.` });
  }
  if (params.shaftDia >= params.rotorDia * 0.55) {
    warnings.push({ level: 'error', msg: `Shaft diameter (${params.shaftDia}mm) exceeds 55% of rotor core diameter (${params.rotorDia}mm).` });
  }
  if (params.fanDia > params.housingDia) {
    warnings.push({ level: 'warning', msg: `Cooling fan (${params.fanDia}mm) exceeds housing diameter (${params.housingDia}mm) — cowl interference.` });
  }
  if (params.housingLength < 100) {
    warnings.push({ level: 'warning', msg: 'Housing length under 100mm may constrain bearing & winding stack.' });
  }
  return warnings;
}

export function validateAssembly(assembly = [], motorParams = {}) {
  const issues = [];
  const hasMotor = assembly.some((a) => a.category === 'motor');
  const hasCoupling = assembly.some((a) => a.equipmentId === 'coupling-jaw');
  const drivenItems = assembly.filter((a) => ['pump-centrifugal', 'gearbox-helical', 'blower-centrifugal', 'compressor-rotary'].includes(a.equipmentId));
  const hasBase = assembly.some((a) => a.equipmentId === 'base-steel');

  if (!hasMotor) {
    issues.push({ level: 'warning', msg: 'No drive motor present in assembly.' });
  }
  if (hasMotor && drivenItems.length > 0 && !hasCoupling) {
    issues.push({ level: 'error', msg: 'Direct motor-to-load connection detected without a Flexible Coupling. Add a Flexible Jaw Coupling.' });
  }
  if (!hasBase && assembly.length > 1) {
    issues.push({ level: 'warning', msg: 'No Steel Mounting Baseplate added for structural alignment.' });
  }

  // Shaft diameter compatibility check
  const motorShaft = Number(motorParams.shaftDia) || 28;
  assembly.forEach((item) => {
    if (item.shaftDiaMm && item.shaftDiaMm > 0 && Math.abs(item.shaftDiaMm - motorShaft) > 2) {
      issues.push({
        level: 'error',
        msg: `Shaft mismatch: ${item.name} bore (${item.shaftDiaMm}mm) is incompatible with Motor shaft (${motorShaft}mm).`
      });
    }
  });

  // Simple AABB spatial overlap check between non-base, non-sensor items
  const solids = assembly.filter((a) => a.equipmentId !== 'base-steel' && a.category !== 'iot');
  for (let i = 0; i < solids.length; i++) {
    for (let j = i + 1; j < solids.length; j++) {
      const dx = Math.abs(solids[i].x - solids[j].x);
      const dz = Math.abs((solids[i].z || 0) - (solids[j].z || 0));
      if (dx < 0.45 && dz < 0.45) {
        issues.push({
          level: 'warning',
          msg: `Spatial interference detected between "${solids[i].name}" and "${solids[j].name}" (offset < 0.45m).`
        });
      }
    }
  }

  return issues;
}
