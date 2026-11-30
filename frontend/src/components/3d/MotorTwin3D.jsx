import React, { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Html, ContactShadows, Grid, Sparkles } from '@react-three/drei';
import * as THREE from 'three';
import ParametricMotorMesh from './ParametricMotorMesh';
import MachineAssemblyMesh from './MachineAssemblyMesh';

function heatToColor(heat = 0.1) {
  if (heat >= 0.78) return new THREE.Color('#ef4444');
  if (heat >= 0.52) return new THREE.Color('#f97316');
  if (heat >= 0.30) return new THREE.Color('#eab308');
  return new THREE.Color('#10b981');
}

const CAMERA_PRESETS = {
  iso: { pos: [3.9, 2.3, 4.4], target: [0, 0.2, 0], label: 'Isometric' },
  bearing: { pos: [2.5, 1.05, 2.1], target: [1.25, 0.2, 0], label: 'DE Bearing' },
  stator: { pos: [0.1, 2.2, 3.4], target: [0, 0.25, 0], label: 'Stator Core' },
  top: { pos: [0.2, 5.2, 0.8], target: [0, 0.2, 0], label: 'Top-Down' }
};

function CameraRig({ preset, controlsRef }) {
  const { camera } = useThree();
  const targetVec = useRef(new THREE.Vector3(...CAMERA_PRESETS.iso.pos));
  const lookVec = useRef(new THREE.Vector3(...CAMERA_PRESETS.iso.target));

  useFrame((_, delta) => {
    const p = CAMERA_PRESETS[preset];
    if (!p) return;
    targetVec.current.set(...p.pos);
    lookVec.current.set(...p.target);
    camera.position.lerp(targetVec.current, Math.min(1, delta * 3.5));
    if (controlsRef.current) {
      controlsRef.current.target.lerp(lookVec.current, Math.min(1, delta * 3.5));
      controlsRef.current.update();
    }
  });
  return null;
}

// Custom GLSL Thermal / Magnetic Flux Field Shader Ring
function GlslFluxField({ heat = 0.15, active = true }) {
  const matRef = useRef();
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uHeat: { value: heat },
      uColorLow: { value: new THREE.Color('#06b6d4') },
      uColorHigh: { value: new THREE.Color('#ef4444') }
    }),
    []
  );

  useFrame(({ clock }) => {
    if (matRef.current) {
      matRef.current.uniforms.uTime.value = clock.elapsedTime;
      matRef.current.uniforms.uHeat.value = THREE.MathUtils.lerp(
        matRef.current.uniforms.uHeat.value,
        heat,
        0.1
      );
    }
  });

  if (!active) return null;

  return (
    <mesh position={[0, -0.96, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[1.25, 2.15, 64]} />
      <shaderMaterial
        ref={matRef}
        transparent
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={`
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `}
        fragmentShader={`
          uniform float uTime;
          uniform float uHeat;
          uniform vec3 uColorLow;
          uniform vec3 uColorHigh;
          varying vec2 vUv;
          void main() {
            vec2 centered = vUv - 0.5;
            float dist = length(centered) * 2.0;
            float wave = 0.5 + 0.5 * sin(dist * 22.0 - uTime * (2.5 + uHeat * 4.0));
            float radialFade = smoothstep(1.0, 0.55, dist) * smoothstep(0.45, 0.65, dist);
            vec3 col = mix(uColorLow, uColorHigh, clamp(uHeat * 1.15, 0.0, 1.0));
            float alpha = wave * radialFade * (0.28 + uHeat * 0.45);
            gl_FragColor = vec4(col, alpha);
          }
        `}
      />
    </mesh>
  );
}

