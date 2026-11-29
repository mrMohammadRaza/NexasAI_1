import React, { useEffect, useState } from 'react';
import {
  Activity, Box, Cpu, Factory, BrainCircuit, Bell, Wrench,
  FileBarChart2, Settings as SettingsIcon, ShieldAlert, RotateCcw,
  Zap, Thermometer, Gauge, Plus, Trash2, CheckCircle2, Download, Sliders, Radio
} from 'lucide-react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip
} from 'recharts';
import { api, socket } from './services/api';
import MotorTwin3D from './components/3d/MotorTwin3D';
import TelemetryCharts from './components/charts/TelemetryCharts';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: Factory },
  { id: 'twin', label: '3D Digital Twin', icon: Box },
  { id: 'monitoring', label: 'Live Monitoring', icon: Activity },
  { id: 'fleet', label: 'Machine Fleet', icon: Cpu },
  { id: 'ai', label: 'AI Diagnostics', icon: BrainCircuit },
  { id: 'alerts', label: 'Alerts & Events', icon: Bell },
  { id: 'maintenance', label: 'Maintenance', icon: Wrench },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
  { id: 'settings', label: 'Settings', icon: SettingsIcon }
];

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [machines, setMachines] = useState([]);
  const [selectedId, setSelectedId] = useState('MTR-001');
  const [telemetryMap, setTelemetryMap] = useState({});
  const [historyMap, setHistoryMap] = useState({});
  const [alerts, setAlerts] = useState([]);
  const [maintenance, setMaintenance] = useState([]);
  const [reportSummary, setReportSummary] = useState(null);
  const [settings, setSettings] = useState(null);
  const [copilotData, setCopilotData] = useState(null);
  const [whatIfParams, setWhatIfParams] = useState({ loadPercent: 30, ambientTemp: 32, bearingWear: 25 });
  const [whatIfResult, setWhatIfResult] = useState(null);
  const [newMachine, setNewMachine] = useState({ name: '', type: '', location: '', ratedRpm: 1450, ratedCurrent: 1.5 });
  const [newTask, setNewTask] = useState({ task: '', priority: 'MEDIUM' });
  const [wsConnected, setWsConnected] = useState(false);

  const loadInitialData = async () => {
    try {
      const [mList, aList, mntList, rep, setData] = await Promise.all([
        api.getMachines(),
        api.getAlerts(),
        api.getMaintenance(),
        api.getReportSummary(),
        api.getSettings()
      ]);
      setMachines(mList);
      setAlerts(aList);
      setMaintenance(mntList);
      setReportSummary(rep);
      setSettings(setData);
      if (mList.length && !mList.find((m) => m.id === selectedId)) {
        setSelectedId(mList[0].id);
      }
    } catch (e) {
      console.error('Init load error:', e);
    }
  };

  useEffect(() => {
    loadInitialData();
    api.runWhatIf(whatIfParams).then(setWhatIfResult).catch(() => {});

    socket.on('connect', () => setWsConnected(true));
    socket.on('disconnect', () => setWsConnected(false));

    socket.on('telemetry', (pkt) => {
      setTelemetryMap((prev) => ({ ...prev, [pkt.machineId]: pkt }));
      const timeLabel = new Date(pkt.timestamp).toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' });
      setHistoryMap((prev) => {
        const list = prev[pkt.machineId] || [];
        return {
          ...prev,
          [pkt.machineId]: [...list.slice(-29), { ...pkt, time: timeLabel }]
        };
      });
    });

    socket.on('machine_updated', (updated) => {
      setMachines((prev) => prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)));
    });

    socket.on('new_alert', (alert) => {
      setAlerts((prev) => [alert, ...prev].slice(0, 50));
    });

    return () => {
      socket.off('connect');
      socket.off('disconnect');
      socket.off('telemetry');
      socket.off('machine_updated');
      socket.off('new_alert');
    };
  }, []);

  const selectedMachine = machines.find((m) => m.id === selectedId) || machines[0];
  const live = telemetryMap[selectedMachine?.id] || {};
  const history = historyMap[selectedMachine?.id] || [];

  const handleModeToggle = async () => {
    if (!selectedMachine) return;
    const nextMode = selectedMachine.mode === 'SIMULATION' ? 'LIVE' : 'SIMULATION';
    const updated = await api.setMode(selectedMachine.id, nextMode);
    setMachines((prev) => prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)));
  };

  const handleFault = async (fault) => {
    if (!selectedMachine) return;
    await api.injectFault(selectedMachine.id, fault);
  };

  const handleSafeguard = async () => {
    if (!selectedMachine) return;
    await api.triggerSafeguard(selectedMachine.id);
  };

  const handleReset = async () => {
    if (!selectedMachine) return;
    await api.resetMachine(selectedMachine.id);
  };

  const handleAskCopilot = async (component) => {
    if (!selectedMachine) return;
    const res = await api.askCopilot(selectedMachine.id, component ? `Inspect component: ${component}` : 'Full health analysis');
    setCopilotData(res);
  };

  const handleWhatIfChange = async (key, value) => {
    const updated = { ...whatIfParams, [key]: Number(value) };
    setWhatIfParams(updated);
    const res = await api.runWhatIf(updated);
    setWhatIfResult(res);
  };

  const statusBadgeColor = (status) => {
    if (status === 'CRITICAL') return 'bg-red-500/15 text-red-400 border-red-500/40 shadow-[0_0_12px_rgba(239,68,68,0.2)]';
    if (status === 'WARNING') return 'bg-orange-500/15 text-orange-400 border-orange-500/40';
    if (status === 'ADVISORY') return 'bg-yellow-500/15 text-yellow-400 border-yellow-500/40';
    if (status === 'SAFE_STANDBY') return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40';
    return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40';
  };

  const unackCount = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="flex min-h-screen cyber-grid-bg text-slate-100">
      {/* Modern Glass Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-800/80 bg-slate-950/80 backdrop-blur-xl p-4 flex flex-col">
        <div className="mb-7 flex items-center gap-3 px-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-indigo-600 text-white shadow-lg shadow-cyan-500/25">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight bg-gradient-to-r from-white to-cyan-300 bg-clip-text text-transparent">
              NexusTwin AI
            </h1>
            <p className="text-[11px] text-cyan-400/90 font-medium">Autonomous CPS v4.0</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150 ${
                  active
                    ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/10 text-cyan-300 border border-cyan-500/35 shadow-sm shadow-cyan-500/10'
                    : 'text-slate-400 hover:bg-slate-900/80 hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 ${active ? 'text-cyan-400' : ''}`} />
                  {item.label}
                </span>
                {item.id === 'alerts' && unackCount > 0 && (
                  <span className="rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm shadow-red-500/40">
                    {unackCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-4 glass-panel rounded-xl p-3.5 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Radio className="h-3.5 w-3.5 text-cyan-400" /> Telemetry Bus
            </span>
            <span className={`font-semibold ${wsConnected ? 'text-emerald-400' : 'text-red-400'}`}>
              {wsConnected ? '● <50ms' : '○ Offline'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Edge Protocol</span>
            <span className={settings?.mqttConnected ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
              {settings?.mqttConnected ? 'MQTT QoS 1' : 'Sim Engine'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Glass Top Bar */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 bg-slate-950/75 backdrop-blur-xl px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedMachine?.id || ''}
              onChange={(e) => setSelectedId(e.target.value)}
              className="rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-1.5 text-sm font-medium text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              {machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id} — {m.name}
                </option>
              ))}
            </select>

            {selectedMachine && (
              <button
                onClick={handleModeToggle}
                className={`rounded-full border px-3.5 py-1 text-xs font-bold tracking-wide transition ${
                  selectedMachine.mode === 'LIVE'
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                    : 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                }`}
              >
                {selectedMachine.mode === 'LIVE' ? '[LIVE HARDWARE]' : '[SIMULATION MODE]'}
              </button>
            )}

            <span className={`rounded-full border px-3.5 py-1 text-xs font-semibold ${statusBadgeColor(live.status || selectedMachine?.status)}`}>
              {live.status || selectedMachine?.status || 'HEALTHY'} • {live.isoZone || 'Zone A'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={handleSafeguard}
              className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-red-600/25 hover:from-red-500 hover:to-rose-500 transition"
            >
              <ShieldAlert className="h-4 w-4" />
              Approve Autonomous Safeguard (&lt;10ms)
            </button>
            <button
              onClick={handleReset}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </header>

        {/* View Container */}
        <main className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* 1. OVERVIEW DASHBOARD */}
          {activeTab === 'overview' && (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                <KpiCard icon={Gauge} label="Rotor Speed" value={`${live.rpm ?? 1450} RPM`} sub="Optical Tachometer" color="text-cyan-400" pct={Math.min(100, ((live.rpm ?? 1450) / 2000) * 100)} />
                <KpiCard icon={Activity} label="Vibration RMS" value={`${live.vibrationRms ?? 0.42} mm/s`} sub={live.isoZone || 'ISO Zone A'} color="text-emerald-400" pct={Math.min(100, ((live.vibrationRms ?? 0.42) / 5) * 100)} />
                <KpiCard icon={Zap} label="Kurtosis (1 kHz)" value={`${live.kurtosis ?? 3.0}`} sub={live.kurtosis > 3.5 ? 'Impact Spall!' : 'Gaussian ~3.0'} color={live.kurtosis > 3.5 ? 'text-red-400' : 'text-amber-400'} pct={Math.min(100, ((live.kurtosis ?? 3.0) / 7) * 100)} />
                <KpiCard icon={Thermometer} label="Bearing Temp" value={`${live.temperature ?? 31.5} °C`} sub="DS18B20 Probe" color="text-rose-400" pct={Math.min(100, ((live.temperature ?? 31.5) / 90) * 100)} />
                <KpiCard icon={BrainCircuit} label="Autoencoder MSE" value={`${live.anomalyScore ?? 0.01}`} sub={`Conf: ${live.confidence ?? 5}%`} color="text-violet-400" pct={live.confidence ?? 5} />
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <div className="lg:col-span-2 h-[460px]">
                  <MotorTwin3D
                    telemetry={live}
                    onSelectComponent={(comp) => {
                      handleAskCopilot(comp);
                      setActiveTab('ai');
                    }}
                  />
                </div>
                <div className="glass-panel rounded-2xl p-5 flex flex-col justify-between space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-white mb-1">Fault Injection & Stress Lab</h3>
                    <p className="text-xs text-slate-400 mb-3">Simulate physical perturbations in real time</p>
                    <div className="grid grid-cols-1 gap-2">
                      {[
                        { id: 'normal', label: 'Nominal Healthy Baseline (Zone A)' },
                        { id: 'imbalance', label: 'Inject Eccentric Weight Imbalance' },
                        { id: 'bearing_spall', label: 'Inject Drive-End Bearing Spall' },
                        { id: 'thermal_runaway', label: 'Inject Stator Thermal Runaway' },
                        { id: 'misalignment', label: 'Inject Critical Shaft Misalignment' }
                      ].map((f) => (
                        <button
                          key={f.id}
                          onClick={() => handleFault(f.id)}
                          className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition ${
                            selectedMachine?.faultInjection === f.id
                              ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200 shadow-sm shadow-cyan-500/10'
                              : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3.5 text-xs">
                    <div className="font-semibold text-slate-400 uppercase tracking-wider text-[10px]">Active AI Diagnosis</div>
                    <div className="mt-1 font-medium text-cyan-300">{live.faultType || 'Nominal Baseline Operation'}</div>
                  </div>
                </div>
              </div>

              <TelemetryCharts history={history} />
            </>
          )}

          {/* 2. 3D DIGITAL TWIN */}
          {activeTab === 'twin' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
              <div className="lg:col-span-3 h-[580px]">
                <MotorTwin3D telemetry={live} onSelectComponent={handleAskCopilot} />
              </div>
              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <h3 className="text-base font-bold text-white">Spatial Twin Inspector</h3>
                <p className="text-xs text-slate-400">
                  Toggle X-Ray Cutaway or Explode View in the 3D HUD, or click any component pin to run a grounded ISO 10816 diagnosis.
                </p>
                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between border-b border-slate-800 pb-1.5">
                    <span className="text-slate-400">Drive-End Bearing</span>
                    <span className="font-bold text-cyan-400">{Math.round((live.componentHeat?.driveBearing ?? 0.12) * 100)}% Stress</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-800 pb-1.5">
                    <span className="text-slate-400">Non-Drive Bearing</span>
                    <span className="font-bold text-emerald-400">{Math.round((live.componentHeat?.nonDriveBearing ?? 0.1) * 100)}% Stress</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-800 pb-1.5">
                    <span className="text-slate-400">Stator Housing</span>
                    <span className="font-bold text-amber-400">{Math.round((live.componentHeat?.stator ?? 0.18) * 100)}% Thermal</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-800 pb-1.5">
                    <span className="text-slate-400">Rotor Shaft</span>
                    <span className="font-bold text-slate-200">{live.rpm ?? 1450} RPM</span>
                  </div>
                </div>
                {copilotData && (
                  <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/30 p-3.5 text-xs space-y-1.5">
                    <div className="font-bold text-cyan-300">AI Copilot Finding</div>
                    <p className="text-slate-200 leading-relaxed">{copilotData.diagnosis}</p>
                    <p className="text-emerald-300 font-medium">{copilotData.recommendation}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3. LIVE MONITORING */}
          {activeTab === 'monitoring' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
                <KpiCard icon={Gauge} label="RPM" value={live.rpm ?? 1450} color="text-cyan-400" />
                <KpiCard icon={Activity} label="RMS (mm/s)" value={live.vibrationRms ?? 0.42} color="text-emerald-400" />
                <KpiCard icon={Zap} label="Kurtosis" value={live.kurtosis ?? 3.0} color="text-amber-400" />
                <KpiCard icon={Sliders} label="Crest Factor" value={live.crestFactor ?? 2.8} color="text-indigo-400" />
                <KpiCard icon={Thermometer} label="Temp (°C)" value={live.temperature ?? 31.5} color="text-rose-400" />
                <KpiCard icon={Zap} label="Current (A)" value={live.current ?? 0.35} color="text-teal-400" />
              </div>
              <TelemetryCharts history={history} />
            </div>
          )}

          {/* 4. MACHINE FLEET */}
          {activeTab === 'fleet' && (
            <div className="space-y-6">
              <div className="glass-panel rounded-2xl p-5">
                <h3 className="mb-3 text-sm font-bold text-white">Register New Industrial Asset</h3>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
                  <input placeholder="Motor Name" value={newMachine.name} onChange={(e) => setNewMachine({ ...newMachine, name: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm" />
                  <input placeholder="Asset Type" value={newMachine.type} onChange={(e) => setNewMachine({ ...newMachine, type: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm" />
                  <input placeholder="Location / Bay" value={newMachine.location} onChange={(e) => setNewMachine({ ...newMachine, location: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm" />
                  <input type="number" placeholder="Rated RPM" value={newMachine.ratedRpm} onChange={(e) => setNewMachine({ ...newMachine, ratedRpm: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm" />
                  <button
                    onClick={async () => {
                      if (!newMachine.name) return;
                      const created = await api.createMachine(newMachine);
                      setMachines((prev) => [...prev, created]);
                      setNewMachine({ name: '', type: '', location: '', ratedRpm: 1450, ratedCurrent: 1.5 });
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:from-cyan-500 hover:to-indigo-500"
                  >
                    <Plus className="h-4 w-4" /> Add Motor
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {machines.map((m) => (
                  <div key={m.id} className="glass-panel rounded-2xl p-5 space-y-3 hover:border-cyan-500/40 transition">
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="text-xs font-mono text-cyan-400">{m.id} • {m.deviceId}</span>
                        <h4 className="font-bold text-white mt-0.5">{m.name}</h4>
                        <p className="text-xs text-slate-400">{m.type} • {m.location}</p>
                      </div>
                      <button
                        onClick={async () => {
                          await api.deleteMachine(m.id);
                          setMachines((prev) => prev.filter((x) => x.id !== m.id));
                        }}
                        className="text-slate-500 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-2 text-xs">
                      <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${statusBadgeColor(m.status)}`}>{m.status}</span>
                      <span className="text-slate-300">Health: <b>{m.healthScore}%</b> | RUL: <b>{m.rulHours}h</b></span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. AI DIAGNOSTICS & WHAT-IF SANDBOX */}
          {activeTab === 'ai' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-white">Grounded RAG Operations Copilot</h3>
                  <button
                    onClick={() => handleAskCopilot()}
                    className="rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:from-cyan-500 hover:to-indigo-500"
                  >
                    Run Live Diagnosis
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                    <div className="text-slate-400">PyTorch Autoencoder MSE</div>
                    <div className="mt-1 text-2xl font-bold text-violet-400">{live.anomalyScore ?? 0.012}</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                    <div className="text-slate-400">Diagnostic Confidence</div>
                    <div className="mt-1 text-2xl font-bold text-cyan-400">{live.confidence ?? 94.2}%</div>
                  </div>
                </div>
                {copilotData ? (
                  <div className="rounded-xl border border-cyan-500/30 bg-slate-950/90 p-4 text-sm space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-cyan-400">{copilotData.standardReference}</div>
                    <p className="text-slate-200">{copilotData.diagnosis}</p>
                    <p className="text-emerald-400 font-medium">Recommendation: {copilotData.recommendation}</p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Click "Run Live Diagnosis" to synthesize live telemetry with ISO 10816 standards.</p>
                )}
              </div>

              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <h3 className="text-base font-bold text-white">Physics-Informed What-If Simulation Lab</h3>
                <div className="space-y-3 text-xs">
                  <div>
                    <div className="flex justify-between mb-1"><span>Additional Mechanical Load</span><span className="font-bold text-cyan-400">+{whatIfParams.loadPercent}%</span></div>
                    <input type="range" min="0" max="100" value={whatIfParams.loadPercent} onChange={(e) => handleWhatIfChange('loadPercent', e.target.value)} className="w-full accent-cyan-500" />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1"><span>Ambient Shop-Floor Temp</span><span className="font-bold text-amber-400">{whatIfParams.ambientTemp}°C</span></div>
                    <input type="range" min="20" max="55" value={whatIfParams.ambientTemp} onChange={(e) => handleWhatIfChange('ambientTemp', e.target.value)} className="w-full accent-amber-500" />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1"><span>Simulated Bearing Wear</span><span className="font-bold text-rose-400">{whatIfParams.bearingWear}%</span></div>
                    <input type="range" min="0" max="100" value={whatIfParams.bearingWear} onChange={(e) => handleWhatIfChange('bearingWear', e.target.value)} className="w-full accent-rose-500" />
                  </div>
                </div>

                {whatIfResult && (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded-xl bg-slate-950/80 p-3 border border-slate-800">
                        <div className="text-slate-400">Projected Temp</div>
                        <div className="text-base font-bold text-rose-400">{whatIfResult.predictedSteadyTemp}°C</div>
                      </div>
                      <div className="rounded-xl bg-slate-950/80 p-3 border border-slate-800">
                        <div className="text-slate-400">Projected Vib</div>
                        <div className="text-base font-bold text-cyan-400">{whatIfResult.predictedVibration} mm/s</div>
                      </div>
                      <div className="rounded-xl bg-slate-950/80 p-3 border border-slate-800">
                        <div className="text-slate-400">Time to Seizure</div>
                        <div className="text-base font-bold text-amber-400">
                          {whatIfResult.minutesToCritical ? `${whatIfResult.minutesToCritical} min` : 'Safe'}
                        </div>
                      </div>
                    </div>
                    <div className="h-44">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={whatIfResult.curve}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                          <XAxis dataKey="minute" stroke="#64748b" fontSize={11} />
                          <YAxis stroke="#64748b" fontSize={11} />
                          <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }} />
                          <Line type="monotone" dataKey="temp" name="Temp (°C)" stroke="#ef4444" strokeWidth={2} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* 6. ALERTS & EVENTS */}
          {activeTab === 'alerts' && (
            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h3 className="text-base font-bold text-white">ISO 10816 Incident & Alert Log</h3>
              <div className="space-y-2">
                {alerts.map((a) => (
                  <div key={a.id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 text-sm">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${statusBadgeColor(a.severity)}`}>{a.severity}</span>
                        <span className="font-semibold text-white">{a.machineName}</span>
                        <span className="text-xs text-slate-500">{new Date(a.timestamp).toLocaleString()}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-300">{a.message}</p>
                    </div>
                    {!a.acknowledged ? (
                      <button
                        onClick={async () => {
                          await api.ackAlert(a.id);
                          setAlerts((prev) => prev.map((x) => (x.id === a.id ? { ...x, acknowledged: true } : x)));
                        }}
                        className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20"
                      >
                        Acknowledge
                      </button>
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Ack
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 7. MAINTENANCE */}
          {activeTab === 'maintenance' && (
            <div className="space-y-4">
              <div className="glass-panel flex gap-3 rounded-2xl p-4">
                <input
                  placeholder="Work order task (e.g., Replace Drive-End Bearing 6204)"
                  value={newTask.task}
                  onChange={(e) => setNewTask({ ...newTask, task: e.target.value })}
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm"
                />
                <button
                  onClick={async () => {
                    if (!newTask.task) return;
                    const created = await api.createMaintenance({
                      machineId: selectedMachine?.id,
                      machineName: selectedMachine?.name,
                      task: newTask.task,
                      priority: newTask.priority
                    });
                    setMaintenance((prev) => [created, ...prev]);
                    setNewTask({ task: '', priority: 'MEDIUM' });
                  }}
                  className="rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:from-cyan-500 hover:to-indigo-500"
                >
                  Create Work Order
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {maintenance.map((item) => (
                  <div key={item.id} className="glass-panel rounded-2xl p-4 flex justify-between items-center">
                    <div>
                      <div className="text-xs font-mono text-cyan-400">{item.id} • {item.machineName}</div>
                      <div className="font-semibold text-white">{item.task}</div>
                      <div className="text-xs text-slate-400">Due: {item.dueDate} • RUL: {item.rulHours}h</div>
                    </div>
                    <button
                      onClick={async () => {
                        const next = item.status === 'COMPLETED' ? 'SCHEDULED' : 'COMPLETED';
                        const upd = await api.updateMaintenance(item.id, { status: next });
                        setMaintenance((prev) => prev.map((x) => (x.id === upd.id ? upd : x)));
                      }}
                      className={`rounded-xl border px-3 py-1 text-xs font-bold ${
                        item.status === 'COMPLETED'
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {item.status}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 8. REPORTS & ANALYTICS */}
          {activeTab === 'reports' && reportSummary && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">Plant Reliability & Audit Summary</h3>
                <a
                  href="/api/reports/export"
                  className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:from-cyan-500 hover:to-indigo-500"
                >
                  <Download className="h-4 w-4" /> Export CSV Audit Report
                </a>
              </div>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <KpiCard icon={Factory} label="Monitored Assets" value={reportSummary.totalMachines} color="text-cyan-400" />
                <KpiCard icon={CheckCircle2} label="Fleet Health Avg" value={`${reportSummary.avgHealth}%`} color="text-emerald-400" pct={reportSummary.avgHealth} />
                <KpiCard icon={Activity} label="Uptime SLA" value={`${reportSummary.uptimePercent}%`} color="text-amber-400" pct={reportSummary.uptimePercent} />
                <KpiCard icon={FileBarChart2} label="Downtime Saved" value="₹12.5 Lakhs" color="text-violet-400" />
              </div>
            </div>
          )}

          {/* 9. SETTINGS */}
          {activeTab === 'settings' && settings && (
            <div className="max-w-2xl glass-panel rounded-2xl p-6 space-y-4">
              <h3 className="text-base font-bold text-white">Edge MQTT & Sensor Calibration</h3>
              <div className="space-y-3 text-sm">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">MQTT Broker URL</label>
                  <input value={settings.mqttBrokerUrl} onChange={(e) => setSettings({ ...settings, mqttBrokerUrl: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Sampling Rate (Hz)</label>
                    <input type="number" value={settings.samplingRateHz} onChange={(e) => setSettings({ ...settings, samplingRateHz: Number(e.target.value) })} className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Vibration Offset (mm/s)</label>
                    <input
                      type="number"
                      step="0.05"
                      value={settings.calibration?.vibrationOffset || 0}
                      onChange={(e) => setSettings({
                        ...settings,
                        calibration: { ...settings.calibration, vibrationOffset: Number(e.target.value) }
                      })}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2"
                    />
                  </div>
                </div>
                <button
                  onClick={async () => {
                    const updated = await api.updateSettings(settings);
                    setSettings(updated);
                  }}
                  className="rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:from-cyan-500 hover:to-indigo-500"
                >
                  Save Configuration
                </button>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function KpiCard({ icon: Icon, label, value, sub, color, pct }) {
  return (
    <div className="glass-panel rounded-2xl p-4 hover:border-slate-600/80 transition">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-400">{label}</span>
        <Icon className={`h-4 w-4 ${color}`} />
      </div>
      <div className={`mt-2 text-2xl font-bold tracking-tight ${color}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
      {typeof pct === 'number' && (
        <div className="mt-2.5 h-1 w-full rounded-full bg-slate-800 overflow-hidden">
          <div className="h-full rounded-full bg-current opacity-80 transition-all duration-300" style={{ width: `${Math.max(4, Math.min(100, pct))}%` }} />
        </div>
      )}
    </div>
  );
}
