import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  Activity, Box, Cpu, Factory, BrainCircuit, Bell, Wrench,
  FileBarChart2, Settings as SettingsIcon, ShieldAlert, RotateCcw,
  Zap, Thermometer, Gauge, Plus, Trash2, CheckCircle2, Download,
  Sliders, Radio, Menu, X, ArrowUpRight, Layers, Search,
  ChevronLeft, ChevronRight, LogOut, Clock, ChevronDown, ShieldCheck, Eye, EyeOff
} from 'lucide-react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip
} from 'recharts';
import { api, socket, connectSocket } from './services/api';
import TelemetryCharts from './components/charts/TelemetryCharts';
import GlassCard from './components/common/GlassCard';
import TurnstileWidget from './components/auth/TurnstileWidget';

const MotorTwin3D = lazy(() => import('./components/3d/MotorTwin3D'));
const DesignStudio = lazy(() => import('./components/studio/DesignStudio'));
const WokwiSimulator = lazy(() => import('./components/simulation/WokwiSimulator'));

const NAV_GROUPS = [
  {
    group: 'OVERVIEW',
    items: [
      { id: 'overview', label: 'Command Center', icon: Factory }
    ]
  },
  {
    group: 'DIGITAL TWIN',
    items: [
      { id: 'twin', label: 'Digital Twin Viewer', icon: Box },
      { id: 'studio', label: 'Design Studio', icon: Layers },
      { id: 'fleet', label: 'Asset Explorer', icon: Cpu }
    ]
  },
  {
    group: 'OPERATIONS',
    items: [
      { id: 'monitoring', label: 'Live Monitoring', icon: Activity },
      { id: 'wokwi', label: 'Wokwi HIL Sim', icon: Cpu },
      { id: 'maintenance', label: 'Maintenance', icon: Wrench }
    ]
  },
  {
    group: 'INTELLIGENCE',
    items: [
      { id: 'ai', label: 'AI Diagnostics', icon: BrainCircuit }
    ]
  },
  {
    group: 'MANAGEMENT',
    items: [
      { id: 'alerts', label: 'Alerts & Events', icon: Bell },
      { id: 'reports', label: 'Reports & Analytics', icon: FileBarChart2 },
      { id: 'settings', label: 'Settings', icon: SettingsIcon }
    ]
  }
];

function LiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="hidden xl:flex items-center gap-1.5 text-xs text-[#897D70] tabular-nums">
      <Clock className="h-3.5 w-3.5 text-[#C49A52]" />
      <span>{now.toLocaleDateString()} {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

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
  const [syncError, setSyncError] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [selectedComponent, setSelectedComponent] = useState('DRIVE_END_BEARING');
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState('login');
  const [loginForm, setLoginForm] = useState({ name: '', email: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [designs, setDesigns] = useState([]);

  const loadInitialData = async (userRole) => {
    const canReadUserSettings = ['Admin', 'Super Admin', 'Reliability Engineer'].includes(userRole);
    const results = await Promise.allSettled([
      api.getMachines(),
      api.getAlerts(),
      api.getMaintenance(),
      api.getReportSummary(),
      canReadUserSettings ? api.getSettings() : Promise.resolve(null),
      api.getDesigns()
    ]);

    const [machinesResult, alertsResult, maintenanceResult, reportsResult, settingsResult, designsResult] = results;
    if (machinesResult.status === 'fulfilled') {
      const list = machinesResult.value;
      setMachines(list);
      if (list.length && !list.find((machine) => machine.id === selectedId)) setSelectedId(list[0].id);
    }
    if (alertsResult.status === 'fulfilled') setAlerts(alertsResult.value);
    if (maintenanceResult.status === 'fulfilled') setMaintenance(maintenanceResult.value);
    if (reportsResult.status === 'fulfilled') setReportSummary(reportsResult.value);
    if (settingsResult.status === 'fulfilled') setSettings(settingsResult.value);
    if (designsResult.status === 'fulfilled') setDesigns(designsResult.value);

    const failures = results.filter((result) => result.status === 'rejected');
    setSyncError(failures.length > 0);
    if (failures.length) console.error('Some dashboard modules failed to load:', failures.map((item) => item.reason));
  };

  useEffect(() => {
    const token = localStorage.getItem('nexustwin_token');
    if (token) {
      api.getMe()
        .then((r) => {
          setAuthUser(r.user);
          connectSocket(localStorage.getItem('nexustwin_token'));
          loadInitialData(r.user?.role);
          if (['Admin', 'Super Admin', 'Reliability Engineer', 'Operator'].includes(r.user?.role)) {
            api.runWhatIf(whatIfParams).then(setWhatIfResult).catch(() => {});
          }
        })
        .catch(() => {
          localStorage.removeItem('nexustwin_token');
          localStorage.removeItem('nexustwin_refresh_token');
        })
        .finally(() => setAuthLoading(false));
    } else {
      setAuthLoading(false);
    }

    const handleSocketConnect = () => { setWsConnected(true); setSyncError(false); };
    const handleSocketDisconnect = () => setWsConnected(false);
    const handleTelemetry = (pkt) => {
      if (!pkt?.machineId) return;
      const timestamp = pkt.timestamp || new Date().toISOString();
      const timeLabel = new Date(timestamp).toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' });
      setTelemetryMap((prev) => ({ ...prev, [pkt.machineId]: { ...pkt, timestamp } }));
      setHistoryMap((prev) => {
        const list = prev[pkt.machineId] || [];
        if (list.some((item) => item.timestamp === timestamp)) return prev;
        return { ...prev, [pkt.machineId]: [...list.slice(-29), { ...pkt, timestamp, time: timeLabel }] };
      });
    };
    const handleMachineUpdated = (updated) => {
      setMachines((prev) => prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)));
    };
    const handleNewAlert = (alert) => {
      setAlerts((prev) => prev.some((item) => item.id === alert.id) ? prev : [alert, ...prev].slice(0, 50));
    };

    socket.on('connect', handleSocketConnect);
    socket.on('disconnect', handleSocketDisconnect);
    socket.on('telemetry', handleTelemetry);
    socket.on('machine_updated', handleMachineUpdated);
    socket.on('new_alert', handleNewAlert);

    return () => {
      socket.off('connect', handleSocketConnect);
      socket.off('disconnect', handleSocketDisconnect);
      socket.off('telemetry', handleTelemetry);
      socket.off('machine_updated', handleMachineUpdated);
      socket.off('new_alert', handleNewAlert);
    };
  }, []);

  // HTTP polling fallback when WebSocket is disconnected
  useEffect(() => {
    if (!authUser || wsConnected) return;
    const timer = setInterval(async () => {
      try {
        const list = await api.getMachines();
        setMachines(list);
        setSyncError(false);
        const nextTelemetry = {};
        setHistoryMap((prev) => {
          const updatedHistory = { ...prev };
          list.forEach((m) => {
            if (m.latest) {
              const timestamp = m.latest.timestamp || new Date().toISOString();
              nextTelemetry[m.id] = { ...m.latest, timestamp };
              const arr = updatedHistory[m.id] || [];
              if (arr.some((item) => item.timestamp === timestamp)) return;
              const timeLabel = new Date(timestamp).toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' });
              updatedHistory[m.id] = [...arr.slice(-29), { ...m.latest, timestamp, time: timeLabel }];
            }
          });
          return updatedHistory;
        });
        setTelemetryMap((prev) => ({ ...prev, ...nextTelemetry }));
      } catch {
        setSyncError(true);
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [authUser, wsConnected]);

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

  const statusBadgeClass = (status) => {
    if (status === 'CRITICAL' || status === 'DEVICE_OFFLINE') return 'bg-[#A64B3B]/15 text-[#A64B3B] border-[#A64B3B]/40';
    if (status === 'WARNING' || status === 'STALE_DATA' || status === 'SENSOR_FAULT') return 'bg-[#B8862D]/15 text-[#9A6E1C] border-[#B8862D]/40';
    if (status === 'ADVISORY' || status === 'WAITING_FOR_DEVICE') return 'bg-[#C49A52]/20 text-[#7A5922] border-[#C49A52]/50';
    if (status === 'SAFE_STANDBY') return 'bg-[#6E7169]/15 text-[#33271F] border-[#6E7169]/40';
    return 'bg-[#4E6E52]/15 text-[#4E6E52] border-[#4E6E52]/40';
  };

  const unackCount = alerts.filter((a) => !a.acknowledged).length;
  const role = authUser?.role || 'Viewer';
  const canManageAssets = ['Admin', 'Super Admin', 'Reliability Engineer'].includes(role);
  const canDeleteAssets = ['Admin', 'Super Admin'].includes(role);
  const canChangeSettings = ['Admin', 'Super Admin'].includes(role);
  const canExportReports = ['Admin', 'Super Admin', 'Reliability Engineer'].includes(role);
  const canReadSettings = ['Admin', 'Super Admin', 'Reliability Engineer'].includes(role);

  const activeNavMeta = (() => {
    for (const g of NAV_GROUPS) {
      const found = g.items.find((i) => i.id === activeTab);
      if (found) return { group: g.group, label: found.label };
    }
    return { group: 'OVERVIEW', label: 'Command Center' };
  })();

  const connectionBadge = syncError
    ? { label: 'Offline', dot: 'bg-[#A64B3B]', text: 'text-[#A64B3B]' }
    : wsConnected
    ? { label: 'System Online', dot: 'bg-[#4E6E52]', text: 'text-[#4E6E52]' }
    : { label: 'Data Syncing', dot: 'bg-[#B8862D]', text: 'text-[#9A6E1C]' };

  const renderSidebarContent = (onSelect, collapsed = false) => (
    <>
      <div className={`mb-5 flex items-center ${collapsed ? 'justify-center' : 'justify-between'} px-1`}>
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/nexustwin-logo.svg"
            alt="NexusTwin AI Logo"
            className="h-10 w-10 shrink-0 rounded-xl shadow-md"
          />
          {!collapsed && (
            <div className="truncate">
              <h1 className="font-display text-base font-bold text-[#FFF9EE] tracking-tight">NexusTwin AI</h1>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-[#C49A52]">
                Team AuraTech
              </p>
            </div>
          )}
        </div>
        {!onSelect && (
          <button
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden lg:flex h-7 w-7 items-center justify-center rounded-lg bg-[#3F2C23] text-[#D8C9B4] hover:text-[#FFF9EE] border border-[#6A4D3E]"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto space-y-4 pr-1">
        {NAV_GROUPS.map((grp) => {
          const visibleItems = grp.items.filter((item) => item.id !== 'settings' || canReadSettings);
          if (!visibleItems.length) return null;
          return (
          <div key={grp.group}>
            {!collapsed && (
              <div className="px-2.5 mb-1.5 text-[10px] font-bold tracking-widest text-[#C49A52]/85 uppercase">
                {grp.group}
              </div>
            )}
            <div className="space-y-1">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      onSelect?.();
                    }}
                    title={collapsed ? item.label : undefined}
                    className={`relative flex w-full items-center ${collapsed ? 'justify-center px-2' : 'justify-between px-3'} py-2.5 rounded-xl text-sm font-medium transition-all ${
                      active
                        ? 'bg-[#3F2C23] text-[#FFF9EE] border border-[#C49A52]/55 shadow-[inset_0_2px_4px_rgba(0,0,0,0.3)]'
                        : 'text-[#E8DECE]/80 hover:bg-[#3F2C23]/60 hover:text-[#FFF9EE]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#C49A52]' : 'text-[#D8C9B4]/80'}`} />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && item.id === 'alerts' && unackCount > 0 && (
                      <span className="rounded-full bg-[#A64B3B] px-2 py-0.5 text-[10px] font-bold text-[#FFF9EE]">
                        {unackCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          );
        })}
      </nav>

      {/* Bottom User & System Panel */}
      <div className="mt-4 rounded-xl bg-[#3F2C23] border border-[#6A4D3E]/70 p-3 text-xs space-y-2 shadow-inner">
        {!collapsed ? (
          <>
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#C49A52] text-[#33271F] font-bold">
                {(authUser?.name || 'U')[0].toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-[#FFF9EE]">{authUser?.name}</div>
                <div className="truncate text-[10px] text-[#C49A52] font-medium">{authUser?.role}</div>
              </div>
            </div>
            <div className="pt-2 border-t border-[#50382C] flex items-center justify-between text-[11px] text-[#D8C9B4]">
              <span>Protocol</span>
              <span className="font-semibold text-[#FFF9EE]">
                {settings?.mqttConnected ? 'MQTT QoS 1' : 'Sim Engine'}
              </span>
            </div>
          </>
        ) : (
          <div className="flex justify-center">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#C49A52] text-[#33271F] font-bold">
              {(authUser?.name || 'U')[0].toUpperCase()}
            </div>
          </div>
        )}
      </div>
    </>
  );

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F2EBDD] text-[#50382C] text-sm font-medium">
        Verifying secure NexusTwin AI session...
      </div>
    );
  }

  if (!authUser) {
    const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F2EBDD] p-4">
        <div className="skeuo-card w-full max-w-md rounded-2xl p-7 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <img src="/nexustwin-logo.svg" alt="NexusTwin AI" className="h-12 w-12 rounded-xl shadow" />
              <div>
                <h1 className="font-display text-xl font-bold text-[#33271F]">NexusTwin AI</h1>
                <p className="text-xs font-medium text-[#897D70]">Industrial Digital Twin • Team AuraTech</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#D8C9B4] bg-[#FFF9EE] px-2.5 py-1 text-[10px] font-bold text-[#4E6E52]">
              <ShieldCheck className="h-3.5 w-3.5" /> Supabase + CF
            </span>
          </div>

          <div className="flex gap-1.5 rounded-xl p-1 skeuo-panel-inset text-xs">
            <button
              type="button"
              onClick={() => { setAuthMode('login'); setLoginError(''); setAuthNotice(''); setTurnstileToken(''); }}
              className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                authMode === 'login' ? 'bg-[#FFF9EE] text-[#33271F] shadow-sm border border-[#D8C9B4]' : 'text-[#897D70]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode('register'); setLoginError(''); setAuthNotice(''); setTurnstileToken(''); }}
              className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                authMode === 'register' ? 'bg-[#FFF9EE] text-[#33271F] shadow-sm border border-[#D8C9B4]' : 'text-[#897D70]'
              }`}
            >
              Create Account
            </button>
          </div>

          {loginError && (
            <div className="rounded-xl bg-[#A64B3B]/15 border border-[#A64B3B]/40 px-3 py-2 text-xs font-medium text-[#A64B3B]">{loginError}</div>
          )}

          {authNotice && (
            <div className="rounded-xl bg-[#4E6E52]/15 border border-[#4E6E52]/40 px-3 py-2 text-xs font-medium text-[#4E6E52]">{authNotice}</div>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setLoginError('');
              setAuthNotice('');
              if (turnstileSiteKey && !turnstileToken) {
                setLoginError('Please complete the Cloudflare Turnstile verification first.');
                return;
              }
              setAuthSubmitting(true);
              try {
                const res = authMode === 'login'
                  ? await api.login(loginForm.email, loginForm.password, turnstileToken)
                  : await api.register(loginForm.name, loginForm.email, loginForm.password, turnstileToken);
                if (res?.requiresEmailConfirmation) {
                  setAuthNotice(`Account created for ${res.email}. Check your inbox to confirm your email, then sign in.`);
                  setAuthMode('login');
                  return;
                }
                setAuthUser(res.user);
                loadInitialData(res.user?.role);
                if (['Admin', 'Super Admin', 'Reliability Engineer', 'Operator'].includes(res.user?.role)) {
                  api.runWhatIf(whatIfParams).then(setWhatIfResult).catch(() => {});
                }
              } catch (err) {
                setLoginError(err.message);
              } finally {
                setAuthSubmitting(false);
              }
            }}
            className="space-y-3"
          >
            {authMode === 'register' && (
              <input
                type="text"
                placeholder="Full Name"
                value={loginForm.name}
                onChange={(e) => setLoginForm({ ...loginForm, name: e.target.value })}
                className="skeuo-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                required
              />
            )}
            <input
              type="email"
              placeholder="Work Email Address"
              value={loginForm.email}
              onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
              className="skeuo-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              required
            />
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Password (min 6 chars)"
                minLength={6}
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                className="skeuo-input w-full rounded-xl px-3.5 py-2.5 pr-10 text-sm"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#897D70] hover:text-[#33271F]"
                aria-label="Toggle password visibility"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {turnstileSiteKey && (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                action={authMode}
                onVerify={(tok) => setTurnstileToken(tok)}
                onExpire={() => setTurnstileToken('')}
                onError={() => setTurnstileToken('')}
              />
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="skeuo-btn-primary w-full rounded-xl py-2.5 text-sm font-bold disabled:opacity-60"
            >
              {authSubmitting
                ? 'Verifying...'
                : authMode === 'login'
                  ? 'Sign In to NexusTwin'
                  : 'Create NexusTwin Account'}
            </button>
          </form>

          <p className="text-center text-[11px] text-[#897D70]">
            Protected by Cloudflare Turnstile • Authenticated &amp; persisted via Supabase Postgres
          </p>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen bg-[#F2EBDD] text-[#33271F] overflow-x-hidden">
        {/* Desktop Chocolate-Brown Skeuomorphic Sidebar */}
        <aside className={`skeuo-sidebar hidden lg:flex ${sidebarCollapsed ? 'w-20' : 'w-64'} shrink-0 p-4 flex-col transition-all duration-200`}>
          {renderSidebarContent(null, sidebarCollapsed)}
        </aside>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 lg:hidden bg-[#33271F]/50 backdrop-blur-xs flex"
            >
              <motion.aside
                initial={{ x: -280 }}
                animate={{ x: 0 }}
                exit={{ x: -280 }}
                transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                className="skeuo-sidebar w-72 p-4 flex flex-col h-full"
              >
                <div className="flex justify-end mb-2">
                  <button
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-lg p-1.5 bg-[#3F2C23] text-[#FFF9EE]"
                    aria-label="Close navigation"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                {renderSidebarContent(() => setMobileMenuOpen(false), false)}
              </motion.aside>
              <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Workspace */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Navigation Bar */}
          <header className="skeuo-header sticky top-0 z-30 px-4 sm:px-6 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setMobileMenuOpen(true)}
                  className="lg:hidden skeuo-btn-secondary rounded-xl p-2"
                  aria-label="Open menu"
                >
                  <Menu className="h-5 w-5" />
                </button>

                {/* Breadcrumbs */}
                <div className="text-xs flex items-center gap-1.5 text-[#897D70]">
                  <span className="font-semibold text-[#50382C]">NexusTwin AI</span>
                  <span>/</span>
                  <span className="uppercase tracking-wider text-[10px] font-bold">{activeNavMeta.group}</span>
                  <span>/</span>
                  <span className="font-semibold text-[#33271F]">{activeNavMeta.label}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Global Search */}
                <div className="relative hidden md:block">
                  <Search className="absolute left-3 top-2 h-3.5 w-3.5 text-[#897D70]" />
                  <input
                    value={globalSearch}
                    onChange={(e) => setGlobalSearch(e.target.value)}
                    placeholder="Search assets, alerts..."
                    className="skeuo-input rounded-xl pl-8 pr-3 py-1.5 text-xs w-48"
                  />
                </div>

                <LiveClock />

                {/* Real Connection Status */}
                <div className="skeuo-panel-inset flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold">
                  <span className={`h-2 w-2 rounded-full ${connectionBadge.dot}`} />
                  <span className={connectionBadge.text}>{connectionBadge.label}</span>
                </div>

                {/* Notification Center */}
                <div className="relative">
                  <button
                    onClick={() => setNotifOpen((o) => !o)}
                    className="skeuo-btn-secondary relative rounded-xl p-2"
                    title="Notifications"
                  >
                    <Bell className="h-4 w-4 text-[#50382C]" />
                    {unackCount > 0 && (
                      <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#A64B3B] text-[9px] font-bold text-[#FFF9EE]">
                        {unackCount}
                      </span>
                    )}
                  </button>
                  {notifOpen && (
                    <div className="skeuo-card absolute right-0 mt-2 w-80 rounded-2xl p-3 z-50 space-y-2">
                      <div className="flex items-center justify-between border-b border-[#D8C9B4] pb-2">
                        <span className="font-display text-xs font-bold text-[#33271F]">Notification Center</span>
                        <button onClick={() => setNotifOpen(false)} className="text-xs text-[#897D70]">Close</button>
                      </div>
                      <div className="max-h-56 overflow-y-auto space-y-1.5">
                        {alerts.slice(0, 5).map((a) => (
                          <div key={a.id} className="skeuo-panel-inset rounded-xl p-2 text-[11px]">
                            <div className="font-bold text-[#33271F]">{a.machineName} • {a.severity}</div>
                            <div className="text-[#897D70] truncate">{a.message}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  onClick={async () => {
                    try {
                      await api.logout();
                    } catch (err) {
                      setLoginError(err.message || 'Sign-out encountered a network error.');
                    } finally {
                      setAuthUser(null);
                      setAuthMode('login');
                      setLoginError('');
                      setTurnstileToken('');
                      setMachines([]);
                      setAlerts([]);
                      setMaintenance([]);
                      setReportSummary(null);
                      setSettings(null);
                      setDesigns([]);
                    }
                  }}
                  className="skeuo-btn-secondary flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                  title="Sign Out"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#50382C]" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </div>
            </div>

            {/* Machine Selector & Operational Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E8DECE]">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedMachine?.id || ''}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="skeuo-input rounded-xl px-3 py-1.5 text-xs font-semibold text-[#33271F]"
                >
                  {machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id} — {m.name} ({m.location})
                    </option>
                  ))}
                </select>

                {selectedMachine && (
                  <button
                    onClick={handleModeToggle}
                    className={`rounded-full border px-3 py-1 text-[11px] font-bold tracking-wide transition ${
                      selectedMachine.mode === 'LIVE'
                        ? 'bg-[#4E6E52]/15 text-[#4E6E52] border-[#4E6E52]/40'
                        : 'bg-[#C49A52]/20 text-[#7A5922] border-[#C49A52]/50'
                    }`}
                  >
                    {selectedMachine.mode === 'LIVE' ? 'LIVE HARDWARE' : 'SIMULATED MODE'}
                  </button>
                )}

                <span className={`rounded-full border px-3 py-1 text-[11px] font-bold ${statusBadgeClass(live.status || selectedMachine?.status)}`}>
                  {live.status || selectedMachine?.status || 'HEALTHY'} • {live.isoZone || 'Zone A'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleSafeguard}
                  className="skeuo-btn-danger flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>Safeguard Relay Trip</span>
                </button>
                <button
                  onClick={handleReset}
                  className="skeuo-btn-secondary flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </header>

          {/* Animated View Container */}
          <main className="flex-1 p-4 sm:p-6 space-y-6">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="space-y-6"
              >
                {/* 1. INDUSTRIAL COMMAND CENTER */}
                {activeTab === 'overview' && (
                  <>
                    <GlassCard className="p-6">
                      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                        <div className="space-y-2 max-w-2xl">
                          <div className="inline-flex items-center gap-2 rounded-full bg-[#E8DECE] border border-[#D8C9B4] px-3 py-1 text-[11px] font-semibold text-[#50382C]">
                            <Factory className="h-3.5 w-3.5 text-[#C49A52]" />
                            Facility: {selectedMachine?.location || 'Nagpur MIDC Plant'} • {authUser?.role}
                          </div>
                          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#33271F]">
                            Welcome to NexusTwin AI
                          </h2>
                          <p className="text-sm text-[#897D70] leading-relaxed">
                            Your intelligent industrial operations and digital twin command center.
                          </p>
                          <div className="flex flex-wrap gap-3 pt-2">
                            <button
                              onClick={() => setActiveTab('twin')}
                              className="skeuo-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"
                            >
                              Open Digital Twin Viewer <ArrowUpRight className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => {
                                handleAskCopilot();
                                setActiveTab('ai');
                              }}
                              className="skeuo-btn-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold"
                            >
                              <BrainCircuit className="h-4 w-4 text-[#C49A52]" />
                              Run AI Diagnostics
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
                          <SummaryPill label="Total Assets" value={reportSummary?.totalMachines ?? machines.length} />
                          <SummaryPill label="Healthy Units" value={reportSummary?.healthyCount ?? 0} accent="text-[#4E6E52]" />
                          <SummaryPill label="Active Alerts" value={unackCount} accent={unackCount > 0 ? 'text-[#A64B3B]' : 'text-[#33271F]'} />
                          <SummaryPill label="Open Orders" value={reportSummary?.openWorkOrders ?? maintenance.length} />
                        </div>
                      </div>
                    </GlassCard>

                    {/* Operational KPI Cards (Real Backend Metrics) */}
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                      <KpiCard delay={0.02} icon={Gauge} label="Rotor Speed" value={live.rpm != null ? `${live.rpm} RPM` : 'N/A'} sub="Tachometer Channel" pct={live.rpm ? Math.min(100, (live.rpm / 2000) * 100) : 0} />
                      <KpiCard delay={0.05} icon={Activity} label="Vibration RMS" value={live.vibrationRms != null ? `${live.vibrationRms} mm/s` : 'N/A'} sub={live.isoZone || 'ISO 10816-3'} pct={live.vibrationRms ? Math.min(100, (live.vibrationRms / 5) * 100) : 0} />
                      <KpiCard delay={0.08} icon={Zap} label="Kurtosis" value={live.kurtosis != null ? `${live.kurtosis}` : 'N/A'} sub={live.kurtosis > 3.5 ? 'Impact Spike' : 'Gaussian ~3.0'} pct={live.kurtosis ? Math.min(100, (live.kurtosis / 7) * 100) : 0} />
                      <KpiCard delay={0.11} icon={Thermometer} label="Bearing Temp" value={live.temperature != null ? `${Number(live.temperature).toFixed(1)} °C` : 'N/A'} sub="Thermal Probe" pct={live.temperature ? Math.min(100, (live.temperature / 90) * 100) : 0} />
                      <KpiCard delay={0.14} icon={BrainCircuit} label="Anomaly Score" value={live.anomalyScore != null ? `${live.anomalyScore}` : 'N/A'} sub={`Source: ${live.mode || selectedMachine?.mode || 'SIM'}`} pct={live.confidence ?? 5} />
                    </div>

                    {/* Digital Twin Preview + Stress Lab */}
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
                      <GlassCard className="p-5 flex flex-col justify-between space-y-4">
                        <div>
                          <h3 className="font-display text-base font-bold text-[#33271F] mb-1">Simulation Fault Controls</h3>
                          <p className="text-xs text-[#897D70] mb-3">Test anomaly response in Simulated Mode</p>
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
                                className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition ${
                                  selectedMachine?.faultInjection === f.id
                                    ? 'bg-[#50382C] text-[#FFF9EE] border-[#3F2C23] shadow-sm'
                                    : 'bg-[#F7F0E3] text-[#33271F] border-[#D8C9B4] hover:border-[#C49A52]'
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="skeuo-panel-inset rounded-xl p-3.5 text-xs">
                          <div className="font-bold text-[#897D70] uppercase tracking-wider text-[10px]">Current Condition</div>
                          <div className="mt-1 font-semibold text-[#50382C]">{live.faultType || 'Nominal Baseline Operation'}</div>
                        </div>
                      </GlassCard>
                    </div>

                    <TelemetryCharts history={history} dataSource={selectedMachine?.mode === 'LIVE' ? 'LIVE' : 'SIMULATED'} />
                  </>
                )}

                {/* 2. DEDICATED DIGITAL TWIN WORKSPACE (LEFT / CENTER / RIGHT / BOTTOM) */}
                {activeTab === 'twin' && (
                  <div className="space-y-5">
                    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                      {/* LEFT PANEL: Asset Hierarchy */}
                      <GlassCard className="lg:col-span-3 p-4 space-y-3 max-h-[600px] overflow-y-auto">
                        <h3 className="font-display text-sm font-bold text-[#33271F]">Asset Hierarchy</h3>
                        <div className="space-y-2">
                          {machines
                            .filter((m) => !globalSearch || m.name.toLowerCase().includes(globalSearch.toLowerCase()))
                            .map((m) => (
                              <button
                                key={m.id}
                                onClick={() => setSelectedId(m.id)}
                                className={`w-full rounded-xl border p-2.5 text-left text-xs transition ${
                                  selectedMachine?.id === m.id
                                    ? 'bg-[#50382C] text-[#FFF9EE] border-[#3F2C23]'
                                    : 'bg-[#F7F0E3] text-[#33271F] border-[#D8C9B4] hover:border-[#C49A52]'
                                }`}
                              >
                                <div className="font-bold">{m.name}</div>
                                <div className={`text-[10px] ${selectedMachine?.id === m.id ? 'text-[#D8C9B4]' : 'text-[#897D70]'}`}>
                                  {m.id} • {m.deviceId} • {m.mode}
                                </div>
                              </button>
                            ))}
                        </div>
                      </GlassCard>

                      {/* CENTER PANEL: 3D Twin Viewport */}
                      <div className="lg:col-span-6 h-[600px]">
                        <Suspense fallback={<TwinLoader />}>
                          <MotorTwin3D telemetry={live} designConfig={selectedMachine?.designConfig} onSelectComponent={handleAskCopilot} />
                        </Suspense>
                      </div>

                      {/* RIGHT PANEL: Selected Component Details & AI */}
                      <GlassCard className="lg:col-span-3 p-4 max-h-[600px] overflow-y-auto flex flex-col justify-between space-y-3">
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <h3 className="font-display text-sm font-bold text-[#33271F]">Component Inspector</h3>
                            <span className="skeuo-panel-inset rounded-full px-2 py-0.5 text-[10px] font-semibold text-[#50382C]">
                              {selectedComponent.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                            {[
                              { id: 'DRIVE_END_BEARING', label: 'DE Bearing', val: `${Math.round((live.componentHeat?.driveBearing ?? 0.12) * 100)}%` },
                              { id: 'NON_DRIVE_BEARING', label: 'NDE Bearing', val: `${Math.round((live.componentHeat?.nonDriveBearing ?? 0.1) * 100)}%` },
                              { id: 'STATOR_WINDING', label: 'Stator Core', val: `${Math.round((live.componentHeat?.stator ?? 0.18) * 100)}%` },
                              { id: 'ROTOR_SHAFT', label: 'Rotor Shaft', val: `${live.rpm ?? 0} RPM` }
                            ].map((c) => (
                              <button
                                key={c.id}
                                onClick={() => handleAskCopilot(c.id)}
                                className={`rounded-xl border p-2 text-left transition ${
                                  selectedComponent === c.id
                                    ? 'bg-[#50382C] text-[#FFF9EE] border-[#3F2C23]'
                                    : 'bg-[#F7F0E3] text-[#33271F] border-[#D8C9B4]'
                                }`}
                              >
                                <div className={`text-[10px] ${selectedComponent === c.id ? 'text-[#D8C9B4]' : 'text-[#897D70]'}`}>{c.label}</div>
                                <div className="font-bold tabular-nums">{c.val}</div>
                              </button>
                            ))}
                          </div>

                          <div className="skeuo-panel-inset rounded-xl p-3 text-xs space-y-1.5">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#50382C]">Live Telemetry Feed</div>
                            <div className="flex justify-between"><span className="text-[#897D70]">Vibration RMS</span><span className="font-semibold text-[#33271F]">{live.vibrationRms ?? 'N/A'} mm/s</span></div>
                            <div className="flex justify-between"><span className="text-[#897D70]">Temperature</span><span className="font-semibold text-[#A64B3B]">{live.temperature != null ? `${Number(live.temperature).toFixed(1)} °C` : 'N/A'}</span></div>
                            <div className="flex justify-between"><span className="text-[#897D70]">Current</span><span className="font-semibold text-[#4E6E52]">{live.current ?? 'N/A'} A</span></div>
                          </div>

                          {copilotData && (
                            <div className="rounded-xl border border-[#C49A52] bg-[#FAF3E6] p-3 text-xs space-y-1.5">
                              <div className="font-bold text-[#50382C]">AI Insight ({copilotData.modelVersion || 'Baseline'})</div>
                              <p className="text-[#33271F] leading-relaxed">{copilotData.diagnosis}</p>
                              <p className="text-[#4E6E52] font-semibold">{copilotData.recommendation}</p>
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-2">
                          <button
                            onClick={() => handleAskCopilot(selectedComponent)}
                            className="skeuo-btn-primary rounded-xl px-2.5 py-2 text-[11px] font-bold whitespace-nowrap"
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
                            className="skeuo-btn-secondary rounded-xl px-2.5 py-2 text-[11px] font-semibold whitespace-nowrap"
                          >
                            Work Order
                          </button>
                        </div>
                      </GlassCard>
                    </div>

                    {/* BOTTOM PANEL: Historical Sensor Trends */}
                    <TelemetryCharts history={history} dataSource={selectedMachine?.mode === 'LIVE' ? 'LIVE' : 'SIMULATED'} />
                  </div>
                )}

                {/* 3. INDUSTRIAL DESIGN STUDIO */}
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

                {/* 4. LIVE MONITORING */}
                {activeTab === 'monitoring' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
                      <KpiCard icon={Gauge} label="RPM" value={live.rpm ?? 'N/A'} />
                      <KpiCard icon={Activity} label="RMS (mm/s)" value={live.vibrationRms ?? 'N/A'} />
                      <KpiCard icon={Zap} label="Kurtosis" value={live.kurtosis ?? 'N/A'} />
                      <KpiCard icon={Sliders} label="Crest Factor" value={live.crestFactor ?? 'N/A'} />
                      <KpiCard icon={Thermometer} label="Temp (°C)" value={live.temperature != null ? Number(live.temperature).toFixed(1) : 'N/A'} />
                      <KpiCard icon={Zap} label="Current (A)" value={live.current ?? 'N/A'} />
                    </div>
                    <TelemetryCharts history={history} dataSource={selectedMachine?.mode === 'LIVE' ? 'LIVE' : 'SIMULATED'} />
                  </div>
                )}

                {/* 4B. WOKWI ESP32 HIL SIMULATOR */}
                {activeTab === 'wokwi' && (
                  <Suspense fallback={<TwinLoader />}>
                    <WokwiSimulator
                      machines={machines}
                      selectedMachineId={selectedMachine?.id}
                      onMachineSynced={(machineId) => {
                        if (machineId) setSelectedId(machineId);
                      }}
                      onOpenTwin={(machineId) => {
                        if (machineId) setSelectedId(machineId);
                        setActiveTab('twin');
                      }}
                    />
                  </Suspense>
                )}

                {/* 5. ASSET EXPLORER / FLEET */}
                {activeTab === 'fleet' && (
                  <div className="space-y-6">
                    {canManageAssets && (
                    <GlassCard className="p-5">
                      <h3 className="font-display mb-3 text-base font-bold text-[#33271F]">Register New Industrial Asset</h3>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
                        <input placeholder="Motor Name" value={newMachine.name} onChange={(e) => setNewMachine({ ...newMachine, name: e.target.value })} className="skeuo-input rounded-xl px-3 py-2 text-sm" />
                        <input placeholder="Asset Type" value={newMachine.type} onChange={(e) => setNewMachine({ ...newMachine, type: e.target.value })} className="skeuo-input rounded-xl px-3 py-2 text-sm" />
                        <input placeholder="Location / Bay" value={newMachine.location} onChange={(e) => setNewMachine({ ...newMachine, location: e.target.value })} className="skeuo-input rounded-xl px-3 py-2 text-sm" />
                        <input type="number" placeholder="Rated RPM" value={newMachine.ratedRpm} onChange={(e) => setNewMachine({ ...newMachine, ratedRpm: e.target.value })} className="skeuo-input rounded-xl px-3 py-2 text-sm" />
                        <button
                          onClick={async () => {
                            if (!newMachine.name) return;
                            const created = await api.createMachine(newMachine);
                            setMachines((prev) => [...prev, created]);
                            setNewMachine({ name: '', type: '', location: '', ratedRpm: 1450, ratedCurrent: 1.5 });
                          }}
                          className="skeuo-btn-primary flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold"
                        >
                          <Plus className="h-4 w-4" /> Add Motor
                        </button>
                      </div>
                    </GlassCard>
                    )}

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {machines
                        .filter((m) => !globalSearch || m.name.toLowerCase().includes(globalSearch.toLowerCase()))
                        .map((m, idx) => (
                          <GlassCard key={m.id} delay={idx * 0.04} className="p-5 space-y-3">
                            <div className="flex items-start justify-between">
                              <div>
                                <span className="text-xs font-semibold text-[#9F742E]">{m.id} • {m.deviceId}</span>
                                <h4 className="font-display font-bold text-[#33271F] mt-0.5">{m.name}</h4>
                                <p className="text-xs text-[#897D70]">{m.type} • {m.location}</p>
                              </div>
                              {canDeleteAssets && (
                              <button
                                onClick={async () => {
                                  if (!window.confirm(`Archive/delete asset ${m.name}? This action removes it from the active fleet.`)) return;
                                  await api.deleteMachine(m.id);
                                  setMachines((prev) => prev.filter((x) => x.id !== m.id));
                                }}
                                className="text-[#897D70] hover:text-[#A64B3B] transition"
                                title="Delete Asset"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                              )}
                            </div>
                            <div className="flex items-center justify-between pt-2 border-t border-[#E8DECE] text-xs">
                              <span className={`rounded-full border px-2.5 py-0.5 font-bold ${statusBadgeClass(m.status)}`}>{m.status}</span>
                              <span className="text-[#50382C] tabular-nums">Health: <b>{m.healthScore}%</b></span>
                            </div>
                          </GlassCard>
                        ))}
                    </div>
                  </div>
                )}

                {/* 6. AI DIAGNOSTICS & PRELIMINARY WHAT-IF SANDBOX */}
                {activeTab === 'ai' && (
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <GlassCard className="p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-base font-bold text-[#33271F]">AI Intelligence &amp; Root Cause Center</h3>
                        <button onClick={() => handleAskCopilot()} className="skeuo-btn-primary rounded-xl px-3.5 py-1.5 text-xs font-bold">
                          Run Live Diagnosis
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="skeuo-panel-inset rounded-xl p-3.5">
                          <div className="text-[#897D70]">Anomaly Score</div>
                          <div className="mt-1 text-2xl font-bold text-[#50382C] tabular-nums">{live.anomalyScore ?? 'N/A'}</div>
                        </div>
                        <div className="skeuo-panel-inset rounded-xl p-3.5">
                          <div className="text-[#897D70]">ISO Classification</div>
                          <div className="mt-1 text-2xl font-bold text-[#4E6E52]">{live.isoZone || 'Zone A'}</div>
                        </div>
                      </div>
                      {copilotData ? (
                        <div className="rounded-xl border border-[#C49A52] bg-[#FAF3E6] p-4 text-sm space-y-2">
                          <div className="text-xs font-bold uppercase tracking-wider text-[#9F742E]">{copilotData.standardReference}</div>
                          <p className="text-[#33271F]">{copilotData.diagnosis}</p>
                          <p className="text-[#4E6E52] font-semibold">Recommendation: {copilotData.recommendation}</p>
                        </div>
                      ) : (
                        <p className="text-xs text-[#897D70]">Click "Run Live Diagnosis" to analyze current sensor evidence against ISO 10816-3.</p>
                      )}
                    </GlassCard>

                    <GlassCard className="p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-base font-bold text-[#33271F]">Preliminary What-If Trend Lab</h3>
                        <span className="skeuo-panel-inset rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-[#897D70]">Surrogate Model</span>
                      </div>
                      <div className="space-y-3 text-xs">
                        <div>
                          <div className="flex justify-between mb-1"><span>Additional Mechanical Load</span><span className="font-bold text-[#50382C]">+{whatIfParams.loadPercent}%</span></div>
                          <input type="range" min="0" max="100" value={whatIfParams.loadPercent} onChange={(e) => handleWhatIfChange('loadPercent', e.target.value)} className="w-full accent-[#C49A52]" />
                        </div>
                        <div>
                          <div className="flex justify-between mb-1"><span>Ambient Shop-Floor Temp</span><span className="font-bold text-[#B8862D]">{whatIfParams.ambientTemp}°C</span></div>
                          <input type="range" min="20" max="55" value={whatIfParams.ambientTemp} onChange={(e) => handleWhatIfChange('ambientTemp', e.target.value)} className="w-full accent-[#C49A52]" />
                        </div>
                        <div>
                          <div className="flex justify-between mb-1"><span>Simulated Bearing Wear</span><span className="font-bold text-[#A64B3B]">{whatIfParams.bearingWear}%</span></div>
                          <input type="range" min="0" max="100" value={whatIfParams.bearingWear} onChange={(e) => handleWhatIfChange('bearingWear', e.target.value)} className="w-full accent-[#A64B3B]" />
                        </div>
                      </div>

                      {whatIfResult && (
                        <>
                          <div className="grid grid-cols-3 gap-2 text-xs">
                            <div className="skeuo-panel-inset rounded-xl p-3">
                              <div className="text-[#897D70]">Projected Temp</div>
                              <div className="text-base font-bold text-[#A64B3B] tabular-nums">{whatIfResult.predictedSteadyTemp}°C</div>
                            </div>
                            <div className="skeuo-panel-inset rounded-xl p-3">
                              <div className="text-[#897D70]">Projected Vib</div>
                              <div className="text-base font-bold text-[#50382C] tabular-nums">{whatIfResult.predictedVibration} mm/s</div>
                            </div>
                            <div className="skeuo-panel-inset rounded-xl p-3">
                              <div className="text-[#897D70]">Trend Alert</div>
                              <div className="text-base font-bold text-[#B8862D] tabular-nums">
                                {whatIfResult.minutesToCritical ? `~${whatIfResult.minutesToCritical} min` : 'Nominal'}
                              </div>
                            </div>
                          </div>
                          <div className="h-44">
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={whatIfResult.curve}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#E5D9C6" />
                                <XAxis dataKey="minute" stroke="#897D70" fontSize={11} />
                                <YAxis stroke="#897D70" fontSize={11} />
                                <Tooltip contentStyle={{ backgroundColor: '#FFF9EE', borderColor: '#D8C9B4', borderRadius: '12px', fontSize: '12px' }} />
                                <Line type="monotone" dataKey="temp" name="Temp (°C)" stroke="#A64B3B" strokeWidth={2.2} />
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                        </>
                      )}
                    </GlassCard>
                  </div>
                )}

                {/* 7. ALERTS & EVENTS */}
                {activeTab === 'alerts' && (
                  <GlassCard className="p-5 space-y-3">
                    <h3 className="font-display text-base font-bold text-[#33271F]">ISO 10816 Incident &amp; Alert Center</h3>
                    <div className="space-y-2">
                      {alerts
                        .filter((a) => !globalSearch || a.message.toLowerCase().includes(globalSearch.toLowerCase()) || a.machineName.toLowerCase().includes(globalSearch.toLowerCase()))
                        .map((a) => (
                          <div key={a.id} className="skeuo-panel-inset flex flex-wrap items-center justify-between gap-2 rounded-xl p-3.5 text-sm">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusBadgeClass(a.severity)}`}>{a.severity}</span>
                                <span className="font-bold text-[#33271F]">{a.machineName}</span>
                                <span className="text-xs text-[#897D70]">{new Date(a.timestamp).toLocaleString()}</span>
                              </div>
                              <p className="mt-1 text-xs text-[#50382C]">{a.message}</p>
                            </div>
                            {!a.acknowledged ? (
                              <button
                                onClick={async () => {
                                  await api.ackAlert(a.id);
                                  setAlerts((prev) => prev.map((x) => (x.id === a.id ? { ...x, acknowledged: true } : x)));
                                }}
                                className="skeuo-btn-primary rounded-xl px-3 py-1 text-xs font-bold"
                              >
                                Acknowledge
                              </button>
                            ) : (
                              <span className="flex items-center gap-1 text-xs font-semibold text-[#4E6E52]">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Acknowledged
                              </span>
                            )}
                          </div>
                        ))}
                    </div>
                  </GlassCard>
                )}

                {/* 8. MAINTENANCE */}
                {activeTab === 'maintenance' && (
                  <div className="space-y-4">
                    <GlassCard className="flex flex-col sm:flex-row gap-3 p-4">
                      <input
                        placeholder="Work order task (e.g., Replace Drive-End Bearing 6204)"
                        value={newTask.task}
                        onChange={(e) => setNewTask({ ...newTask, task: e.target.value })}
                        className="skeuo-input flex-1 rounded-xl px-3 py-2 text-sm"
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
                        className="skeuo-btn-primary rounded-xl px-4 py-2 text-sm font-bold"
                      >
                        Create Work Order
                      </button>
                    </GlassCard>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {maintenance.map((item, idx) => (
                        <GlassCard key={item.id} delay={idx * 0.04} className="p-4 flex justify-between items-center">
                          <div>
                            <div className="text-xs font-semibold text-[#9F742E]">{item.id} • {item.machineName}</div>
                            <div className="font-bold text-[#33271F]">{item.task}</div>
                            <div className="text-xs text-[#897D70]">Due: {item.dueDate}</div>
                          </div>
                          <button
                            onClick={async () => {
                              const next = item.status === 'COMPLETED' ? 'SCHEDULED' : 'COMPLETED';
                              const upd = await api.updateMaintenance(item.id, { status: next });
                              setMaintenance((prev) => prev.map((x) => (x.id === upd.id ? upd : x)));
                            }}
                            className={`rounded-xl border px-3 py-1 text-xs font-bold transition ${
                              item.status === 'COMPLETED'
                                ? 'bg-[#4E6E52]/15 text-[#4E6E52] border-[#4E6E52]/40'
                                : 'bg-[#B8862D]/15 text-[#9A6E1C] border-[#B8862D]/40'
                            }`}
                          >
                            {item.status}
                          </button>
                        </GlassCard>
                      ))}
                    </div>
                  </div>
                )}

                {/* 9. REPORTS & ANALYTICS */}
                {activeTab === 'reports' && (reportSummary ? (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="font-display text-lg font-bold text-[#33271F]">Plant Reliability &amp; Audit Summary</h3>
                      {canExportReports && (
                        <button
                          onClick={async () => {
                            const token = localStorage.getItem('nexustwin_token');
                            const res = await fetch('/api/reports/export', { headers: { Authorization: `Bearer ${token}` } });
                            if (!res.ok) {
                              const body = await res.json().catch(() => ({}));
                              setLoginError(body.error || `Report export failed (HTTP ${res.status}).`);
                              return;
                            }
                            const blob = await res.blob();
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = 'nexustwin_audit_report.csv';
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                          className="skeuo-btn-primary flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold"
                        >
                          <Download className="h-4 w-4" /> Export CSV Audit Report
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                      <KpiCard icon={Factory} label="Monitored Assets" value={reportSummary.totalMachines} />
                      <KpiCard icon={CheckCircle2} label="Fleet Health Avg" value={`${reportSummary.avgHealth}%`} pct={reportSummary.avgHealth} />
                      <KpiCard icon={Bell} label="Total Logged Alerts" value={reportSummary.totalAlerts} />
                      <KpiCard icon={Wrench} label="Open Work Orders" value={reportSummary.openWorkOrders} />
                    </div>
                  </div>
                ) : <GlassCard className="p-6"><p className="text-sm">Report data could not be loaded. Please refresh and try again.</p></GlassCard>)}

                {/* 10. SETTINGS */}
                {activeTab === 'settings' && (!canReadSettings ? (
                  <GlassCard className="max-w-2xl p-6"><p className="text-sm">You do not have permission to view system settings.</p></GlassCard>
                ) : !settings ? (
                  <GlassCard className="max-w-2xl p-6"><p className="text-sm">Settings could not be loaded. Please refresh or contact an administrator.</p></GlassCard>
                ) : (
                  <GlassCard className="max-w-2xl p-6 space-y-4">
                    <h3 className="font-display text-base font-bold text-[#33271F]">Edge MQTT, Database &amp; Sensor Calibration</h3>
                    <div className="space-y-3 text-sm">
                      <div>
                        <label className="block text-xs font-semibold text-[#897D70] mb-1">MQTT Broker URL</label>
                        <input value={settings.mqttBrokerUrl} onChange={(e) => setSettings({ ...settings, mqttBrokerUrl: e.target.value })} className="skeuo-input w-full rounded-xl px-3 py-2" />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-[#897D70] mb-1">Sampling Rate (Hz)</label>
                          <input type="number" value={settings.samplingRateHz} onChange={(e) => setSettings({ ...settings, samplingRateHz: Number(e.target.value) })} className="skeuo-input w-full rounded-xl px-3 py-2" />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#897D70] mb-1">Database Mode</label>
                          <div className="skeuo-panel-inset rounded-xl px-3 py-2 text-sm font-semibold text-[#50382C]">{settings.dbMode}</div>
                        </div>
                      </div>
                      {canChangeSettings && (
                        <button
                          onClick={async () => {
                            try {
                              const updated = await api.updateSettings(settings);
                              setSettings(updated);
                            } catch (err) {
                              setLoginError(err.message || 'Could not save system settings.');
                            }
                          }}
                          className="skeuo-btn-primary rounded-xl px-4 py-2 text-sm font-bold"
                        >
                          Save Configuration
                        </button>
                      )}
                      {!canChangeSettings && <p className="text-xs text-[#897D70]">Read-only settings access. Contact an administrator to change configuration.</p>}
                    </div>
                  </GlassCard>
                ))}
              </motion.div>
            </AnimatePresence>

            {/* Skeuomorphic Footer */}
            <footer className="skeuo-card mt-8 rounded-2xl p-5 text-xs text-[#897D70]">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="flex items-center gap-3">
                  <img src="/nexustwin-logo.svg" alt="NexusTwin AI" className="h-8 w-8 rounded-lg" />
                  <div>
                    <div className="font-display font-bold text-[#33271F]">NexusTwin AI • Team AuraTech</div>
                    <div className="text-[11px]">Intelligent Industrial Digital Twin Platform</div>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-[#50382C]">System Architecture</div>
                  <div className="text-[11px]">ESP32 FreeRTOS • MQTT QoS 1 • Socket.IO • Three.js CAD</div>
                </div>
                <div className="md:text-right space-y-1">
                  <div className="font-semibold text-[#50382C]">Standards &amp; Mode</div>
                  <div className="text-[11px]">ISO 10816-3 Vibration Monitoring • {selectedMachine?.mode || 'SIMULATION'}</div>
                </div>
              </div>
            </footer>
          </main>
        </div>
      </div>
    </MotionConfig>
  );
}

function SummaryPill({ label, value, accent = 'text-[#33271F]' }) {
  return (
    <div className="skeuo-panel-inset rounded-xl p-3 text-center">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#897D70]">{label}</div>
      <div className={`text-xl font-bold tabular-nums mt-0.5 ${accent}`}>{value}</div>
    </div>
  );
}

function TwinLoader() {
  return (
    <div className="skeuo-card flex h-full min-h-[420px] items-center justify-center rounded-2xl text-xs font-semibold text-[#50382C]">
      Initializing 3D Spatial Digital Twin...
    </div>
  );
}

function KpiCard({ icon: Icon, label, value, sub, pct, delay = 0 }) {
  return (
    <GlassCard delay={delay} className="p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[#897D70]">{label}</span>
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E8DECE] text-[#50382C]">
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <div className="mt-2 text-2xl font-bold tracking-tight text-[#33271F] tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-[#897D70]">{sub}</div>}
      {typeof pct === 'number' && (
        <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#E8DECE] overflow-hidden shadow-inner">
          <div className="h-full rounded-full bg-[#C49A52] transition-all duration-300" style={{ width: `${Math.max(4, Math.min(100, pct))}%` }} />
        </div>
      )}
    </GlassCard>
  );
}