function LaserScanPlane({ active }) {
  const scanRef = useRef();
  useFrame(({ clock }) => {
    if (!scanRef.current || !active) return;
    scanRef.current.position.x = Math.sin(clock.elapsedTime * 1.1) * 1.9;
  });
  if (!active) return null;
  return (
    <mesh ref={scanRef} rotation={[0, Math.PI / 2, 0]} position={[0, 0.25, 0]}>
      <ringGeometry args={[1.05, 1.09, 48]} />
      <meshBasicMaterial color="#22d3ee" transparent opacity={0.55} side={THREE.DoubleSide} />
    </mesh>
  );
}

function VibrationWaveRing({ position, color, intensity }) {
  const ringRef = useRef();
  useFrame(({ clock }) => {
    if (!ringRef.current) return;
    const t = (clock.elapsedTime * (1.5 + intensity * 2.2)) % 1;
    const scale = 1 + t * (0.65 + intensity * 1.1);
    ringRef.current.scale.set(scale, scale, 1);
    ringRef.current.material.opacity = (1 - t) * (intensity > 0.35 ? 0.8 : 0.22);
  });

  return (
    <mesh ref={ringRef} position={position} rotation={[0, Math.PI / 2, 0]}>
      <ringGeometry args={[0.56, 0.63, 44]} />
      <meshBasicMaterial color={color} transparent opacity={0.45} side={THREE.DoubleSide} />
    </mesh>
  );
}

