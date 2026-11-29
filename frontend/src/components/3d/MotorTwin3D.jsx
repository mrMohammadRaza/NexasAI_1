import React, { useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Html, ContactShadows, Grid, Sparkles } from '@react-three/drei';
import * as THREE from 'three';

function heatToColor(heat = 0.1) {
  if (heat >= 0.78) return new THREE.Color('#ef4444');
  if (heat >= 0.52) return new THREE.Color('#f97316');
  if (heat >= 0.30) return new THREE.Color('#eab308');
  return new THREE.Color('#10b981');
}

function VibrationWaveRing({ position, color, intensity }) {
  const ringRef = useRef();
  useFrame(({ clock }) => {
    if (!ringRef.current) return;
    const t = (clock.elapsedTime * (1.5 + intensity * 2)) % 1;
    const scale = 1 + t * (0.6 + intensity * 0.9);
    ringRef.current.scale.set(scale, scale, 1);
    ringRef.current.material.opacity = (1 - t) * (intensity > 0.35 ? 0.75 : 0.2);
  });

  return (
    <mesh ref={ringRef} position={position} rotation={[0, Math.PI / 2, 0]}>
      <ringGeometry args={[0.56, 0.62, 40]} />
      <meshBasicMaterial color={color} transparent opacity={0.4} side={THREE.DoubleSide} />
    </mesh>
  );
}

