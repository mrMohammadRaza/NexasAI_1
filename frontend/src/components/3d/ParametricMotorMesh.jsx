import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { PBR_MATERIALS } from '../../data/cadCatalog';

function heatToColor(heat = 0.1) {
  if (heat >= 0.78) return new THREE.Color('#ef4444');
  if (heat >= 0.52) return new THREE.Color('#f97316');
  if (heat >= 0.30) return new THREE.Color('#eab308');
  return new THREE.Color('#10b981');
}

export default function ParametricMotorMesh({
  params = {},
  telemetry = null,
  selectedComponent = null,
  onSelectComponent = null,
  viewMode = 'normal', // 'normal' | 'exploded' | 'cutaway' | 'wireframe'
  isolatedComponent = null,
  showMeasure = false,
  customMaterial = null
}) {
  const shaftRef = useRef();
  const fanRef = useRef();

  // Convert mm to Three.js scene units (100mm = 1.0 unit)
  const L = (Number(params.housingLength) || 220) / 100;
  const R = (Number(params.housingDia) || 180) / 200;
  const finCount = Number(params.finCount ?? 16);
  const finT = (Number(params.finThickness) || 4) / 100;
  const shaftR = (Number(params.shaftDia) || 28) / 200;
  const shaftL = (Number(params.shaftLength) || 75) / 100;
  const rotorR = Math.min(R * 0.82, (Number(params.rotorDia) || 112) / 200);
  const fanR = (Number(params.fanDia) || 0) / 200;
  const fanBlades = Number(params.fanBlades ?? 6);
  const termW = (Number(params.terminalW) || 72) / 100;
  const termH = (Number(params.terminalH) || 46) / 100;

  const mountingStyle = params.mountingStyle || 'foot';
  const housingStyle = params.housingStyle || 'finned';
  const hasGearhead = Boolean(params.hasGearhead);
  const hasEncoderCap = Boolean(params.hasEncoderCap);

  const matPreset = useMemo(() => {
    if (customMaterial) return customMaterial;
    return PBR_MATERIALS.find((m) => m.id === params.materialId) || PBR_MATERIALS[0];
  }, [params.materialId, customMaterial]);

  const isExploded = viewMode === 'exploded';
  const isCutaway = viewMode === 'cutaway';
  const isWireframe = viewMode === 'wireframe';
  const exp = isExploded ? 0.55 : 0;

  const heat = telemetry?.componentHeat || null;
  const rpm = telemetry ? (telemetry.rpm ?? 0) : 1450;

  useFrame((_, delta) => {
    const rad = (rpm / 60) * Math.PI * 2 * 0.085;
    if (shaftRef.current) shaftRef.current.rotation.x += rad * delta;
    if (fanRef.current) fanRef.current.rotation.x += rad * delta;
  });

  const visible = (id) => !isolatedComponent || isolatedComponent === id;
  const selEmissive = (id, fallbackHeat = 0) => {
    if (selectedComponent === id) return { color: '#22d3ee', intensity: 0.6 };
    if (heat && fallbackHeat > 0.28) return { color: heatToColor(fallbackHeat), intensity: fallbackHeat * 1.1 };
    return { color: '#000000', intensity: 0 };
  };

  const housingEm = selEmissive('MOTOR_HOUSING', heat?.stator ?? 0);
  const statorEm = selEmissive('STATOR_WINDING', heat?.stator ?? 0);
  const deEm = selEmissive('DRIVE_END_BEARING', heat?.driveBearing ?? 0);
  const ndeEm = selEmissive('NON_DRIVE_BEARING', heat?.nonDriveBearing ?? 0);
  const rotorEm = selEmissive('ROTOR_SHAFT', heat?.rotor ?? 0);
  const termEm = selEmissive('TERMINAL_BOX', 0);

  const gearOffset = hasGearhead ? 0.62 : 0;

  return (
    <group>
      {/* 1. MOTOR HOUSING / BODY */}
      {visible('MOTOR_HOUSING') && (
        <group
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('MOTOR_HOUSING');
          }}
        >
          {housingStyle === 'square' ? (
            <mesh castShadow receiveShadow>
              <boxGeometry args={[L, R * 1.85, R * 1.85]} />
              <meshPhysicalMaterial
                color={matPreset.color}
                metalness={matPreset.metalness}
                roughness={matPreset.roughness}
                emissive={housingEm.color}
                emissiveIntensity={housingEm.intensity}
                transparent={isCutaway}
                opacity={isCutaway ? 0.25 : 1}
                wireframe={isWireframe}
              />
            </mesh>
          ) : (
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
              <cylinderGeometry args={[R, R, L, 40]} />
              <meshPhysicalMaterial
                color={matPreset.color}
                metalness={matPreset.metalness}
                roughness={matPreset.roughness}
                emissive={housingEm.color}
                emissiveIntensity={housingEm.intensity}
                transparent={isCutaway}
                opacity={isCutaway ? 0.24 : 1}
                wireframe={isWireframe}
              />
            </mesh>
          )}

          {/* Axial Cooling Fins */}
          {housingStyle === 'finned' &&
            finCount > 0 &&
            Array.from({ length: finCount }).map((_, idx) => {
              const angle = (idx / finCount) * Math.PI * 2;
              return (
                <mesh
                  key={idx}
                  position={[0, Math.sin(angle) * (R + 0.03), Math.cos(angle) * (R + 0.03)]}
                  rotation={[angle, 0, 0]}
                >
                  <boxGeometry args={[L * 0.88, finT, 0.09]} />
                  <meshStandardMaterial
                    color={matPreset.color}
                    metalness={matPreset.metalness}
                    roughness={matPreset.roughness}
                    transparent={isCutaway}
                    opacity={isCutaway ? 0.18 : 1}
                    wireframe={isWireframe}
                  />
                </mesh>
              );
            })}

          {/* ODP Ventilation Slots */}
          {housingStyle === 'slotted' &&
            [-0.4, 0, 0.4].map((xOff, i) => (
              <mesh key={i} position={[xOff * L * 0.5, R * 0.65, 0]} rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[R * 0.42, R * 0.42, 0.12, 24]} />
                <meshStandardMaterial color="#0f172a" metalness={0.5} roughness={0.6} wireframe={isWireframe} />
              </mesh>
            ))}

          {/* Mounting Feet (B3) */}
          {mountingStyle === 'foot' && (
            <group position={[0, -R - 0.08, 0]}>
              {[-R * 0.72, R * 0.72].map((zOff, i) => (
                <group key={i} position={[0, 0, zOff]}>
                  <mesh castShadow receiveShadow>
                    <boxGeometry args={[L * 0.78, 0.12, 0.26]} />
                    <meshStandardMaterial color={matPreset.color} metalness={0.8} roughness={0.4} wireframe={isWireframe} />
                  </mesh>
                  {[-L * 0.3, L * 0.3].map((xBolt, b) => (
                    <mesh key={b} position={[xBolt, 0.08, 0]}>
                      <cylinderGeometry args={[0.04, 0.04, 0.06, 6]} />
                      <meshStandardMaterial color="#94a3b8" metalness={0.9} roughness={0.2} />
                    </mesh>
                  ))}
                </group>
              ))}
            </group>
          )}

          {/* B5 Front Mounting Flange */}
          {mountingStyle === 'flange' && (
            <group position={[L / 2 + 0.06 + exp * 0.3, 0, 0]}>
              <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[R * 1.25, R * 1.25, 0.09, 36]} />
                <meshStandardMaterial color="#94a3b8" metalness={0.88} roughness={0.25} wireframe={isWireframe} />
              </mesh>
              {Array.from({ length: 8 }).map((_, i) => {
                const a = (i / 8) * Math.PI * 2;
                return (
                  <mesh key={i} position={[0.05, Math.sin(a) * R * 1.08, Math.cos(a) * R * 1.08]} rotation={[0, 0, Math.PI / 2]}>
                    <cylinderGeometry args={[0.03, 0.03, 0.05, 6]} />
                    <meshStandardMaterial color="#e2e8f0" metalness={0.95} roughness={0.15} />
                  </mesh>
                );
              })}
            </group>
          )}
        </group>
      )}

      {/* 2. INTERNAL STATOR CORE & COPPER WINDINGS */}
      {visible('STATOR_WINDING') && (
        <group
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('STATOR_WINDING');
          }}
        >
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[R * 0.88, R * 0.88, L * 0.78, 32, 1, true]} />
            <meshStandardMaterial
              color="#475569"
              metalness={0.85}
              roughness={0.35}
              emissive={statorEm.color}
              emissiveIntensity={statorEm.intensity}
              side={THREE.DoubleSide}
              wireframe={isWireframe}
            />
          </mesh>
          {/* Copper End-Turn Windings */}
          {[-L * 0.4, L * 0.4].map((xPos, i) => (
            <mesh key={i} position={[xPos, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
              <torusGeometry args={[rotorR * 1.12, 0.08, 12, 32]} />
              <meshStandardMaterial
                color="#b45309"
                metalness={0.88}
                roughness={0.22}
                emissive={statorEm.color}
                emissiveIntensity={statorEm.intensity * 0.8}
                wireframe={isWireframe}
              />
            </mesh>
          ))}
        </group>
      )}

      {/* 3. DRIVE-END BEARING (FRONT) */}
      {visible('DRIVE_END_BEARING') && (
        <group
          position={[L / 2 + 0.14 + exp * 0.8, 0, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('DRIVE_END_BEARING');
          }}
        >
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[R * 0.56, R * 0.64, 0.24, 32]} />
            <meshStandardMaterial
              color="#64748b"
              metalness={0.85}
              roughness={0.25}
              emissive={deEm.color}
              emissiveIntensity={deEm.intensity}
              transparent={isCutaway}
              opacity={isCutaway ? 0.5 : 1}
              wireframe={isWireframe}
            />
          </mesh>
          {/* Internal Bearing Race & Balls */}
          <mesh rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[shaftR + 0.09, 0.045, 12, 24]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.95} roughness={0.12} emissive={deEm.color} emissiveIntensity={deEm.intensity} />
          </mesh>
        </group>
      )}

      {/* 4. NON-DRIVE-END BEARING (REAR) */}
      {visible('NON_DRIVE_BEARING') && (
        <group
          position={[-L / 2 - 0.14 - exp * 0.8, 0, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('NON_DRIVE_BEARING');
          }}
        >
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[R * 0.62, R * 0.54, 0.24, 32]} />
            <meshStandardMaterial
              color="#64748b"
              metalness={0.85}
              roughness={0.25}
              emissive={ndeEm.color}
              emissiveIntensity={ndeEm.intensity}
              wireframe={isWireframe}
            />
          </mesh>
        </group>
      )}

      {/* 5. ROTOR CORE + MACHINED SHAFT + KEYWAY */}
      {visible('ROTOR_SHAFT') && (
        <group
          ref={shaftRef}
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('ROTOR_SHAFT');
          }}
        >
          {/* Laminated Rotor Core */}
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[rotorR, rotorR, L * 0.72, 28]} />
            <meshStandardMaterial
              color="#94a3b8"
              metalness={0.9}
              roughness={0.24}
              emissive={rotorEm.color}
              emissiveIntensity={rotorEm.intensity}
              wireframe={isWireframe}
            />
          </mesh>
          {/* Main Drive Shaft */}
          <mesh position={[L / 2 + shaftL / 2 + gearOffset + exp * 1.1, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[shaftR, shaftR, shaftL + 0.35, 24]} />
            <meshStandardMaterial
              color="#e2e8f0"
              metalness={0.95}
              roughness={0.14}
              emissive={rotorEm.color}
              emissiveIntensity={rotorEm.intensity}
              wireframe={isWireframe}
            />
          </mesh>
          {/* Shaft Keyway */}
          <mesh position={[L / 2 + shaftL * 0.65 + gearOffset + exp * 1.1, shaftR, 0]}>
            <boxGeometry args={[shaftL * 0.55, 0.04, 0.05]} />
            <meshStandardMaterial color="#38bdf8" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
      )}

      {/* 6. OPTIONAL COAXIAL HELICAL GEARHEAD */}
      {hasGearhead && visible('GEARHEAD') && (
        <group
          position={[L / 2 + 0.42 + exp * 0.9, 0, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('GEARHEAD');
          }}
        >
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[R * 0.85, R * 0.72, 0.55, 24]} />
            <meshStandardMaterial color="#1e293b" metalness={0.8} roughness={0.38} wireframe={isWireframe} />
          </mesh>
        </group>
      )}

      {/* 7. COOLING FAN + COWL OR ENCODER CAP */}
      {fanR > 0 && visible('COOLING_FAN') && (
        <group
          position={[-L / 2 - 0.32 - exp * 1.25, 0, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('COOLING_FAN');
          }}
        >
          <group ref={fanRef}>
            {Array.from({ length: fanBlades }).map((_, b) => (
              <mesh key={b} rotation={[(b * Math.PI) / (fanBlades / 2), 0, 0]}>
                <boxGeometry args={[0.05, fanR * 1.75, 0.1]} />
                <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.3} wireframe={isWireframe} />
              </mesh>
            ))}
          </group>
          {/* Fan Shroud Cover */}
          <mesh position={[-0.08, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[R * 0.96, R * 0.9, 0.34, 32, 1, true]} />
            <meshStandardMaterial
              color={matPreset.color}
              metalness={matPreset.metalness}
              roughness={matPreset.roughness}
              transparent
              opacity={isCutaway ? 0.2 : 0.85}
              side={THREE.DoubleSide}
              wireframe={isWireframe}
            />
          </mesh>
        </group>
      )}

      {hasEncoderCap && visible('ENCODER_CAP') && (
        <mesh
          position={[-L / 2 - 0.35 - exp * 1.1, 0, 0]}
          rotation={[0, 0, Math.PI / 2]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('ENCODER_CAP');
          }}
        >
          <cylinderGeometry args={[R * 0.6, R * 0.65, 0.35, 24]} />
          <meshStandardMaterial color="#0f172a" metalness={0.7} roughness={0.3} wireframe={isWireframe} />
        </mesh>
      )}

      {/* 8. TERMINAL BOX + CABLE GLANDS */}
      {visible('TERMINAL_BOX') && (
        <group
          position={[0.05, R + termH / 2 + exp * 0.45, 0.12]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('TERMINAL_BOX');
          }}
        >
          <mesh castShadow>
            <boxGeometry args={[termW, termH, termW * 0.9]} />
            <meshStandardMaterial
              color={matPreset.color}
              metalness={matPreset.metalness}
              roughness={matPreset.roughness}
              emissive={termEm.color}
              emissiveIntensity={termEm.intensity}
              wireframe={isWireframe}
            />
          </mesh>
          {/* Brass/Nylon Cable Gland */}
          <mesh position={[termW / 2 + 0.06, -0.05, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.055, 0.055, 0.12, 16]} />
            <meshStandardMaterial color="#22d3ee" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
      )}

      {/* 9. MEASUREMENT BOUNDING GUIDES */}
      {showMeasure && (
        <group>
          <Html position={[0, R + termH + 0.35, 0]} center>
            <div className="glass-pill rounded-lg px-2.5 py-1 text-[10px] font-mono text-cyan-300 whitespace-nowrap">
              L: {Math.round(L * 100)}mm × Ø{Math.round(R * 200)}mm | Shaft Ø{Math.round(shaftR * 200)}mm
            </div>
          </Html>
        </group>
      )}
    </group>
  );
}
