import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  Activity, Box, Cpu, Factory, BrainCircuit, Bell, Wrench,
  FileBarChart2, Settings as SettingsIcon, ShieldAlert, RotateCcw,
  Zap, Thermometer, Gauge, Plus, Trash2, CheckCircle2, Download,
  Sliders, Radio, Menu, X, ArrowUpRight, Sparkles, Layers
} from 'lucide-react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip
} from 'recharts';
import { api, socket } from './services/api';
import TelemetryCharts from './components/charts/TelemetryCharts';
import GlassCard from './components/common/GlassCard';

const MotorTwin3D = lazy(() => import('./components/3d/MotorTwin3D'));
const DesignStudio = lazy(() => import('./components/studio/DesignStudio'));

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: Factory },
  { id: 'twin', label: '3D Digital Twin', icon: Box },
  { id: 'studio', label: 'Design Studio', icon: Layers },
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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
  const [selectedComponent, setSelectedComponent] = useState('DRIVE_END_BEARING');
  const [authUser, setAuthUser] = useState(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [loginForm, setLoginForm] = useState({ email: 'admin@nexustwin.ai', password: '' });
  const [loginError, setLoginError] = useState('');
  const [designs, setDesigns] = useState([]);

  const loadInitialData = async () => {
    try {
      const [mList, aList, mntList, rep, setData, dsnList] = await Promise.all([
        api.getMachines(),
        api.getAlerts(),
        api.getMaintenance(),
        api.getReportSummary(),
        api.getSettings(),
        api.getDesigns().catch(() => [])
      ]);
      setMachines(mList);
      setAlerts(aList);
      setMaintenance(mntList);
      setReportSummary(rep);
      setSettings(setData);
      setDesigns(dsnList);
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
    if (localStorage.getItem('nexustwin_token')) {
      api.getMe().then((r) => setAuthUser(r.user)).catch(() => localStorage.removeItem('nexustwin_token'));
    }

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

  // HTTP polling fallback for serverless environments (e.g., Vercel) when WebSocket is disconnected
  useEffect(() => {
    if (wsConnected) return;
    const timer = setInterval(async () => {
      try {
        const list = await api.getMachines();
        setMachines(list);
        const nextTelemetry = {};
        const timeLabel = new Date().toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' });
        setHistoryMap((prev) => {
          const updatedHistory = { ...prev };
          list.forEach((m) => {
            if (m.latest) {
              nextTelemetry[m.id] = m.latest;
              const arr = updatedHistory[m.id] || [];
              updatedHistory[m.id] = [...arr.slice(-29), { ...m.latest, time: timeLabel }];
            }
          });
          return updatedHistory;
        });
        setTelemetryMap((prev) => ({ ...prev, ...nextTelemetry }));
      } catch {
        // ignore transient poll errors
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [wsConnected]);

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
    if (component) setSelectedComponent(component);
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
    if (status === 'CRITICAL') return 'bg-red-500/15 text-red-400 border-red-500/40 shadow-[0_0_16px_rgba(239,68,68,0.25)]';
    if (status === 'WARNING') return 'bg-orange-500/15 text-orange-400 border-orange-500/40';
    if (status === 'ADVISORY') return 'bg-yellow-500/15 text-yellow-400 border-yellow-500/40';
    if (status === 'SAFE_STANDBY') return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40';
    return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40';
  };

  const unackCount = alerts.filter((a) => !a.acknowledged).length;

  const renderNavContent = (onSelect) => (
    <>
      <div className="mb-7 flex items-center gap-3 px-2">
        <img
          src="/nexustwin-logo.svg"
          alt="NexusTwin AI Logo"
          className="h-11 w-11 shrink-0 drop-shadow-[0_0_14px_rgba(34,211,238,0.5)]"
        />
        <div>
          <h1 className="font-display text-base font-bold tracking-tight bg-gradient-to-r from-white via-cyan-200 to-indigo-300 bg-clip-text text-transparent">
            NexusTwin AI
          </h1>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="rounded-md bg-cyan-500/15 border border-cyan-500/35 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-cyan-300 uppercase">
              AuraTech
            </span>
            <span className="text-[10px] text-slate-400 font-medium">CPS v4.0</span>
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setActiveTab(item.id);
                onSelect?.();
              }}
              className={`relative flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                active ? 'text-cyan-200' : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.03]'
              }`}
            >
              {active && (
                <motion.div
                  layoutId="activeNavPill"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-cyan-500/20 via-indigo-500/15 to-transparent border border-cyan-400/35 shadow-[0_0_20px_rgba(34,211,238,0.12)]"
                />
              )}
              <span className="relative z-10 flex items-center gap-3">
                <Icon className={`h-4 w-4 ${active ? 'text-cyan-400' : ''}`} />
                {item.label}
              </span>
              {item.id === 'alerts' && unackCount > 0 && (
                <span className="relative z-10 rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm shadow-red-500/40">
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
          <span className={`font-semibold tabular-nums ${wsConnected ? 'text-emerald-400' : 'text-red-400'}`}>
            {wsConnected ? '● <50ms' : '○ Offline'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Edge Protocol</span>
          <span className={settings?.mqttConnected ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
            {settings?.mqttConnected ? 'MQTT QoS 1' : 'Sim Engine'}
          </span>
        </div>
        <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
          <span className="text-slate-500">Engineered by</span>
          <span className="font-bold bg-gradient-to-r from-cyan-300 to-indigo-300 bg-clip-text text-transparent">
            Team AuraTech
          </span>
        </div>
      </div>
    </>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex min-h-screen cyber-grid-bg text-slate-100 overflow-x-hidden">
        {/* Ambient Aurora Depth Orbs */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
          <div className="aurora-orb-1 absolute -top-24 -left-24 h-96 w-96 rounded-full bg-cyan-500/15 blur-[120px]" />
          <div className="aurora-orb-2 absolute top-1/3 -right-24 h-[420px] w-[420px] rounded-full bg-indigo-500/15 blur-[130px]" />
          <div className="aurora-orb-1 absolute -bottom-24 left-1/3 h-80 w-80 rounded-full bg-emerald-500/10 blur-[120px]" />
        </div>

        {/* Desktop Glass Sidebar */}
        <aside className="glass-rail relative z-20 hidden lg:flex w-64 shrink-0 p-4 flex-col">
          {renderNavContent()}
        </aside>

        {/* Mobile Glass Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 lg:hidden bg-black/60 backdrop-blur-sm flex"
            >
              <motion.aside
                initial={{ x: -280 }}
                animate={{ x: 0 }}
                exit={{ x: -280 }}
                transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                className="glass-rail w-72 p-4 flex flex-col h-full"
              >
                <div className="flex justify-end mb-2">
                  <button
                    onClick={() => setMobileMenuOpen(false)}
                    className="glass-pill rounded-lg p-1.5 text-slate-300"
                    aria-label="Close navigation"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                {renderNavContent(() => setMobileMenuOpen(false))}
              </motion.aside>
              <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Workspace */}
        <div className="relative z-10 flex-1 flex flex-col min-w-0">
          {/* Floating Glass Header */}
          <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/60 bg-slate-950/65 backdrop-blur-2xl px-4 sm:px-6 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden glass-pill rounded-xl p-2 text-slate-200"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>

              <select
                value={selectedMachine?.id || ''}
                onChange={(e) => setSelectedId(e.target.value)}
                className="glass-input rounded-xl px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-100"
              >
                {machines.map((m) => (
                  <option key={m.id} value={m.id} className="bg-slate-950">
                    {m.id} — {m.name}
                  </option>
                ))}
              </select>

              {selectedMachine && (
                <button
                  onClick={handleModeToggle}
                  className={`rounded-full border px-3 py-1 text-[11px] font-bold tracking-wide transition hover:scale-[1.02] ${
                    selectedMachine.mode === 'LIVE'
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.2)]'
                      : 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {selectedMachine.mode === 'LIVE' ? '[LIVE HARDWARE]' : '[SIMULATION MODE]'}
                </button>
              )}

              <span className={`hidden sm:inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${statusBadgeColor(live.status || selectedMachine?.status)}`}>
                {live.status || selectedMachine?.status || 'HEALTHY'} • {live.isoZone || 'Zone A'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => (authUser ? (localStorage.removeItem('nexustwin_token'), setAuthUser(null)) : setShowAuthModal(true))}
                className="glass-pill hidden md:flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-cyan-200 hover:border-cyan-400/50 transition"
              >
                {authUser ? `${authUser.name} (${authUser.role}) • Sign Out` : 'Operator Sign In'}
              </button>
              <button
                onClick={handleSafeguard}
                className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-lg shadow-red-600/25 hover:scale-[1.02] active:scale-[0.98] transition"
              >
                <ShieldAlert className="h-4 w-4" />
                <span className="hidden sm:inline">Approve Autonomous Safeguard (&lt;10ms)</span>
                <span className="sm:hidden">Trip Relay</span>
              </button>
              <button
                onClick={handleReset}
                className="glass-pill flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:text-white hover:border-slate-500 transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            </div>
          </header>

          {/* Animated View Container */}
          <main className="flex-1 p-4 sm:p-6 space-y-6">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className="space-y-6"
              >
                {/* 1. OVERVIEW DASHBOARD + CINEMATIC HERO */}
                {activeTab === 'overview' && (
                  <>
                    {/* Hero Command Banner */}
                    <GlassCard tilt={false} className="p-6 sm:p-7">
                      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                        <div className="space-y-3 max-w-2xl">
                          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold text-cyan-300">
                            <Sparkles className="h-3.5 w-3.5" />
                            Team AuraTech • Cyber-Physical Spatial Twin
                          </div>
                          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                            Autonomous Industrial Intelligence,{' '}
                            <span className="bg-gradient-to-r from-cyan-300 via-sky-400 to-indigo-400 bg-clip-text text-transparent">
                              Synchronized in Real Time
                            </span>
                          </h2>
                          <p className="text-sm text-slate-300 leading-relaxed">
                            1 kHz FreeRTOS edge DSP, PyTorch Autoencoder anomaly scoring, and WebGL GLSL thermal twin telemetry with sub-10ms closed-loop hardware protection.
                          </p>
                          <div className="flex flex-wrap gap-3 pt-1">
                            <button
                              onClick={() => setActiveTab('twin')}
                              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-cyan-500/25 hover:scale-[1.02] transition"
                            >
                              Explore 3D Spatial Twin <ArrowUpRight className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => {
                                handleAskCopilot();
                                setActiveTab('ai');
                              }}
                              className="glass-pill inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-100 hover:border-cyan-400/50 transition"
                            >
                              <BrainCircuit className="h-4 w-4 text-cyan-400" />
                              Run Grounded AI Diagnosis
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 shrink-0">
                          <div className="glass-pill rounded-xl p-3.5 text-center">
                            <div className="text-[11px] text-slate-400">Edge Latency</div>
                            <div className="font-mono text-xl font-bold text-cyan-300 tabular-nums">&lt;50ms</div>
                          </div>
                          <div className="glass-pill rounded-xl p-3.5 text-center">
                            <div className="text-[11px] text-slate-400">Relay Cutoff</div>
                            <div className="font-mono text-xl font-bold text-emerald-400 tabular-nums">&lt;10ms</div>
                          </div>
                          <div className="glass-pill rounded-xl p-3.5 text-center">
                            <div className="text-[11px] text-slate-400">Active Fleet</div>
                            <div className="font-mono text-xl font-bold text-white tabular-nums">{machines.length} Units</div>
                          </div>
                          <div className="glass-pill rounded-xl p-3.5 text-center">
                            <div className="text-[11px] text-slate-400">ISO Standard</div>
                            <div className="font-mono text-xl font-bold text-indigo-300">{live.isoZone || 'Zone A'}</div>
                          </div>
                        </div>
                      </div>
                    </GlassCard>

                    {/* KPI Cards */}
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                      <KpiCard delay={0.02} icon={Gauge} label="Rotor Speed" value={`${live.rpm ?? 1450} RPM`} sub="Optical Tachometer" color="text-cyan-400" pct={Math.min(100, ((live.rpm ?? 1450) / 2000) * 100)} />
                      <KpiCard delay={0.06} icon={Activity} label="Vibration RMS" value={`${live.vibrationRms ?? 0.42} mm/s`} sub={live.isoZone || 'ISO Zone A'} color="text-emerald-400" pct={Math.min(100, ((live.vibrationRms ?? 0.42) / 5) * 100)} />
                      <KpiCard delay={0.1} icon={Zap} label="Kurtosis (1 kHz)" value={`${live.kurtosis ?? 3.0}`} sub={live.kurtosis > 3.5 ? 'Impact Spall!' : 'Gaussian ~3.0'} color={live.kurtosis > 3.5 ? 'text-red-400' : 'text-amber-400'} pct={Math.min(100, ((live.kurtosis ?? 3.0) / 7) * 100)} />
                      <KpiCard delay={0.14} icon={Thermometer} label="Bearing Temp" value={`${Number(live.temperature ?? 31.5).toFixed(1)} °C`} sub="DS18B20 Probe" color="text-rose-400" pct={Math.min(100, ((live.temperature ?? 31.5) / 90) * 100)} />
                      <KpiCard delay={0.18} icon={BrainCircuit} label="Autoencoder MSE" value={`${live.anomalyScore ?? 0.01}`} sub={`Conf: ${live.confidence ?? 5}%`} color="text-violet-400" pct={live.confidence ?? 5} />
                    </div>

                    {/* 3D Twin + Fault Injection */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                      <div className="lg:col-span-2 h-[460px]">
                        <Suspense fallback={<TwinLoader />}>
                          <MotorTwin3D
                            telemetry={live}
                            designConfig={selectedMachine?.designConfig}
                            onSelectComponent={(comp) => {
                              handleAskCopilot(comp);
                              setActiveTab('twin');
                            }}
                          />
                        </Suspense>
                      </div>
                      <GlassCard className="p-4 max-h-[600px] overflow-y-auto flex flex-col justify-between space-y-3">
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
                                    : 'border-slate-800/80 bg-slate-950/50 text-slate-300 hover:border-slate-600'
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="glass-pill rounded-xl p-3.5 text-xs">
                          <div className="font-semibold text-slate-400 uppercase tracking-wider text-[10px]">Active AI Diagnosis</div>
                          <div className="mt-1 font-medium text-cyan-300">{live.faultType || 'Nominal Baseline Operation'}</div>
                        </div>
                      </GlassCard>
                    </div>

                    <TelemetryCharts history={history} />
                  </>
                )}

                {/* 2. 3D DIGITAL TWIN (INTEGRATED WORKSPACE) */}
                {activeTab === 'twin' && (
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
                    <div className="lg:col-span-3 h-[600px]">
                      <Suspense fallback={<TwinLoader />}>
                        <MotorTwin3D telemetry={live} designConfig={selectedMachine?.designConfig} onSelectComponent={handleAskCopilot} />
                      </Suspense>
                    </div>
                    <GlassCard className="p-4 max-h-[600px] overflow-y-auto flex flex-col justify-between space-y-3">
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-base font-bold text-white">Spatial Twin Inspector</h3>
                          <span className="glass-pill rounded-full px-2 py-0.5 text-[10px] font-mono text-cyan-300">
                            {selectedComponent.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">
                          Click any 3D component or select below to inspect live telemetry and run grounded AI diagnostics without leaving the twin.
                        </p>

                        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                          {[
                            { id: 'DRIVE_END_BEARING', label: 'DE Bearing', val: `${Math.round((live.componentHeat?.driveBearing ?? 0.12) * 100)}%` },
                            { id: 'NON_DRIVE_BEARING', label: 'NDE Bearing', val: `${Math.round((live.componentHeat?.nonDriveBearing ?? 0.1) * 100)}%` },
                            { id: 'STATOR_WINDING', label: 'Stator Core', val: `${Math.round((live.componentHeat?.stator ?? 0.18) * 100)}%` },
                            { id: 'ROTOR_SHAFT', label: 'Rotor Shaft', val: `${live.rpm ?? 1450} RPM` }
                          ].map((c) => (
                            <button
                              key={c.id}
                              onClick={() => handleAskCopilot(c.id)}
                              className={`rounded-xl border p-2 text-left transition ${
                                selectedComponent === c.id
                                  ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                                  : 'border-slate-800 bg-slate-950/50 text-slate-300 hover:border-slate-600'
                              }`}
                            >
                              <div className="text-[10px] text-slate-400">{c.label}</div>
                              <div className="font-mono font-bold tabular-nums">{c.val}</div>
                            </button>
                          ))}
                        </div>

                        {/* Contextual Component Sensor Telemetry */}
                        <div className="glass-pill rounded-xl p-3 text-xs space-y-1.5">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">Contextual Sensor Feed</div>
                          {selectedComponent === 'STATOR_WINDING' ? (
                            <>
                              <div className="flex justify-between"><span className="text-slate-400">Winding Temp</span><span className="font-mono text-rose-400">{live.temperature ?? 31.5} °C</span></div>
                              <div className="flex justify-between"><span className="text-slate-400">Phase Current</span><span className="font-mono text-emerald-400">{live.current ?? 0.35} A</span></div>
                            </>
                          ) : selectedComponent === 'ROTOR_SHAFT' ? (
                            <>
                              <div className="flex justify-between"><span className="text-slate-400">Angular Speed</span><span className="font-mono text-cyan-300">{live.rpm ?? 1450} RPM</span></div>
                              <div className="flex justify-between"><span className="text-slate-400">Vibration RMS</span><span className="font-mono text-emerald-400">{live.vibrationRms ?? 0.42} mm/s</span></div>
                            </>
                          ) : (
                            <>
                              <div className="flex justify-between"><span className="text-slate-400">Vibration RMS</span><span className="font-mono text-cyan-300">{live.vibrationRms ?? 0.42} mm/s</span></div>
                              <div className="flex justify-between"><span className="text-slate-400">Kurtosis / Crest</span><span className="font-mono text-amber-300">{live.kurtosis ?? 3.0} / {live.crestFactor ?? 2.8}</span></div>
                            </>
                          )}
                        </div>

                        {copilotData && (
                          <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/30 p-3.5 text-xs space-y-1.5">
                            <div className="font-bold text-cyan-300">AI Copilot Finding</div>
                            <p className="text-slate-200 leading-relaxed">{copilotData.diagnosis}</p>
                            <p className="text-emerald-300 font-medium">{copilotData.recommendation}</p>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2">
                        <button
                          onClick={() => handleAskCopilot(selectedComponent)}
                          className="rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-2.5 py-2 text-[11px] font-bold text-white whitespace-nowrap hover:scale-[1.02] transition"
                        >
                          Diagnose Part
                        </button>
                        <button
                          onClick={async () => {
                            if (!selectedMachine) return;
                            const created = await api.createMaintenance({
                              machineId: selectedMachine.id,
                              machineName: selectedMachine.name,
                              task: `Inspect ${selectedComponent.replace(/_/g, ' ')}`,
                              priority: live.status === 'CRITICAL' ? 'HIGH' : 'MEDIUM'
                            });
                            setMaintenance((prev) => [created, ...prev]);
                            setActiveTab('maintenance');
                          }}
                          className="glass-pill rounded-xl px-2.5 py-2 text-[11px] font-semibold text-slate-200 whitespace-nowrap hover:border-cyan-400/50 transition"
                        >
                          Work Order
                        </button>
                      </div>
                    </GlassCard>
                  </div>
                )}

                {/* 2B. INDUSTRIAL DESIGN STUDIO */}
                {activeTab === 'studio' && (
                  <Suspense fallback={<TwinLoader />}>
                    <DesignStudio
                      designs={designs}
                      onDesignsChange={setDesigns}
                      onTwinRegistered={(machine) => {
                        setMachines((prev) => {
                          const exists = prev.some((m) => m.id === machine.id);
                          return exists ? prev.map((m) => (m.id === machine.id ? machine : m)) : [...prev, machine];
                        });
                        setSelectedId(machine.id);
                        setActiveTab('twin');
                      }}
                    />
                  </Suspense>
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
                    <GlassCard tilt={false} className="p-5">
                      <h3 className="mb-3 text-sm font-bold text-white">Register New Industrial Asset</h3>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
                        <input placeholder="Motor Name" value={newMachine.name} onChange={(e) => setNewMachine({ ...newMachine, name: e.target.value })} className="glass-input rounded-xl px-3 py-2 text-sm" />
                        <input placeholder="Asset Type" value={newMachine.type} onChange={(e) => setNewMachine({ ...newMachine, type: e.target.value })} className="glass-input rounded-xl px-3 py-2 text-sm" />
                        <input placeholder="Location / Bay" value={newMachine.location} onChange={(e) => setNewMachine({ ...newMachine, location: e.target.value })} className="glass-input rounded-xl px-3 py-2 text-sm" />
                        <input type="number" placeholder="Rated RPM" value={newMachine.ratedRpm} onChange={(e) => setNewMachine({ ...newMachine, ratedRpm: e.target.value })} className="glass-input rounded-xl px-3 py-2 text-sm" />
                        <button
                          onClick={async () => {
                            if (!newMachine.name) return;
                            const created = await api.createMachine(newMachine);
                            setMachines((prev) => [...prev, created]);
                            setNewMachine({ name: '', type: '', location: '', ratedRpm: 1450, ratedCurrent: 1.5 });
                          }}
                          className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:scale-[1.02] transition"
                        >
                          <Plus className="h-4 w-4" /> Add Motor
                        </button>
                      </div>
                    </GlassCard>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {machines.map((m, idx) => (
                        <GlassCard key={m.id} delay={idx * 0.05} className="p-5 space-y-3">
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
                              className="text-slate-500 hover:text-red-400 transition"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="flex items-center justify-between pt-2 text-xs">
                            <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${statusBadgeColor(m.status)}`}>{m.status}</span>
                            <span className="text-slate-300 tabular-nums">Health: <b>{m.healthScore}%</b> | RUL: <b>{m.rulHours}h</b></span>
                          </div>
                        </GlassCard>
                      ))}
                    </div>
                  </div>
                )}

                {/* 5. AI DIAGNOSTICS & WHAT-IF SANDBOX */}
                {activeTab === 'ai' && (
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <GlassCard className="p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-white">Grounded RAG Operations Copilot</h3>
                        <button
                          onClick={() => handleAskCopilot()}
                          className="rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:scale-[1.02] transition"
                        >
                          Run Live Diagnosis
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="glass-pill rounded-xl p-3.5">
                          <div className="text-slate-400">PyTorch Autoencoder MSE</div>
                          <div className="mt-1 font-mono text-2xl font-bold text-violet-400 tabular-nums">{live.anomalyScore ?? 0.012}</div>
                        </div>
                        <div className="glass-pill rounded-xl p-3.5">
                          <div className="text-slate-400">Diagnostic Confidence</div>
                          <div className="mt-1 font-mono text-2xl font-bold text-cyan-400 tabular-nums">{live.confidence ?? 94.2}%</div>
                        </div>
                      </div>
                      {copilotData ? (
                        <div className="rounded-xl border border-cyan-500/30 bg-slate-950/75 p-4 text-sm space-y-2">
                          <div className="text-xs font-bold uppercase tracking-wider text-cyan-400">{copilotData.standardReference}</div>
                          <p className="text-slate-200">{copilotData.diagnosis}</p>
                          <p className="text-emerald-400 font-medium">Recommendation: {copilotData.recommendation}</p>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400">Click "Run Live Diagnosis" to synthesize live telemetry with ISO 10816 standards.</p>
                      )}
                    </GlassCard>

                    <GlassCard className="p-5 space-y-4">
                      <h3 className="text-base font-bold text-white">Physics-Informed What-If Simulation Lab</h3>
                      <div className="space-y-3 text-xs">
                        <div>
                          <div className="flex justify-between mb-1"><span>Additional Mechanical Load</span><span className="font-mono font-bold text-cyan-400">+{whatIfParams.loadPercent}%</span></div>
                          <input type="range" min="0" max="100" value={whatIfParams.loadPercent} onChange={(e) => handleWhatIfChange('loadPercent', e.target.value)} className="w-full accent-cyan-500" />
                        </div>
                        <div>
                          <div className="flex justify-between mb-1"><span>Ambient Shop-Floor Temp</span><span className="font-mono font-bold text-amber-400">{whatIfParams.ambientTemp}°C</span></div>
                          <input type="range" min="20" max="55" value={whatIfParams.ambientTemp} onChange={(e) => handleWhatIfChange('ambientTemp', e.target.value)} className="w-full accent-amber-500" />
                        </div>
                        <div>
                          <div className="flex justify-between mb-1"><span>Simulated Bearing Wear</span><span className="font-mono font-bold text-rose-400">{whatIfParams.bearingWear}%</span></div>
                          <input type="range" min="0" max="100" value={whatIfParams.bearingWear} onChange={(e) => handleWhatIfChange('bearingWear', e.target.value)} className="w-full accent-rose-500" />
                        </div>
                      </div>

                      {whatIfResult && (
                        <>
                          <div className="grid grid-cols-3 gap-2 text-xs">
                            <div className="glass-pill rounded-xl p-3">
                              <div className="text-slate-400">Projected Temp</div>
                              <div className="font-mono text-base font-bold text-rose-400 tabular-nums">{whatIfResult.predictedSteadyTemp}°C</div>
                            </div>
                            <div className="glass-pill rounded-xl p-3">
                              <div className="text-slate-400">Projected Vib</div>
                              <div className="font-mono text-base font-bold text-cyan-400 tabular-nums">{whatIfResult.predictedVibration} mm/s</div>
                            </div>
                            <div className="glass-pill rounded-xl p-3">
                              <div className="text-slate-400">Time to Seizure</div>
                              <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                                {whatIfResult.minutesToCritical ? `${whatIfResult.minutesToCritical} min` : 'Safe'}
                              </div>
                            </div>
                          </div>
                          <div className="h-44">
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={whatIfResult.curve}>
                                <CartesianGrid strokeDasharray="3 3" stroke="rgba(51,65,85,0.4)" />
                                <XAxis dataKey="minute" stroke="#64748b" fontSize={11} />
                                <YAxis stroke="#64748b" fontSize={11} />
                                <Tooltip contentStyle={{ backgroundColor: 'rgba(2,6,23,0.85)', borderColor: 'rgba(148,163,184,0.2)', borderRadius: '12px', fontSize: '12px' }} />
                                <Line type="monotone" dataKey="temp" name="Temp (°C)" stroke="#ef4444" strokeWidth={2} />
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                        </>
                      )}
                    </GlassCard>
                  </div>
                )}

                {/* 6. ALERTS & EVENTS */}
                {activeTab === 'alerts' && (
                  <GlassCard tilt={false} className="p-5 space-y-3">
                    <h3 className="text-base font-bold text-white">ISO 10816 Incident & Alert Log</h3>
                    <div className="space-y-2">
                      {alerts.map((a) => (
                        <div key={a.id} className="glass-pill flex flex-wrap items-center justify-between gap-2 rounded-xl p-3.5 text-sm">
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
                              className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 transition"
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
                  </GlassCard>
                )}

                {/* 7. MAINTENANCE */}
                {activeTab === 'maintenance' && (
                  <div className="space-y-4">
                    <GlassCard tilt={false} className="flex flex-col sm:flex-row gap-3 p-4">
                      <input
                        placeholder="Work order task (e.g., Replace Drive-End Bearing 6204)"
                        value={newTask.task}
                        onChange={(e) => setNewTask({ ...newTask, task: e.target.value })}
                        className="glass-input flex-1 rounded-xl px-3 py-2 text-sm"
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
                        className="rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:scale-[1.02] transition"
                      >
                        Create Work Order
                      </button>
                    </GlassCard>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {maintenance.map((item, idx) => (
                        <GlassCard key={item.id} delay={idx * 0.04} className="p-4 flex justify-between items-center">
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
                            className={`rounded-xl border px-3 py-1 text-xs font-bold transition ${
                              item.status === 'COMPLETED'
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {item.status}
                          </button>
                        </GlassCard>
                      ))}
                    </div>
                  </div>
                )}

                {/* 8. REPORTS & ANALYTICS */}
                {activeTab === 'reports' && reportSummary && (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-lg font-bold text-white">Plant Reliability & Audit Summary</h3>
                      <a
                        href="/api/reports/export"
                        className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:scale-[1.02] transition"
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
                  <GlassCard tilt={false} className="max-w-2xl p-6 space-y-4">
                    <h3 className="text-base font-bold text-white">Edge MQTT & Sensor Calibration</h3>
                    <div className="space-y-3 text-sm">
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">MQTT Broker URL</label>
                        <input value={settings.mqttBrokerUrl} onChange={(e) => setSettings({ ...settings, mqttBrokerUrl: e.target.value })} className="glass-input w-full rounded-xl px-3 py-2" />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-slate-400 mb-1">Sampling Rate (Hz)</label>
                          <input type="number" value={settings.samplingRateHz} onChange={(e) => setSettings({ ...settings, samplingRateHz: Number(e.target.value) })} className="glass-input w-full rounded-xl px-3 py-2" />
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
                            className="glass-input w-full rounded-xl px-3 py-2"
                          />
                        </div>
                      </div>
                      <button
                        onClick={async () => {
                          const updated = await api.updateSettings(settings);
                          setSettings(updated);
                        }}
                        className="rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:scale-[1.02] transition"
                      >
                        Save Configuration
                      </button>
                    </div>
                  </GlassCard>
                )}
              </motion.div>
            </AnimatePresence>

            {/* Multi-Column Glass Footer */}
            <footer className="glass-panel mt-8 rounded-2xl p-5 text-xs text-slate-400">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="flex items-center gap-3">
                  <img src="/nexustwin-logo.svg" alt="NexusTwin AI" className="h-8 w-8" />
                  <div>
                    <div className="font-bold text-slate-200">NexusTwin AI • Team AuraTech</div>
                    <div className="text-[11px] text-slate-500">CIH 4.0 Deep-Tech Industrial Digital Twin</div>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-slate-300">Architecture</div>
                  <div className="text-[11px] text-slate-500">ESP32 FreeRTOS 1 kHz DSP • MQTT QoS 1 • Socket.IO • WebGL GLSL</div>
                </div>
                <div className="md:text-right space-y-1">
                  <div className="font-semibold text-slate-300">Safety Standard</div>
                  <div className="text-[11px] text-slate-500">ISO 10816-3 Compliant • Autonomous &lt;10ms Relay Interlock</div>
                </div>
              </div>
            </footer>
          </main>
        </div>
      </div>

      {/* Operator Auth Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel w-full max-w-md rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Operator Sign In</h3>
              <button onClick={() => setShowAuthModal(false)} className="text-slate-400 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <p className="text-xs text-slate-400">Demo accounts: <code className="text-cyan-300">admin@nexustwin.ai</code> / <code className="text-cyan-300">admin123</code></p>
            {loginError && <div className="rounded-lg bg-red-500/15 border border-red-500/40 px-3 py-2 text-xs text-red-300">{loginError}</div>}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setLoginError('');
                try {
                  const res = await api.login(loginForm.email, loginForm.password);
                  localStorage.setItem('nexustwin_token', res.token);
                  setAuthUser(res.user);
                  setShowAuthModal(false);
                } catch (err) {
                  setLoginError(err.message);
                }
              }}
              className="space-y-3"
            >
              <input
                type="email"
                placeholder="Email"
                value={loginForm.email}
                onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                required
              />
              <input
                type="password"
                placeholder="Password"
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                required
              />
              <button type="submit" className="w-full rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 py-2.5 text-sm font-bold text-white">
                Authenticate Session
              </button>
            </form>
          </div>
        </div>
      )}
    </MotionConfig>
  );
}

function TwinLoader() {
  return (
    <div className="glass-panel flex h-full min-h-[420px] items-center justify-center rounded-2xl text-xs text-cyan-300">
      Initializing WebGL Spatial Digital Twin...
    </div>
  );
}

function KpiCard({ icon: Icon, label, value, sub, color, pct, delay = 0 }) {
  return (
    <GlassCard delay={delay} className="p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-400">{label}</span>
        <Icon className={`h-4 w-4 ${color}`} />
      </div>
      <div className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${color}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
      {typeof pct === 'number' && (
        <div className="mt-2.5 h-1 w-full rounded-full bg-slate-800/90 overflow-hidden">
          <div className="h-full rounded-full bg-current opacity-85 transition-all duration-300" style={{ width: `${Math.max(4, Math.min(100, pct))}%` }} />
        </div>
      )}
    </GlassCard>
  );
}