function AdvancedMotorAssembly({ telemetry, onSelectComponent, xrayMode, exploded }) {
  const shaftRef = useRef();
  const fanRef = useRef();
  const driveBearingRef = useRef();
  const statorGlowRef = useRef();
  const motorGroupRef = useRef();
  const fluxRingRef = useRef();

  const rpm = telemetry?.rpm ?? 1450;
  const vib = telemetry?.vibrationRms ?? 0.4;
  const heat = telemetry?.componentHeat || {
    driveBearing: 0.12,
    nonDriveBearing: 0.1,
    stator: 0.18,
    rotor: 0.14
  };

  const exp = exploded ? 0.65 : 0;

  useFrame((state, delta) => {
    const radPerSec = (rpm / 60) * Math.PI * 2 * 0.09;
    if (shaftRef.current) shaftRef.current.rotation.x += radPerSec * delta;
    if (fanRef.current) fanRef.current.rotation.x += radPerSec * delta;
    if (fluxRingRef.current) fluxRingRef.current.rotation.x -= radPerSec * 0.35 * delta;

    if (motorGroupRef.current) {
      const jitter = vib > 1.8 ? vib / 160 : 0;
      motorGroupRef.current.position.y = 0.25 + Math.sin(state.clock.elapsedTime * 55) * jitter;
      motorGroupRef.current.position.z = Math.cos(state.clock.elapsedTime * 48) * jitter;
    }

    if (driveBearingRef.current && heat.driveBearing > 0.55) {
      const pulse = 0.65 + Math.sin(state.clock.elapsedTime * 9) * 0.45;
      driveBearingRef.current.material.emissiveIntensity = pulse * 1.6;
    }

    if (statorGlowRef.current) {
      statorGlowRef.current.material.opacity = xrayMode ? 0.32 : 0.14;
    }
  });

  const driveColor = heatToColor(heat.driveBearing);
  const nonDriveColor = heatToColor(heat.nonDriveBearing);
  const statorColor = heatToColor(heat.stator);
  const rotorColor = heatToColor(heat.rotor);

  return (
    <group ref={motorGroupRef} position={[0, 0.25, 0]}>
      {/* Heavy Machined Mounting Base + Anchor Bolts */}
      <mesh position={[0, -1.12, 0]} castShadow receiveShadow>
        <boxGeometry args={[3.7, 0.2, 2.3]} />
        <meshStandardMaterial color="#0f172a" metalness={0.85} roughness={0.28} />
      </mesh>
      {[
        [-1.55, -0.98, -0.9],
        [1.55, -0.98, -0.9],
        [-1.55, -0.98, 0.9],
        [1.55, -0.98, 0.9]
      ].map((pos, i) => (
        <mesh key={i} position={pos}>
          <cylinderGeometry args={[0.08, 0.08, 0.12, 6]} />
          <meshStandardMaterial color="#38bdf8" metalness={0.9} roughness={0.2} />
        </mesh>
      ))}

      {/* Internal Copper Rotor Core (Visible in X-Ray / Exploded Mode) */}
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.58, 0.58, 1.85, 32]} />
        <meshStandardMaterial
          color="#b45309"
          emissive={rotorColor}
          emissiveIntensity={heat.rotor * 0.9}
          metalness={0.85}
          roughness={0.22}
        />
      </mesh>

      {/* Main Stator Casing */}
      <mesh
        rotation={[0, 0, Math.PI / 2]}
        castShadow
        onClick={(e) => {
          e.stopPropagation();
          onSelectComponent?.('STATOR_WINDING');
        }}
      >
        <cylinderGeometry args={[0.94, 0.94, 2.15, 36]} />
        <meshPhysicalMaterial
          color="#1e293b"
          emissive={statorColor}
          emissiveIntensity={heat.stator > 0.45 ? 0.75 : 0.15}
          metalness={0.75}
          roughness={0.25}
          transparent={xrayMode}
          opacity={xrayMode ? 0.35 : 1}
        />
      </mesh>

      {/* Holographic Digital Twin Wireframe Shell */}
      <mesh ref={statorGlowRef} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[1.02, 1.02, 2.22, 24, 4, true]} />
        <meshBasicMaterial color="#06b6d4" wireframe transparent opacity={0.14} />
      </mesh>

      {/* Precision Cooling Fins */}
      {Array.from({ length: 14 }).map((_, idx) => {
        const angle = (idx / 14) * Math.PI * 2;
        return (
          <mesh
            key={idx}
            position={[0, Math.sin(angle) * 0.97, Math.cos(angle) * 0.97]}
            rotation={[angle, 0, 0]}
          >
            <boxGeometry args={[1.95, 0.05, 0.11]} />
            <meshStandardMaterial
              color="#334155"
              metalness={0.8}
              roughness={0.25}
              transparent={xrayMode}
              opacity={xrayMode ? 0.25 : 1}
            />
          </mesh>
        );
      })}

      {/* Terminal Junction Box + Telemetry Conduit */}
      <mesh position={[0.05, 1.08 + exp * 0.4, 0.22]} castShadow>
        <boxGeometry args={[0.78, 0.42, 0.78]} />
        <meshStandardMaterial color="#0f172a" metalness={0.7} roughness={0.3} />
      </mesh>
      <mesh position={[0.05, 1.3 + exp * 0.4, 0.22]}>
        <cylinderGeometry args={[0.07, 0.07, 0.12, 16]} />
        <meshStandardMaterial color="#06b6d4" emissive="#06b6d4" emissiveIntensity={1.2} />
      </mesh>

      {/* Drive-End Bearing Housing (Front) */}
      <group position={[1.24 + exp, 0, 0]}>
        <mesh
          ref={driveBearingRef}
          rotation={[0, 0, Math.PI / 2]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectComponent?.('DRIVE_END_BEARING');
          }}
        >
          <cylinderGeometry args={[0.48, 0.58, 0.38, 32]} />
          <meshStandardMaterial
            color={driveColor}
            emissive={driveColor}
            emissiveIntensity={heat.driveBearing > 0.35 ? 0.95 : 0.25}
            metalness={0.55}
            roughness={0.22}
          />
        </mesh>
        <VibrationWaveRing position={[0.15, 0, 0]} color={driveColor} intensity={heat.driveBearing} />
      </group>

      {/* Non-Drive-End Bearing Housing (Rear) */}
      <mesh
        position={[-1.24 - exp, 0, 0]}
        rotation={[0, 0, Math.PI / 2]}
        onClick={(e) => {
          e.stopPropagation();
          onSelectComponent?.('NON_DRIVE_BEARING');
        }}
      >
        <cylinderGeometry args={[0.54, 0.48, 0.36, 32]} />
        <meshStandardMaterial
          color={nonDriveColor}
          emissive={nonDriveColor}
          emissiveIntensity={heat.nonDriveBearing > 0.35 ? 0.75 : 0.2}
          metalness={0.6}
          roughness={0.28}
        />
      </mesh>

      {/* Rotating Rotor Shaft + Laser Tachometer Ring */}
      <group
        ref={shaftRef}
        onClick={(e) => {
          e.stopPropagation();
          onSelectComponent?.('ROTOR_SHAFT');
        }}
      >
        <mesh position={[1.82 + exp * 1.2, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.16, 0.16, 1.2, 24]} />
          <meshStandardMaterial
            color="#e2e8f0"
            emissive={rotorColor}
            emissiveIntensity={heat.rotor > 0.45 ? 0.65 : 0.08}
            metalness={0.95}
            roughness={0.12}
          />
        </mesh>
        <mesh position={[2.12 + exp * 1.2, 0.16, 0]}>
          <boxGeometry args={[0.38, 0.08, 0.09]} />
          <meshStandardMaterial color={heat.driveBearing > 0.5 ? '#ef4444' : '#38bdf8'} emissive={heat.driveBearing > 0.5 ? '#ef4444' : '#38bdf8'} emissiveIntensity={0.8} />
        </mesh>
      </group>

      {/* Holographic Torque Flux Ring */}
      <mesh ref={fluxRingRef} position={[1.75 + exp * 0.8, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.42, 0.015, 12, 48]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.65} />
      </mesh>

      {/* Rear Cooling Fan Assembly */}
      <group ref={fanRef} position={[-1.58 - exp * 1.3, 0, 0]}>
        {[0, 1, 2, 3, 4, 5].map((b) => (
          <mesh key={b} rotation={[(b * Math.PI) / 3, 0, 0]}>
            <boxGeometry args={[0.06, 1.35, 0.14]} />
            <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.3} />
          </mesh>
        ))}
      </group>

      {/* Interactive 3D HUD Callout Pins */}
      <Html position={[1.3 + exp, 0.92, 0]} center distanceFactor={8}>
        <button
          onClick={() => onSelectComponent?.('DRIVE_END_BEARING')}
          className="group flex items-center gap-2 rounded-full border border-cyan-500/40 bg-slate-950/90 px-3 py-1 text-[11px] font-medium text-slate-100 shadow-xl backdrop-blur-md hover:border-cyan-400 transition whitespace-nowrap"
        >
          <span className={`h-2 w-2 rounded-full ${heat.driveBearing > 0.5 ? 'bg-red-500 animate-ping' : 'bg-emerald-400'}`} />
          <span className="text-cyan-300 font-semibold">DE Bearing</span>
          <span className="font-mono text-white">{telemetry?.vibrationRms ?? 0.42} mm/s</span>
        </button>
      </Html>

      <Html position={[-0.2, 1.55 + exp * 0.3, 0]} center distanceFactor={8}>
        <button
          onClick={() => onSelectComponent?.('STATOR_WINDING')}
          className="flex items-center gap-2 rounded-full border border-slate-700 bg-slate-950/85 px-3 py-1 text-[11px] font-medium text-slate-200 shadow-xl backdrop-blur-md hover:border-cyan-400 transition whitespace-nowrap"
        >
          <span className="text-amber-300 font-semibold">Stator</span>
          <span className="font-mono">{telemetry?.temperature ?? 31.5}°C</span>
        </button>
      </Html>
    </group>
  );
}