function AdvancedMotorAssembly({ telemetry, onSelectComponent, xrayMode, exploded, holoShell }) {
  const shaftRef = useRef();
  const fanRef = useRef();
  const driveBearingRef = useRef();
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

  const exp = exploded ? 0.7 : 0;

  useFrame((state, delta) => {
    const radPerSec = (rpm / 60) * Math.PI * 2 * 0.095;
    if (shaftRef.current) shaftRef.current.rotation.x += radPerSec * delta;
    if (fanRef.current) fanRef.current.rotation.x += radPerSec * delta;
    if (fluxRingRef.current) fluxRingRef.current.rotation.x -= radPerSec * 0.4 * delta;

    if (motorGroupRef.current) {
      const jitter = vib > 1.8 ? vib / 155 : 0;
      motorGroupRef.current.position.y = 0.25 + Math.sin(state.clock.elapsedTime * 55) * jitter;
      motorGroupRef.current.position.z = Math.cos(state.clock.elapsedTime * 48) * jitter;
    }

    if (driveBearingRef.current && heat.driveBearing > 0.55) {
      const pulse = 0.7 + Math.sin(state.clock.elapsedTime * 10) * 0.45;
      driveBearingRef.current.material.emissiveIntensity = pulse * 1.75;
    }
  });

  const driveColor = heatToColor(heat.driveBearing);
  const nonDriveColor = heatToColor(heat.nonDriveBearing);
  const statorColor = heatToColor(heat.stator);
  const rotorColor = heatToColor(heat.rotor);

  return (
    <group ref={motorGroupRef} position={[0, 0.25, 0]}>
      {/* Machined Mounting Base + Anchor Bolts */}
      <mesh position={[0, -1.12, 0]} castShadow receiveShadow>
        <boxGeometry args={[3.8, 0.2, 2.35]} />
        <meshStandardMaterial color="#0f172a" metalness={0.88} roughness={0.24} />
      </mesh>
      {[
        [-1.6, -0.98, -0.92],
        [1.6, -0.98, -0.92],
        [-1.6, -0.98, 0.92],
        [1.6, -0.98, 0.92]
      ].map((pos, i) => (
        <mesh key={i} position={pos}>
          <cylinderGeometry args={[0.08, 0.08, 0.12, 6]} />
          <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={0.35} metalness={0.9} roughness={0.2} />
        </mesh>
      ))}

      {/* Internal Copper Rotor Core */}
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.58, 0.58, 1.85, 32]} />
        <meshStandardMaterial
          color="#d97706"
          emissive={rotorColor}
          emissiveIntensity={heat.rotor * 0.95}
          metalness={0.85}
          roughness={0.2}
        />
      </mesh>

      {/* Main Stator Housing */}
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
          emissiveIntensity={heat.stator > 0.45 ? 0.8 : 0.16}
          metalness={0.78}
          roughness={0.22}
          transparent={xrayMode}
          opacity={xrayMode ? 0.28 : 1}
        />
      </mesh>

      {/* Holographic Digital Twin Wireframe Shell */}
      {holoShell && (
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[1.03, 1.03, 2.24, 24, 5, true]} />
          <meshBasicMaterial color="#06b6d4" wireframe transparent opacity={xrayMode ? 0.28 : 0.14} />
        </mesh>
      )}

      {/* Precision Cooling Fins */}
      {Array.from({ length: 16 }).map((_, idx) => {
        const angle = (idx / 16) * Math.PI * 2;
        return (
          <mesh
            key={idx}
            position={[0, Math.sin(angle) * 0.97, Math.cos(angle) * 0.97]}
            rotation={[angle, 0, 0]}
          >
            <boxGeometry args={[1.95, 0.045, 0.11]} />
            <meshStandardMaterial
              color="#334155"
              metalness={0.82}
              roughness={0.24}
              transparent={xrayMode}
              opacity={xrayMode ? 0.2 : 1}
            />
          </mesh>
        );
      })}

      {/* Terminal Junction Box + Telemetry Conduit */}
      <mesh position={[0.05, 1.08 + exp * 0.45, 0.22]} castShadow>
        <boxGeometry args={[0.78, 0.42, 0.78]} />
        <meshStandardMaterial color="#0f172a" metalness={0.72} roughness={0.28} />
      </mesh>
      <mesh position={[0.05, 1.32 + exp * 0.45, 0.22]}>
        <cylinderGeometry args={[0.07, 0.07, 0.12, 16]} />
        <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={1.4} />
      </mesh>

      {/* Drive-End Bearing Housing (Front) */}
      <group position={[1.25 + exp, 0, 0]}>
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
            emissiveIntensity={heat.driveBearing > 0.35 ? 1.0 : 0.28}
            metalness={0.55}
            roughness={0.2}
          />
        </mesh>
        <VibrationWaveRing position={[0.16, 0, 0]} color={driveColor} intensity={heat.driveBearing} />
      </group>

      {/* Non-Drive-End Bearing Housing (Rear) */}
      <mesh
        position={[-1.25 - exp, 0, 0]}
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
          emissiveIntensity={heat.nonDriveBearing > 0.35 ? 0.75 : 0.22}
          metalness={0.6}
          roughness={0.28}
        />
      </mesh>

      {/* Rotating Rotor Shaft + Laser Tachometer Marker */}
      <group
        ref={shaftRef}
        onClick={(e) => {
          e.stopPropagation();
          onSelectComponent?.('ROTOR_SHAFT');
        }}
      >
        <mesh position={[1.84 + exp * 1.25, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.16, 0.16, 1.25, 24]} />
          <meshStandardMaterial
            color="#e2e8f0"
            emissive={rotorColor}
            emissiveIntensity={heat.rotor > 0.45 ? 0.65 : 0.1}
            metalness={0.95}
            roughness={0.12}
          />
        </mesh>
        <mesh position={[2.14 + exp * 1.25, 0.16, 0]}>
          <boxGeometry args={[0.38, 0.08, 0.09]} />
          <meshStandardMaterial
            color={heat.driveBearing > 0.5 ? '#ef4444' : '#38bdf8'}
            emissive={heat.driveBearing > 0.5 ? '#ef4444' : '#38bdf8'}
            emissiveIntensity={0.9}
          />
        </mesh>
      </group>

      {/* Holographic Torque Flux Ring */}
      <mesh ref={fluxRingRef} position={[1.78 + exp * 0.85, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.44, 0.014, 12, 48]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.7} />
      </mesh>

      {/* Rear Cooling Fan Assembly */}
      <group ref={fanRef} position={[-1.6 - exp * 1.3, 0, 0]}>
        {[0, 1, 2, 3, 4, 5].map((b) => (
          <mesh key={b} rotation={[(b * Math.PI) / 3, 0, 0]}>
            <boxGeometry args={[0.06, 1.38, 0.14]} />
            <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.28} />
          </mesh>
        ))}
      </group>

      {/* Floating Glass 3D Telemetry Callout Pills */}
      <Html position={[1.3 + exp, 0.94, 0]} center distanceFactor={8}>
        <button
          onClick={() => onSelectComponent?.('DRIVE_END_BEARING')}
          className="glass-pill flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-medium text-slate-100 shadow-xl hover:border-cyan-400 transition whitespace-nowrap"
        >
          <span className={`h-2 w-2 rounded-full ${heat.driveBearing > 0.5 ? 'bg-red-500 animate-ping' : 'bg-emerald-400'}`} />
          <span className="text-cyan-300 font-semibold">DE Bearing</span>
          <span className="font-mono text-white tabular-nums">{telemetry?.vibrationRms ?? 0.42} mm/s</span>
        </button>
      </Html>

      <Html position={[-0.25, 1.18 + exp * 0.25, 0]} center distanceFactor={8}>
        <button
          onClick={() => onSelectComponent?.('STATOR_WINDING')}
          className="glass-pill flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-medium text-slate-200 shadow-xl hover:border-cyan-400 transition whitespace-nowrap"
        >
          <span className="text-amber-300 font-semibold">Stator Core</span>
          <span className="font-mono tabular-nums">{Number(telemetry?.temperature ?? 31.5).toFixed(1)}°C</span>
        </button>
      </Html>

      <Html position={[2.2 + exp * 1.1, -0.58, 0]} center distanceFactor={8}>
        <button
          onClick={() => onSelectComponent?.('ROTOR_SHAFT')}
          className="glass-pill flex items-center gap-2 rounded-full px-2.5 py-0.5 text-[10px] font-medium text-slate-300 shadow-lg hover:border-cyan-400 transition whitespace-nowrap"
        >
          <span className="text-indigo-300 font-semibold">Shaft</span>
          <span className="font-mono tabular-nums">{rpm} RPM</span>
        </button>
      </Html>
    </group>
  );
}

