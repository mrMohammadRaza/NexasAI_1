import React, { useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Grid, ContactShadows } from '@react-three/drei';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  Save, Undo2, Redo2, Download, Layers, Cpu, Wrench, Box,
  Plus, Trash2, Copy, CheckCircle2, AlertTriangle, Search, Sparkles, Sliders
} from 'lucide-react';
import ParametricMotorMesh from '../3d/ParametricMotorMesh';
import MachineAssemblyMesh from '../3d/MachineAssemblyMesh';
import {
  MOTOR_LIBRARY,
  EQUIPMENT_LIBRARY,
  PBR_MATERIALS,
  validateMotorParams,
  validateAssembly
} from '../../data/cadCatalog';
import { api } from '../../services/api';

const VIEW_MODES = [
  { id: 'normal', label: 'Normal' },
  { id: 'exploded', label: 'Exploded' },
  { id: 'cutaway', label: 'Cutaway' },
  { id: 'wireframe', label: 'Wireframe' }
];

export default function DesignStudio({
  designs = [],
  onDesignsChange,
  onTwinRegistered,
  initialSection = 'motor' // 'motor' | 'equipment' | 'machine'
}) {
  const [workflow, setWorkflow] = useState(initialSection);
  const [activeDesignId, setActiveDesignId] = useState(null);
  const [projectName, setProjectName] = useState('Custom TEFC Drive Assembly');
  const [motorTemplateId, setMotorTemplateId] = useState(MOTOR_LIBRARY[0].id);
  const [params, setParams] = useState({ ...MOTOR_LIBRARY[0].params });
  const [specs, setSpecs] = useState({ ...MOTOR_LIBRARY[0].specs });
  const [assembly, setAssembly] = useState([
    { uid: 'ASM-1', equipmentId: 'base-steel', name: 'Steel Mounting Baseplate', category: 'mechanical', x: 0, y: -1.15, z: 0, rotY: 0, shaftDiaMm: 0 },
    { uid: 'ASM-2', equipmentId: 'motor-core', name: '3-Phase TEFC Induction Motor', category: 'motor', x: -0.9, y: 0, z: 0, rotY: 0, shaftDiaMm: 28 },
    { uid: 'ASM-3', equipmentId: 'coupling-jaw', name: 'Flexible Jaw Coupling', category: 'mechanical', x: 0.75, y: 0, z: 0, rotY: 0, shaftDiaMm: 28 },
    { uid: 'ASM-4', equipmentId: 'pump-centrifugal', name: 'Centrifugal Process Pump', category: 'mechanical', x: 1.85, y: 0, z: 0, rotY: 0, shaftDiaMm: 28 }
  ]);
  const [sensorMappings, setSensorMappings] = useState({
    vibration: 'DRIVE_END_BEARING',
    temperature: 'STATOR_WINDING',
    rpm: 'ROTOR_SHAFT',
    current: 'TERMINAL_BOX'
  });

  const [viewMode, setViewMode] = useState('normal');
  const [showMeasure, setShowMeasure] = useState(false);
  const [selectedComponent, setSelectedComponent] = useState(null);
  const [selectedUid, setSelectedUid] = useState('ASM-2');
  const [isolatedComponent, setIsolatedComponent] = useState(null);
  const [motorFilter, setMotorFilter] = useState('All');
  const [equipFilter, setEquipFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const sceneGroupRef = useRef();

  const pushHistory = () => {
    setUndoStack((prev) => [...prev.slice(-14), { params: { ...params }, assembly: JSON.parse(JSON.stringify(assembly)) }]);
    setRedoStack([]);
  };

  const handleUndo = () => {
    if (!undoStack.length) return;
    const last = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, { params: { ...params }, assembly: JSON.parse(JSON.stringify(assembly)) }]);
    setParams(last.params);
    setAssembly(last.assembly);
    setUndoStack((u) => u.slice(0, -1));
  };

  const handleRedo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, { params: { ...params }, assembly: JSON.parse(JSON.stringify(assembly)) }]);
    setParams(next.params);
    setAssembly(next.assembly);
    setRedoStack((r) => r.slice(0, -1));
  };

  const updateParam = (key, value) => {
    pushHistory();
    setParams((prev) => ({ ...prev, [key]: value }));
  };

  const selectMotorTemplate = (tpl) => {
    pushHistory();
    setMotorTemplateId(tpl.id);
    setParams({ ...tpl.params });
    setSpecs({ ...tpl.specs });
    setProjectName(`${tpl.name} Config`);
    setAssembly((prev) =>
      prev.map((a) => (a.category === 'motor' ? { ...a, name: tpl.name, shaftDiaMm: tpl.params.shaftDia } : a))
    );
    setStatusMsg(`Loaded template: ${tpl.name}`);
  };

  const addEquipmentToAssembly = (eq) => {
    pushHistory();
    const nextX = eq.id === 'base-steel' ? 0 : eq.category === 'iot' ? 0.3 : 1.3 + (assembly.length % 3) * 0.65;
    const nextY = eq.id === 'base-steel' ? -1.15 : eq.category === 'iot' ? 0.65 : 0;
    const newItem = {
      uid: `ASM-${Date.now().toString().slice(-4)}`,
      equipmentId: eq.id,
      name: eq.name,
      category: eq.category,
      shape: eq.shape,
      x: Number(nextX.toFixed(2)),
      y: nextY,
      z: 0,
      rotY: 0,
      shaftDiaMm: eq.shaftDiaMm || 0
    };
    setAssembly((prev) => [...prev, newItem]);
    setSelectedUid(newItem.uid);
    setWorkflow('machine');
    setStatusMsg(`Added ${eq.name} to assembly`);
  };

  const handleSaveDesign = async () => {
    const payload = {
      name: projectName,
      workflow,
      motorTemplateId,
      params,
      specs,
      assembly,
      sensorMappings
    };
    const saved = activeDesignId
      ? await api.updateDesign(activeDesignId, payload)
      : await api.createDesign(payload);
    setActiveDesignId(saved.id);
    const all = await api.getDesigns();
    onDesignsChange?.(all);
    setStatusMsg(`Saved "${saved.name}" (v${saved.version})`);
  };

  const handleRegisterTwin = async () => {
    let targetId = activeDesignId;
    if (!targetId) {
      const created = await api.createDesign({
        name: projectName,
        workflow,
        motorTemplateId,
        params,
        specs,
        assembly,
        sensorMappings
      });
      targetId = created.id;
      setActiveDesignId(targetId);
    } else {
      await api.updateDesign(targetId, { name: projectName, workflow, motorTemplateId, params, specs, assembly, sensorMappings });
    }
    const res = await api.registerTwin(targetId);
    const all = await api.getDesigns();
    onDesignsChange?.(all);
    setStatusMsg(`Registered "${res.machine.name}" as Digital Twin (${res.machine.id})`);
    onTwinRegistered?.(res.machine);
  };

  const handleExportGlb = () => {
    if (!sceneGroupRef.current) return;
    const exporter = new GLTFExporter();
    exporter.parse(
      sceneGroupRef.current,
      (gltf) => {
        const blob = new Blob([gltf], { type: 'model/gltf-binary' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${projectName.replace(/\s+/g, '_').toLowerCase()}.glb`;
        a.click();
        URL.revokeObjectURL(url);
        setStatusMsg('Exported 3D model as .GLB');
      },
      (err) => setStatusMsg(`GLB Export error: ${err.message}`),
      { binary: true }
    );
  };

  const handleExportSpecJson = () => {
    const report = {
      projectName,
      workflow,
      motorTemplateId,
      dimensionsMm: params,
      electricalSpecs: specs,
      assemblyHierarchy: assembly,
      sensorMappings,
      validation: { motorWarnings, assemblyIssues },
      note: 'Preliminary CAD & configuration summary — not a certified FEA/electromagnetic simulation.'
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName.replace(/\s+/g, '_').toLowerCase()}_spec.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Exported Engineering Spec JSON');
  };

  const motorWarnings = useMemo(() => validateMotorParams(params), [params]);
  const assemblyIssues = useMemo(() => validateAssembly(assembly, params), [assembly, params]);
  const selectedAsmItem = assembly.find((a) => a.uid === selectedUid);

  const filteredMotors = MOTOR_LIBRARY.filter(
    (m) =>
      (motorFilter === 'All' || m.category === motorFilter) &&
      (m.name.toLowerCase().includes(searchQuery.toLowerCase()) || m.frame.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const filteredEquip = EQUIPMENT_LIBRARY.filter(
    (e) =>
      (equipFilter === 'all' || e.category === equipFilter) &&
      e.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-4">
      {/* Top CAD Toolbar */}
      <div className="skeuo-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            className="skeuo-input rounded-xl px-3 py-1.5 text-sm font-semibold text-[#33271F] w-56"
            placeholder="Project Name"
          />
          <div className="flex items-center gap-1 rounded-xl p-1 skeuo-btn-secondary text-xs">
            {[
              { id: 'motor', label: 'Motor Designer', icon: Cpu },
              { id: 'equipment', label: 'Equipment', icon: Wrench },
              { id: 'machine', label: 'Machine Builder', icon: Layers }
            ].map((w) => {
              const Icon = w.icon;
              return (
                <button
                  key={w.id}
                  onClick={() => setWorkflow(w.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition ${
                    workflow === w.id ? 'bg-[#C49A52]/25 text-[#33271F] border border-[#C49A52]' : 'text-[#897D70] hover:text-[#33271F]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {w.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button onClick={handleUndo} disabled={!undoStack.length} className="skeuo-btn-secondary rounded-lg p-2 text-[#50382C] disabled:opacity-35 hover:text-[#33271F]" title="Undo"><Undo2 className="h-4 w-4" /></button>
          <button onClick={handleRedo} disabled={!redoStack.length} className="skeuo-btn-secondary rounded-lg p-2 text-[#50382C] disabled:opacity-35 hover:text-[#33271F]" title="Redo"><Redo2 className="h-4 w-4" /></button>
          <button onClick={handleSaveDesign} className="skeuo-btn-secondary flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#33271F] hover:border-cyan-400/50">
            <Save className="h-3.5 w-3.5 text-[#9F742E]" /> Save
          </button>
          <button onClick={handleExportGlb} className="skeuo-btn-secondary flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[#33271F] hover:border-cyan-400/50">
            <Download className="h-3.5 w-3.5" /> .GLB
          </button>
          <button onClick={handleExportSpecJson} className="skeuo-btn-secondary flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[#33271F] hover:border-cyan-400/50">
            <Download className="h-3.5 w-3.5" /> Spec
          </button>
          <button
            onClick={handleRegisterTwin}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r skeuo-btn-primary px-3.5 py-1.5 text-xs font-bold text-[#FFFDF8] shadow-lg shadow-[#50382C]/20 hover:scale-[1.02] transition"
          >
            <Sparkles className="h-3.5 w-3.5" /> Register as Digital Twin
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="skeuo-btn-secondary flex items-center justify-between rounded-xl px-4 py-2 text-xs text-[#50382C]">
          <span>{statusMsg}</span>
          <button onClick={() => setStatusMsg('')} className="text-[#897D70] hover:text-[#33271F]">✕</button>
        </div>
      )}

      {/* Main 3-Column CAD Workspace */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT PANEL: Library & Saved Projects */}
        <div className="xl:col-span-3 skeuo-card rounded-2xl p-4 flex flex-col max-h-[640px] space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#897D70]" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search motors, pumps, sensors..."
              className="skeuo-input w-full rounded-xl pl-8 pr-3 py-1.5 text-xs"
            />
          </div>

          {workflow === 'motor' ? (
            <>
              <div className="flex flex-wrap gap-1">
                {['All', 'AC Motors', 'DC Motors', 'Special Motors'].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setMotorFilter(cat)}
                    className={`rounded-lg px-2 py-1 text-[10px] font-semibold ${
                      motorFilter === cat ? 'bg-[#C49A52]/20 text-[#50382C] border border-[#C49A52]' : 'text-[#897D70] hover:text-[#33271F]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {filteredMotors.map((tpl) => (
                  <button
                    key={tpl.id}
                    onClick={() => selectMotorTemplate(tpl)}
                    className={`w-full rounded-xl border p-2.5 text-left transition ${
                      motorTemplateId === tpl.id
                        ? 'border-[#C49A52] bg-[#C49A52]/15'
                        : 'border-[#D8C9B4] bg-[#F7F0E3] hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#33271F]">{tpl.name}</span>
                      <span className="text-[10px] font-mono text-[#50382C]">{tpl.specs.powerKw} kW</span>
                    </div>
                    <div className="text-[10px] text-[#897D70] mt-0.5">{tpl.frame} • {tpl.specs.ratedRpm} RPM • {tpl.specs.ipRating}</div>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="flex gap-1">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'mechanical', label: 'Mechanical' },
                  { id: 'iot', label: 'IoT Sensors' }
                ].map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setEquipFilter(cat.id)}
                    className={`rounded-lg px-2.5 py-1 text-[10px] font-semibold ${
                      equipFilter === cat.id ? 'bg-[#C49A52]/20 text-[#50382C] border border-[#C49A52]' : 'text-[#897D70] hover:text-[#33271F]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {filteredEquip.map((eq) => (
                  <div key={eq.id} className="rounded-xl border border-[#D8C9B4] bg-[#F7F0E3] p-2.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-[#33271F]">{eq.name}</div>
                        <div className="text-[10px] text-[#897D70]">{eq.dimensionsMm} mm • {eq.material}</div>
                        <div className="text-[10px] text-[#897D70] mt-0.5">{eq.specs}</div>
                      </div>
                      <button
                        onClick={() => addEquipmentToAssembly(eq)}
                        className="shrink-0 rounded-lg bg-[#C49A52]/20 border border-[#C49A52] p-1.5 text-[#50382C] hover:bg-cyan-500/30"
                        title="Add to Assembly"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Saved Designs Quick Switcher */}
          <div className="border-t border-[#D8C9B4] pt-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#897D70] mb-1.5">Saved Projects ({designs.length})</div>
            <div className="max-h-24 overflow-y-auto space-y-1">
              {designs.map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded-lg bg-[#F7F0E3] px-2 py-1 text-[11px]">
                  <button
                    onClick={() => {
                      setActiveDesignId(d.id);
                      setProjectName(d.name);
                      setWorkflow(d.workflow || 'motor');
                      if (d.params) setParams(d.params);
                      if (d.specs) setSpecs(d.specs);
                      if (d.assembly?.length) setAssembly(d.assembly);
                      if (d.sensorMappings) setSensorMappings(d.sensorMappings);
                      setStatusMsg(`Loaded saved project ${d.name} (v${d.version})`);
                    }}
                    className="truncate text-left text-[#33271F] hover:text-[#50382C]"
                  >
                    {d.name} <span className="text-[#897D70]">v{d.version}</span>
                  </button>
                  <button
                    onClick={async () => {
                      await api.duplicateDesign(d.id);
                      onDesignsChange?.(await api.getDesigns());
                    }}
                    className="text-[#897D70] hover:text-[#50382C] ml-1"
                    title="Duplicate"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* CENTER PANEL: 3D CAD Viewport */}
        <div className="xl:col-span-6 skeuo-card relative rounded-2xl overflow-hidden min-h-[540px] h-[640px]">
          <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
            <div className="pointer-events-auto flex items-center gap-1 rounded-xl p-1 skeuo-btn-secondary">
              {VIEW_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setViewMode(m.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    viewMode === m.id ? 'bg-[#C49A52]/25 text-[#33271F] border border-[#C49A52]' : 'text-[#50382C] hover:text-[#33271F]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                onClick={() => setShowMeasure((v) => !v)}
                className={`skeuo-btn-secondary rounded-lg px-2.5 py-1 text-[11px] font-medium ${showMeasure ? '!border-cyan-400 text-[#33271F]' : 'text-[#50382C]'}`}
              >
                {showMeasure ? 'Measure: ON' : 'Measure'}
              </button>
              {isolatedComponent && (
                <button
                  onClick={() => setIsolatedComponent(null)}
                  className="skeuo-btn-secondary rounded-lg px-2.5 py-1 text-[11px] text-[#B8862D]"
                >
                  Show All Parts
                </button>
              )}
            </div>
          </div>

          <Canvas dpr={[1, 1.5]} shadows camera={{ position: [3.6, 2.2, 4.4], fov: 40 }}>
            <color attach="background" args={['#1E1916']} />
            <ambientLight intensity={0.55} />
            <directionalLight position={[6, 9, 5]} intensity={1.6} castShadow />
            <pointLight position={[-4, 3, -3]} intensity={0.9} color="#06b6d4" />
            <pointLight position={[4, 2, -4]} intensity={0.6} color="#8b5cf6" />

            <group ref={sceneGroupRef}>
              {workflow === 'machine' ? (
                <MachineAssemblyMesh
                  assembly={assembly}
                  motorParams={params}
                  selectedUid={selectedUid}
                  onSelectUid={setSelectedUid}
                  onSelectMotorComponent={setSelectedComponent}
                  viewMode={viewMode}
                />
              ) : (
                <ParametricMotorMesh
                  params={params}
                  selectedComponent={selectedComponent}
                  onSelectComponent={setSelectedComponent}
                  viewMode={viewMode}
                  isolatedComponent={isolatedComponent}
                  showMeasure={showMeasure}
                />
              )}
            </group>

            <Grid position={[0, -1.25, 0]} args={[18, 18]} cellSize={0.5} cellColor="#1e293b" sectionSize={2.5} sectionColor="#0e7490" fadeDistance={14} />
            <ContactShadows position={[0, -1.24, 0]} opacity={0.55} scale={12} blur={2} />
            <OrbitControls enablePan enableZoom minDistance={2} maxDistance={11} />
          </Canvas>
        </div>

        {/* RIGHT PANEL: Parametric Controls, Materials & Properties */}
        <div className="xl:col-span-3 skeuo-card rounded-2xl p-4 overflow-y-auto max-h-[640px] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#33271F] flex items-center gap-1.5">
              <Sliders className="h-4 w-4 text-[#9F742E]" />
              {workflow === 'machine' ? 'Assembly & Transform' : 'Parametric CAD'}
            </h3>
            <span className="text-[10px] font-mono text-[#897D70]">{params.mountingStyle?.toUpperCase()}</span>
          </div>

          {workflow === 'machine' && selectedAsmItem ? (
            <div className="space-y-3 text-xs">
              <div className="skeuo-btn-secondary rounded-xl p-2.5">
                <div className="text-[10px] text-[#897D70]">Selected Part</div>
                <div className="font-bold text-[#50382C]">{selectedAsmItem.name}</div>
              </div>
              {['x', 'y', 'z'].map((axis) => (
                <div key={axis}>
                  <div className="flex justify-between mb-1">
                    <span>Position {axis.toUpperCase()} (m)</span>
                    <span className="font-mono text-[#50382C]">{selectedAsmItem[axis] || 0}</span>
                  </div>
                  <input
                    type="range"
                    min="-3"
                    max="3"
                    step="0.05"
                    value={selectedAsmItem[axis] || 0}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setAssembly((prev) => prev.map((a) => (a.uid === selectedUid ? { ...a, [axis]: val } : a)));
                    }}
                    className="w-full accent-[#C49A52]"
                  />
                </div>
              ))}
              <button
                onClick={() => {
                  // Snap to shaft centerline Y=0, Z=0
                  setAssembly((prev) => prev.map((a) => (a.uid === selectedUid ? { ...a, y: 0, z: 0 } : a)));
                }}
                className="w-full skeuo-btn-secondary rounded-xl py-1.5 text-xs font-semibold text-[#50382C] hover:border-cyan-400/50"
              >
                Align to Shaft Centerline (Y=0, Z=0)
              </button>
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <SliderField label="Housing Length (mm)" value={params.housingLength} min={110} max={340} onChange={(v) => updateParam('housingLength', v)} />
              <SliderField label="Housing Outer Ø (mm)" value={params.housingDia} min={95} max={280} onChange={(v) => updateParam('housingDia', v)} />
              <SliderField label="Shaft Diameter (mm)" value={params.shaftDia} min={12} max={55} onChange={(v) => updateParam('shaftDia', v)} />
              <SliderField label="Shaft Length (mm)" value={params.shaftLength} min={35} max={130} onChange={(v) => updateParam('shaftLength', v)} />
              <SliderField label="Rotor Core Ø (mm)" value={params.rotorDia} min={60} max={200} onChange={(v) => updateParam('rotorDia', v)} />
              <SliderField label="Cooling Fin Count" value={params.finCount} min={0} max={28} onChange={(v) => updateParam('finCount', v)} />
              <SliderField label="Cooling Fan Ø (mm)" value={params.fanDia} min={0} max={240} onChange={(v) => updateParam('fanDia', v)} />

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-[10px] text-[#897D70] mb-1">Housing Style</label>
                  <select value={params.housingStyle} onChange={(e) => updateParam('housingStyle', e.target.value)} className="skeuo-input w-full rounded-lg px-2 py-1 text-xs">
                    <option value="finned" className="bg-[#FFF9EE]">Finned TEFC</option>
                    <option value="smooth" className="bg-[#FFF9EE]">Smooth DC</option>
                    <option value="slotted" className="bg-[#FFF9EE]">Slotted ODP</option>
                    <option value="square" className="bg-[#FFF9EE]">Square Servo</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[#897D70] mb-1">Mounting</label>
                  <select value={params.mountingStyle} onChange={(e) => updateParam('mountingStyle', e.target.value)} className="skeuo-input w-full rounded-lg px-2 py-1 text-xs">
                    <option value="foot" className="bg-[#FFF9EE]">B3 Foot</option>
                    <option value="flange" className="bg-[#FFF9EE]">B5 Flange</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Material & Appearance Editor */}
          <div className="border-t border-[#D8C9B4] pt-3 space-y-2">
            <div className="text-[11px] font-bold text-[#33271F]">PBR Material Preset</div>
            <div className="grid grid-cols-4 gap-1.5">
              {PBR_MATERIALS.map((mat) => (
                <button
                  key={mat.id}
                  onClick={() => updateParam('materialId', mat.id)}
                  title={mat.name}
                  className={`h-7 rounded-lg border transition ${
                    params.materialId === mat.id ? 'border-cyan-400 ring-2 ring-cyan-400/30' : 'border-[#CBB9A0]'
                  }`}
                  style={{ backgroundColor: mat.color }}
                />
              ))}
            </div>
          </div>

          {/* Electrical Specs (Clearly separated from Geometry) */}
          <div className="border-t border-[#D8C9B4] pt-3 space-y-1.5 text-[11px]">
            <div className="font-bold text-[#33271F]">Electrical Rating (Template Spec)</div>
            <div className="flex justify-between"><span className="text-[#897D70]">Power / Voltage</span><span className="font-mono text-[#33271F]">{specs.powerKw} kW / {specs.voltage}V</span></div>
            <div className="flex justify-between"><span className="text-[#897D70]">Rated Speed</span><span className="font-mono text-[#50382C]">{specs.ratedRpm} RPM</span></div>
            <div className="flex justify-between"><span className="text-[#897D70]">Cooling / IP</span><span className="font-mono text-[#33271F]">{specs.ipRating}</span></div>
            <p className="text-[10px] text-[#897D70] italic">Geometric edits represent preliminary CAD models; electrical ratings require separate validation.</p>
          </div>

          {selectedComponent && (
            <div className="skeuo-btn-secondary rounded-xl p-3 text-xs space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="font-bold text-[#50382C]">{selectedComponent.replace(/_/g, ' ')}</span>
                <button onClick={() => setIsolatedComponent(selectedComponent)} className="text-[10px] text-[#B8862D] underline">Isolate</button>
              </div>
              <div className="text-[10px] text-[#897D70]">Material: {PBR_MATERIALS.find((m) => m.id === params.materialId)?.name}</div>
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM PANEL: Hierarchy, Validation & Sensor Mapping */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="skeuo-card rounded-2xl p-4 space-y-2">
          <div className="text-xs font-bold text-[#33271F]">Assembly Hierarchy ({assembly.length} Components)</div>
          <div className="max-h-32 overflow-y-auto space-y-1 text-xs">
            {assembly.map((item) => (
              <div key={item.uid} className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 ${selectedUid === item.uid ? 'bg-[#C49A52]/15 text-[#33271F]' : 'bg-[#F7F0E3] text-[#50382C]'}`}>
                <button onClick={() => setSelectedUid(item.uid)} className="truncate text-left flex-1">
                  {item.category === 'motor' ? '⚙ ' : item.category === 'iot' ? '📡 ' : '🔩 '}
                  {item.name}
                </button>
                {item.category !== 'motor' && (
                  <button
                    onClick={() => setAssembly((prev) => prev.filter((x) => x.uid !== item.uid))}
                    className="text-[#897D70] hover:text-red-400 ml-2"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="skeuo-card rounded-2xl p-4 space-y-2">
          <div className="text-xs font-bold text-[#33271F]">Geometric & Compatibility Validation</div>
          <div className="max-h-32 overflow-y-auto space-y-1.5 text-xs">
            {motorWarnings.length === 0 && assemblyIssues.length === 0 ? (
              <div className="flex items-center gap-2 text-[#4E6E52]">
                <CheckCircle2 className="h-4 w-4" /> All shaft tolerances, clearances & couplings valid.
              </div>
            ) : (
              [...motorWarnings, ...assemblyIssues].map((w, i) => (
                <div key={i} className={`flex items-start gap-2 rounded-lg p-2 ${w.level === 'error' ? 'bg-[#A64B3B]/15 text-[#A64B3B]' : 'bg-[#B8862D]/15 text-[#B8862D]'}`}>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{w.msg}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="skeuo-card rounded-2xl p-4 space-y-2">
          <div className="text-xs font-bold text-[#33271F]">IoT Sensor Component Mapping</div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            {Object.entries(sensorMappings).map(([channel, comp]) => (
              <div key={channel} className="skeuo-btn-secondary rounded-lg p-2">
                <div className="uppercase text-[9px] text-[#897D70]">{channel} Sensor</div>
                <div className="font-mono font-semibold text-[#50382C] truncate">{comp}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function SliderField({ label, value, min, max, onChange }) {
  return (
    <div>
      <div className="flex justify-between mb-1">
        <span className="text-[#50382C]">{label}</span>
        <span className="font-mono font-bold text-[#50382C]">{value}</span>
      </div>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[#C49A52]" />
    </div>
  );
}
