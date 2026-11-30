import React from 'react';
import { Html } from '@react-three/drei';
import ParametricMotorMesh from './ParametricMotorMesh';
import { EQUIPMENT_LIBRARY } from '../../data/cadCatalog';

function EquipmentUnitMesh({ item, isSelected, onSelect, telemetry }) {
  const selColor = isSelected ? '#22d3ee' : '#000000';
  const selInt = isSelected ? 0.55 : 0;

  switch (item.shape) {
    case 'baseplate':
      return (
        <mesh receiveShadow castShadow>
          <boxGeometry args={[5.8, 0.18, 2.4]} />
          <meshStandardMaterial color="#1e293b" metalness={0.82} roughness={0.35} emissive={selColor} emissiveIntensity={selInt} />
        </mesh>
      );

    case 'coupling':
      return (
        <group>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.28, 0.28, 0.48, 24]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.9} roughness={0.22} emissive={selColor} emissiveIntensity={selInt} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.29, 0.29, 0.14, 24]} />
            <meshStandardMaterial color="#ef4444" metalness={0.1} roughness={0.75} />
          </mesh>
        </group>
      );

    case 'gearbox':
      return (
        <group>
          <mesh castShadow>
            <boxGeometry args={[0.95, 1.1, 0.95]} />
            <meshStandardMaterial color="#334155" metalness={0.78} roughness={0.42} emissive={selColor} emissiveIntensity={selInt} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]} position={[0.58, 0, 0]}>
            <cylinderGeometry args={[0.16, 0.16, 0.35, 20]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.95} roughness={0.15} />
          </mesh>
        </group>
      );

    case 'pump':
      return (
        <group>
          {/* Volute Casing */}
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.72, 0.72, 0.42, 32]} />
            <meshStandardMaterial color="#0369a1" metalness={0.65} roughness={0.3} emissive={selColor} emissiveIntensity={selInt} />
          </mesh>
          {/* Discharge Flange */}
          <mesh position={[0, 0.78, 0]}>
            <cylinderGeometry args={[0.18, 0.18, 0.6, 20]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.25} />
          </mesh>
          {/* Suction Flange */}
          <mesh position={[0.42, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.22, 0.22, 0.45, 20]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.25} />
          </mesh>
        </group>
      );

    case 'blower':
      return (
        <group>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.8, 0.8, 0.55, 32]} />
            <meshStandardMaterial color="#475569" metalness={0.75} roughness={0.35} emissive={selColor} emissiveIntensity={selInt} />
          </mesh>
          <mesh position={[0.55, 0.65, 0]}>
            <boxGeometry args={[0.6, 0.45, 0.5]} />
            <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.35} />
          </mesh>
        </group>
      );

    case 'compressor':
      return (
        <group>
          <mesh castShadow>
            <boxGeometry args={[1.25, 0.95, 0.9]} />
            <meshStandardMaterial color="#0f172a" metalness={0.7} roughness={0.35} emissive={selColor} emissiveIntensity={selInt} />
          </mesh>
          <mesh position={[0, 0.65, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.24, 0.24, 0.9, 24]} />
            <meshStandardMaterial color="#c2410c" metalness={0.4} roughness={0.45} />
          </mesh>
        </group>
      );

    case 'conveyor':
      return (
        <group>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.35, 0.35, 1.4, 24]} />
            <meshStandardMaterial color="#1e293b" metalness={0.4} roughness={0.75} emissive={selColor} emissiveIntensity={selInt} />
          </mesh>
        </group>
      );

    case 'bearing':
      return (
        <mesh castShadow>
          <boxGeometry args={[0.32, 0.65, 0.72]} />
          <meshStandardMaterial color="#334155" metalness={0.85} roughness={0.35} emissive={selColor} emissiveIntensity={selInt} />
        </mesh>
      );

    case 'shaft':
      return (
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.14, 0.14, 1.3, 20]} />
          <meshStandardMaterial color="#e2e8f0" metalness={0.95} roughness={0.15} emissive={selColor} emissiveIntensity={selInt} />
        </mesh>
      );

    case 'guard':
      return (
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.45, 0.45, 0.7, 18]} />
          <meshStandardMaterial color="#ea580c" wireframe transparent opacity={0.75} />
        </mesh>
      );

    // IoT Sensors
    default: {
      const isAlert = telemetry && (telemetry.status === 'CRITICAL' || telemetry.status === 'WARNING');
      return (
        <group>
          <mesh>
            <boxGeometry args={[0.24, 0.16, 0.24]} />
            <meshStandardMaterial
              color={isAlert ? '#ef4444' : '#06b6d4'}
              emissive={isAlert ? '#ef4444' : '#22d3ee'}
              emissiveIntensity={1.1}
            />
          </mesh>
          <Html position={[0, 0.28, 0]} center distanceFactor={8}>
            <div className="glass-pill rounded-full px-2 py-0.5 text-[9px] font-mono text-cyan-200 whitespace-nowrap">
              {item.name}
            </div>
          </Html>
        </group>
      );
    }
  }
}

export default function MachineAssemblyMesh({
  assembly = [],
  motorParams = {},
  telemetry = null,
  selectedUid = null,
  onSelectUid = null,
  onSelectMotorComponent = null,
  viewMode = 'normal',
  showAxisGuide = true
}) {
  return (
    <group>
      {/* Shaft Centerline Alignment Axis Guide */}
      {showAxisGuide && (
        <mesh rotation={[0, 0, Math.PI / 2]} position={[0.4, 0, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 6.2, 8]} />
          <meshBasicMaterial color="#22d3ee" transparent opacity={0.35} />
        </mesh>
      )}

      {assembly.map((item) => {
        const isSel = selectedUid === item.uid;
        return (
          <group
            key={item.uid}
            position={[item.x || 0, item.y || 0, item.z || 0]}
            rotation={[0, ((item.rotY || 0) * Math.PI) / 180, 0]}
            onClick={(e) => {
              e.stopPropagation();
              onSelectUid?.(item.uid);
            }}
          >
            {item.category === 'motor' ? (
              <ParametricMotorMesh
                params={motorParams}
                telemetry={telemetry}
                viewMode={viewMode}
                onSelectComponent={onSelectMotorComponent}
              />
            ) : (
              <EquipmentUnitMesh
                item={{
                  ...item,
                  shape: EQUIPMENT_LIBRARY.find((e) => e.id === item.equipmentId)?.shape || item.shape
                }}
                isSelected={isSel}
                onSelect={() => onSelectUid?.(item.uid)}
                telemetry={telemetry}
              />
            )}
          </group>
        );
      })}
    </group>
  );
}