export default function MotorTwin3D({ telemetry, onSelectComponent }) {
  const [xrayMode, setXrayMode] = useState(false);
  const [exploded, setExploded] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);

  return (
    <div className="relative h-full w-full min-h-[400px] rounded-2xl border border-slate-800/80 bg-gradient-to-b from-slate-900/90 via-slate-950 to-black overflow-hidden shadow-2xl">
      {/* Top Viewport Controls HUD */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-xs backdrop-blur-md">
          <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
          <span className="font-semibold text-slate-200 tracking-wide">WebGL Spatial Twin</span>
          <span className="text-slate-500">|</span>
          <span className="font-mono text-cyan-400">{telemetry?.rpm ?? 1450} RPM</span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => setXrayMode((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium backdrop-blur-md transition ${
              xrayMode ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300' : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-slate-500'
            }`}
          >
            {xrayMode ? 'X-Ray: ON' : 'X-Ray Cutaway'}
          </button>
          <button
            onClick={() => setExploded((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium backdrop-blur-md transition ${
              exploded ? 'border-violet-400 bg-violet-500/20 text-violet-300' : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-slate-500'
            }`}
          >
            {exploded ? 'Exploded: ON' : 'Explode View'}
          </button>
          <button
            onClick={() => setAutoRotate((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium backdrop-blur-md transition ${
              autoRotate ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300' : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-slate-500'
            }`}
          >
            {autoRotate ? 'Orbit: Auto' : 'Auto Orbit'}
          </button>
        </div>
      </div>

      <Canvas shadows camera={{ position: [3.8, 2.3, 4.4], fov: 40 }}>
        <color attach="background" args={['#020617']} />
        <fog attach="fog" args={['#020617', 8, 20]} />
        <ambientLight intensity={0.45} />
        <directionalLight position={[6, 9, 5]} intensity={1.5} castShadow color="#f8fafc" />
        <pointLight position={[-4, 3, -3]} intensity={0.9} color="#06b6d4" />
        <pointLight position={[4, 2, -4]} intensity={0.6} color="#8b5cf6" />

        <AdvancedMotorAssembly
          telemetry={telemetry}
          onSelectComponent={onSelectComponent}
          xrayMode={xrayMode}
          exploded={exploded}
        />

        <Sparkles count={35} scale={6} size={1.5} speed={0.3} opacity={0.25} color="#38bdf8" />
        <Grid
          position={[0, -0.98, 0]}
          args={[16, 16]}
          cellSize={0.5}
          cellThickness={0.6}
          cellColor="#1e293b"
          sectionSize={2.5}
          sectionThickness={1}
          sectionColor="#0e7490"
          fadeDistance={14}
        />
        <ContactShadows position={[0, -0.97, 0]} opacity={0.6} scale={10} blur={2.2} />
        <OrbitControls autoRotate={autoRotate} autoRotateSpeed={1.2} enablePan={true} enableZoom={true} minDistance={2.8} maxDistance={9.5} />
      </Canvas>

      {/* Bottom ISO 10816 Shader Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-3 rounded-xl border border-slate-800/80 bg-slate-950/85 px-3.5 py-1.5 text-[11px] backdrop-blur-md">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />Zone A/B (&lt;1.8 mm/s)</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-yellow-400 shadow-[0_0_8px_#eab308]" />Advisory (K&gt;3.5)</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-orange-400 shadow-[0_0_8px_#f97316]" />Zone C (1.8–4.5)</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />Zone D (&gt;4.5 / &gt;70°C)</span>
      </div>
    </div>
  );
}