export default function MotorTwin3D({ telemetry, onSelectComponent, designConfig = null }) {
  const [xrayMode, setXrayMode] = useState(false);
  const [exploded, setExploded] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [holoShell, setHoloShell] = useState(true);
  const [camPreset, setCamPreset] = useState('iso');
  const controlsRef = useRef();

  const maxHeat = Math.max(
    telemetry?.componentHeat?.driveBearing ?? 0.12,
    telemetry?.componentHeat?.stator ?? 0.18
  );

  return (
    <div className="glass-panel relative h-full w-full min-h-[420px] rounded-2xl overflow-hidden">
      {/* Top Floating Glass HUD */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto glass-pill flex items-center gap-2.5 rounded-xl px-3.5 py-1.5 text-xs">
          <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse shadow-[0_0_8px_#22d3ee]" />
          <span className="font-semibold text-slate-100 tracking-wide">Spatial Digital Twin</span>
          <span className="text-slate-600">|</span>
          <span className="font-mono text-cyan-300 tabular-nums">{telemetry?.rpm ?? 1450} RPM</span>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setXrayMode((v) => !v)}
            className={`glass-pill rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              xrayMode ? '!border-cyan-400/70 !bg-cyan-500/20 text-cyan-200' : 'text-slate-300 hover:text-white'
            }`}
          >
            {xrayMode ? 'X-Ray: ON' : 'X-Ray Cutaway'}
          </button>
          <button
            onClick={() => setExploded((v) => !v)}
            className={`glass-pill rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              exploded ? '!border-violet-400/70 !bg-violet-500/20 text-violet-200' : 'text-slate-300 hover:text-white'
            }`}
          >
            {exploded ? 'Exploded: ON' : 'Explode View'}
          </button>
          <button
            onClick={() => setHoloShell((v) => !v)}
            className={`glass-pill rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              holoShell ? '!border-indigo-400/70 !bg-indigo-500/20 text-indigo-200' : 'text-slate-300 hover:text-white'
            }`}
          >
            {holoShell ? 'Holo Grid: ON' : 'Holo Grid'}
          </button>
          <button
            onClick={() => setAutoRotate((v) => !v)}
            className={`glass-pill rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              autoRotate ? '!border-emerald-400/70 !bg-emerald-500/20 text-emerald-200' : 'text-slate-300 hover:text-white'
            }`}
          >
            {autoRotate ? 'Orbit: Auto' : 'Auto Orbit'}
          </button>
        </div>
      </div>

      {/* Camera Preset Switcher */}
      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1 rounded-xl p-1 glass-pill">
        {Object.entries(CAMERA_PRESETS).map(([key, cfg]) => (
          <button
            key={key}
            onClick={() => setCamPreset(key)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
              camPreset === key
                ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {cfg.label}
          </button>
        ))}
      </div>

      <Canvas dpr={[1, 1.5]} shadows camera={{ position: [3.9, 2.3, 4.4], fov: 40 }}>
        <color attach="background" args={['#020617']} />
        <fog attach="fog" args={['#020617', 8.5, 20]} />
        <ambientLight intensity={0.45} />
        <directionalLight position={[6, 9, 5]} intensity={1.5} castShadow color="#f8fafc" />
        <pointLight position={[-4, 3, -3]} intensity={0.95} color="#06b6d4" />
        <pointLight position={[4, 2, -4]} intensity={0.65} color="#8b5cf6" />

        <CameraRig preset={camPreset} controlsRef={controlsRef} />

        {designConfig?.workflow === 'machine' && designConfig?.assembly?.length ? (
          <MachineAssemblyMesh
            assembly={designConfig.assembly}
            motorParams={designConfig.params || {}}
            telemetry={telemetry}
            onSelectMotorComponent={onSelectComponent}
            viewMode={exploded ? 'exploded' : xrayMode ? 'cutaway' : 'normal'}
          />
        ) : designConfig?.params ? (
          <ParametricMotorMesh
            params={designConfig.params}
            telemetry={telemetry}
            onSelectComponent={onSelectComponent}
            viewMode={exploded ? 'exploded' : xrayMode ? 'cutaway' : 'normal'}
          />
        ) : (
          <AdvancedMotorAssembly
            telemetry={telemetry}
            onSelectComponent={onSelectComponent}
            xrayMode={xrayMode}
            exploded={exploded}
            holoShell={holoShell}
          />
        )}

        <GlslFluxField heat={maxHeat} active={holoShell} />
        <LaserScanPlane active={holoShell} />
        <Sparkles count={36} scale={6.5} size={1.6} speed={0.3} opacity={0.28} color="#38bdf8" />
        <Grid
          position={[0, -0.98, 0]}
          args={[18, 18]}
          cellSize={0.5}
          cellThickness={0.6}
          cellColor="#1e293b"
          sectionSize={2.5}
          sectionThickness={1}
          sectionColor="#0e7490"
          fadeDistance={14}
        />
        <ContactShadows position={[0, -0.97, 0]} opacity={0.6} scale={10} blur={2.2} />
        <OrbitControls
          ref={controlsRef}
          autoRotate={autoRotate}
          autoRotateSpeed={1.2}
          enablePan={true}
          enableZoom={true}
          minDistance={2.4}
          maxDistance={9.5}
        />
      </Canvas>

      {/* Bottom Left ISO 10816 Shader Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 hidden sm:flex flex-wrap gap-3 rounded-xl px-3.5 py-1.5 text-[11px] glass-pill">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />Zone A/B</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-yellow-400 shadow-[0_0_8px_#eab308]" />Advisory</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-orange-400 shadow-[0_0_8px_#f97316]" />Zone C</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />Zone D</span>
      </div>
    </div>
  );
}
