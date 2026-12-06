import React, { useEffect, useMemo, useState } from 'react';
import {
  Cpu, Play, Pause, Copy, Check, ExternalLink, Upload,
  AlertTriangle, RotateCcw, Terminal, Radio, Volume2, Power
} from 'lucide-react';
import GlassCard from '../common/GlassCard';
import { api } from '../../services/api';

function computeWokwiState({ temperatureC, vibrationMps2, currentA, faultInjected }) {
  if (faultInjected || temperatureC >= 80 || vibrationMps2 >= 5.0 || currentA >= 9.5) {
    return 'CRITICAL';
  }
  if (temperatureC >= 65 || vibrationMps2 >= 2.5 || currentA >= 8.0) {
    return 'WARNING';
  }
  return 'NORMAL';
}

export default function WokwiSimulator({ machines = [], selectedMachineId, onMachineSynced, onOpenTwin }) {
  const [filesData, setFilesData] = useState(null);
  const [activeFile, setActiveFile] = useState('sketch.ino');
  const [copiedFile, setCopiedFile] = useState('');
  const [targetMachineId, setTargetMachineId] = useState(() => {
    const wokwi = machines.find((m) => m.deviceId === 'NTX-MOTOR-01' || m.id === 'MTR-004');
    return wokwi?.id || selectedMachineId || 'MTR-004';
  });

  // Virtual hardware controls matching firmware/wokwi/sketch.ino
  const [temperatureC, setTemperatureC] = useState(34.5);
  const [vibrationMps2, setVibrationMps2] = useState(0.85);
  const [currentA, setCurrentA] = useState(3.2);
  const [voltageV, setVoltageV] = useState(24.0);
  const [rpm, setRpm] = useState(1440);
  const [faultInjected, setFaultInjected] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [streamStatus, setStreamStatus] = useState('Idle');
  const [serialInput, setSerialInput] = useState('');
  const [serialStatus, setSerialStatus] = useState('');
  const [wokwiUrl, setWokwiUrl] = useState('');
  const [showEmbed, setShowEmbed] = useState(false);

  useEffect(() => {
    api.getWokwiFiles()
      .then((res) => {
        setFilesData(res);
        if (!targetMachineId && res.defaultMachineId) {
          setTargetMachineId(res.defaultMachineId);
        }
      })
      .catch(() => {});
  }, []);

  const wokwiState = useMemo(
    () => computeWokwiState({ temperatureC, vibrationMps2, currentA, faultInjected }),
    [temperatureC, vibrationMps2, currentA, faultInjected]
  );

  const powerW = useMemo(() => Number((currentA * voltageV).toFixed(2)), [currentA, voltageV]);
  const targetMachine = machines.find((machine) => machine.id === targetMachineId);
  const targetDeviceId = targetMachine?.deviceId || '';

  const jsonPacket = useMemo(() => ({
    deviceId: targetDeviceId,
    machineId: targetMachineId,
    state: wokwiState,
    temperatureC: Number(temperatureC.toFixed(2)),
    vibrationMps2: Number(vibrationMps2.toFixed(3)),
    currentA: Number(currentA.toFixed(2)),
    voltageV: Number(voltageV.toFixed(2)),
    powerW,
    rpm: Number(rpm.toFixed(1)),
    faultInjected
  }), [targetDeviceId, targetMachineId, wokwiState, temperatureC, vibrationMps2, currentA, voltageV, powerW, rpm, faultInjected]);

  const pushPacket = async (pkt = jsonPacket) => {
    if (!pkt.deviceId) {
      setStreamStatus('Selected machine has no registered device. Register a device before simulation.');
      return false;
    }
    try {
      const res = await api.sendWokwiTelemetry({
        ...pkt,
        machineId: targetMachineId,
        autoSwitchLive: true
      });
      setStreamStatus(`Synced ${new Date().toLocaleTimeString()} • ${res.latest?.status || wokwiState}`);
      onMachineSynced?.(targetMachineId);
      return true;
    } catch (err) {
      setStreamStatus(`Sync error: ${err.message}`);
      return false;
    }
  };

  useEffect(() => {
    if (!streaming) return undefined;
    let cancelled = false;
    let timeoutId;
    const sendNext = async () => {
      await pushPacket();
      if (!cancelled) timeoutId = setTimeout(sendNext, 1000);
    };
    sendNext();
    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [streaming, jsonPacket, targetMachineId]);

  const handleCopy = async (name) => {
    const content = filesData?.files?.[name];
    if (!content) return;
    await navigator.clipboard.writeText(content);
    setCopiedFile(name);
    setTimeout(() => setCopiedFile(''), 1800);
  };

  const handleIngestSerial = async () => {
    if (!serialInput.trim()) return;
    setSerialStatus('Ingesting serial JSON...');
    try {
      if (!targetDeviceId) throw new Error('Selected machine has no registered device.');
      const res = await api.sendWokwiTelemetry({
        lines: serialInput,
        machineId: targetMachineId,
        autoSwitchLive: true
      });
      setSerialStatus(`Ingested ${res.ingested} Wokwi record(s) -> ${res.latest?.machineId} (${res.latest?.status})`);
      onMachineSynced?.(targetMachineId);
    } catch (err) {
      setSerialStatus(`Error: ${err.message}`);
    }
  };

  const applyPreset = (preset) => {
    if (preset === 'normal') {
      setFaultInjected(false);
      setTemperatureC(34.5);
      setVibrationMps2(0.85);
      setCurrentA(3.2);
      setVoltageV(24.0);
      setRpm(1440);
    } else if (preset === 'warning') {
      setFaultInjected(false);
      setTemperatureC(69.0);
      setVibrationMps2(3.1);
      setCurrentA(8.4);
      setVoltageV(23.5);
      setRpm(1380);
    } else if (preset === 'critical') {
      setFaultInjected(true);
      setTemperatureC(84.2);
      setVibrationMps2(5.8);
      setCurrentA(9.7);
      setVoltageV(22.1);
      setRpm(920);
    }
  };

  const stateBadge =
    wokwiState === 'CRITICAL'
      ? 'bg-red-100 text-red-700 border-red-300'
      : wokwiState === 'WARNING'
        ? 'bg-amber-100 text-amber-800 border-amber-300'
        : 'bg-emerald-100 text-emerald-700 border-emerald-300';

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <GlassCard className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-[#9B4D2B]" />
              <h2 className="font-display text-lg font-bold text-[#33271F]">
                Wokwi ESP32 Hardware-in-the-Loop (HIL) Simulator
              </h2>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${stateBadge}`}>
                {wokwiState}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#897D70]">
              Stream virtual ESP32 + MPU6050 + DS18B20 + OLED telemetry (`NTX-MOTOR-01`) directly into NexusTwin&apos;s 3D Twin, Charts, and Alerts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={targetMachineId}
              onChange={(e) => setTargetMachineId(e.target.value)}
              className="skeuo-input rounded-xl px-3 py-2 text-xs font-semibold text-[#33271F]"
            >
              {machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id} — {m.name}
                </option>
              ))}
            </select>

            <button
              onClick={() => setStreaming((s) => !s)}
              className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white transition ${
                streaming ? 'bg-red-600 hover:bg-red-700' : 'bg-[#4E6E52] hover:bg-[#3f5b43]'
              }`}
            >
              {streaming ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {streaming ? 'Stop 1Hz Stream' : 'Start 1Hz Stream'}
            </button>

            <button
              onClick={() => pushPacket()}
              className="rounded-xl border border-[#D4C5B4] bg-white/80 px-3 py-2 text-xs font-semibold text-[#50382C] hover:bg-white"
            >
              Send Single Tick
            </button>

            {onOpenTwin && (
              <button
                onClick={() => onOpenTwin(targetMachineId)}
                className="rounded-xl border border-[#D4C5B4] bg-[#F7F1E8] px-3 py-2 text-xs font-semibold text-[#50382C] hover:bg-[#efe4d5]"
              >
                View 3D Twin
              </button>
            )}
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2 text-[11px] text-[#897D70]">
          <Radio className={`h-3.5 w-3.5 ${streaming ? 'text-emerald-600 animate-pulse' : 'text-[#897D70]'}`} />
          <span>Stream Status: <strong className="text-[#50382C]">{streamStatus}</strong></span>
        </div>
      </GlassCard>

      {/* Main Grid: Virtual Bench + OLED/LEDs vs Serial Bridge & Wokwi Embed */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Virtual Hardware Controls & OLED Mirror */}
        <GlassCard className="p-5 lg:col-span-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#50382C]">
              Virtual ESP32 Sensor &amp; Actuator Bench
            </h3>
            <div className="flex gap-1.5">
              <button onClick={() => applyPreset('normal')} className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 border border-emerald-200">Normal</button>
              <button onClick={() => applyPreset('warning')} className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 border border-amber-200">Warning</button>
              <button onClick={() => applyPreset('critical')} className="rounded-lg bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 border border-red-200">Critical</button>
            </div>
          </div>

          {/* OLED + Hardware Indicators */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* SSD1306 OLED Mirror */}
            <div className="rounded-xl border-2 border-[#33271F] bg-[#0B131E] p-3.5 font-mono text-xs text-cyan-300 shadow-inner">
              <div className="text-[10px] text-cyan-400/80">SSD1306 OLED (0x3C)</div>
              <div className="mt-1 font-bold text-white">NEXASTWIN AI | MACHINE 01</div>
              <div className="text-cyan-500">------------------------</div>
              <div>State: <span className={wokwiState === 'CRITICAL' ? 'text-red-400 font-bold' : wokwiState === 'WARNING' ? 'text-amber-300 font-bold' : 'text-emerald-300 font-bold'}>{wokwiState}</span></div>
              <div>Temp : {temperatureC.toFixed(1)} C</div>
              <div>Vib  : {vibrationMps2.toFixed(2)} m/s2</div>
              <div>Curr : {currentA.toFixed(2)} A</div>
              <div>RPM  : {rpm.toFixed(0)}  P:{powerW.toFixed(0)}W</div>
            </div>

            {/* LEDs, Buzzer, Relay & Buttons */}
            <div className="flex flex-col justify-between rounded-xl border border-[#E5D7C6] bg-[#FAF6F0] p-3.5">
              <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-semibold">
                <div className={`rounded-lg border p-2 ${wokwiState === 'NORMAL' ? 'border-emerald-400 bg-emerald-100 text-emerald-800' : 'border-stone-200 bg-white text-stone-400'}`}>
                  GREEN LED
                </div>
                <div className={`rounded-lg border p-2 ${wokwiState === 'WARNING' ? 'border-amber-400 bg-amber-100 text-amber-800' : 'border-stone-200 bg-white text-stone-400'}`}>
                  YELLOW LED
                </div>
                <div className={`rounded-lg border p-2 ${wokwiState === 'CRITICAL' ? 'border-red-400 bg-red-100 text-red-800' : 'border-stone-200 bg-white text-stone-400'}`}>
                  RED LED
                </div>
              </div>

              <div className="my-2 flex items-center justify-between text-xs">
                <span className={`flex items-center gap-1.5 font-semibold ${wokwiState === 'CRITICAL' ? 'text-red-600' : 'text-[#897D70]'}`}>
                  <Volume2 className="h-4 w-4" />
                  Buzzer: {wokwiState === 'CRITICAL' ? 'ALARM ON' : 'SILENT'}
                </span>
                <span className={`flex items-center gap-1.5 font-semibold ${wokwiState === 'CRITICAL' ? 'text-red-600' : 'text-emerald-700'}`}>
                  <Power className="h-4 w-4" />
                  Relay: {wokwiState === 'CRITICAL' ? 'TRIPPED (LOW)' : 'ENABLED (HIGH)'}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => setFaultInjected(true)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700"
                >
                  <AlertTriangle className="h-3.5 w-3.5" /> FAULT (GPIO 32)
                </button>
                <button
                  onClick={() => setFaultInjected(false)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> RESET (GPIO 33)
                </button>
              </div>
            </div>
          </div>

          {/* Sliders */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs">
              <div className="flex justify-between font-semibold text-[#50382C]">
                <span>Pot 1: Current (GPIO 34)</span>
                <span>{currentA.toFixed(2)} A</span>
              </div>
              <input type="range" min="0" max="10" step="0.1" value={currentA} onChange={(e) => setCurrentA(Number(e.target.value))} className="mt-1 w-full accent-[#9B4D2B]" />
            </label>

            <label className="block text-xs">
              <div className="flex justify-between font-semibold text-[#50382C]">
                <span>Pot 2: DC Bus Voltage (GPIO 35)</span>
                <span>{voltageV.toFixed(1)} V</span>
              </div>
              <input type="range" min="0" max="24" step="0.5" value={voltageV} onChange={(e) => setVoltageV(Number(e.target.value))} className="mt-1 w-full accent-[#9B4D2B]" />
            </label>

            <label className="block text-xs">
              <div className="flex justify-between font-semibold text-[#50382C]">
                <span>DS18B20 Temperature (GPIO 4)</span>
                <span>{temperatureC.toFixed(1)} °C</span>
              </div>
              <input type="range" min="15" max="110" step="0.5" value={temperatureC} onChange={(e) => setTemperatureC(Number(e.target.value))} className="mt-1 w-full accent-[#9B4D2B]" />
            </label>

            <label className="block text-xs">
              <div className="flex justify-between font-semibold text-[#50382C]">
                <span>MPU6050 Vibration Proxy (I2C)</span>
                <span>{vibrationMps2.toFixed(2)} m/s²</span>
              </div>
              <input type="range" min="0" max="8" step="0.05" value={vibrationMps2} onChange={(e) => setVibrationMps2(Number(e.target.value))} className="mt-1 w-full accent-[#9B4D2B]" />
            </label>

            <label className="block text-xs sm:col-span-2">
              <div className="flex justify-between font-semibold text-[#50382C]">
                <span>KY-040 Rotary Encoder Shaft RPM (GPIO 18/19)</span>
                <span>{rpm.toFixed(0)} RPM</span>
              </div>
              <input type="range" min="0" max="3000" step="10" value={rpm} onChange={(e) => setRpm(Number(e.target.value))} className="mt-1 w-full accent-[#9B4D2B]" />
            </label>
          </div>

          <div className="rounded-xl bg-[#241B15] p-3 font-mono text-[11px] text-amber-200 overflow-x-auto">
            <div className="mb-1 text-[10px] uppercase tracking-wider text-amber-400/70">Serial JSON Telemetry Output (115200 baud)</div>
            {JSON.stringify(jsonPacket)}
          </div>
        </GlassCard>

        {/* Right: Serial Monitor Ingest & Wokwi Cloud Embed */}
        <GlassCard className="p-5 lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#50382C] flex items-center gap-1.5">
              <Terminal className="h-4 w-4 text-[#9B4D2B]" />
              Wokwi Serial Monitor Bridge
            </h3>
            <a
              href="https://wokwi.com/projects/new/esp32"
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 text-xs font-semibold text-[#9B4D2B] hover:underline"
            >
              Open Wokwi <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <p className="text-xs text-[#897D70]">
            Paste one or more JSON lines from Wokwi&apos;s Serial Monitor below to ingest real simulation telemetry into NexusTwin.
          </p>

          <textarea
            rows={4}
            value={serialInput}
            onChange={(e) => setSerialInput(e.target.value)}
            placeholder='{"deviceId":"NTX-MOTOR-01","state":"CRITICAL","temperatureC":83.40,"vibrationMps2":5.210,"currentA":9.60,"voltageV":23.10,"powerW":221.76,"rpm":1120.0,"faultInjected":true}'
            className="skeuo-input w-full rounded-xl p-3 font-mono text-[11px]"
          />

          <div className="flex items-center justify-between gap-2">
            <button
              onClick={handleIngestSerial}
              className="flex items-center gap-1.5 rounded-xl bg-[#9B4D2B] px-4 py-2 text-xs font-bold text-white hover:bg-[#823f22]"
            >
              <Upload className="h-3.5 w-3.5" /> Ingest Serial JSON
            </button>
            {serialStatus && <span className="text-[11px] font-medium text-[#50382C]">{serialStatus}</span>}
          </div>

          <hr className="border-[#E5D7C6]" />

          <div>
            <div className="text-xs font-bold text-[#50382C] mb-1.5">Embed Saved Wokwi Project (Optional)</div>
            <div className="flex gap-2">
              <input
                type="url"
                value={wokwiUrl}
                onChange={(e) => setWokwiUrl(e.target.value)}
                placeholder="https://wokwi.com/projects/YOUR_PROJECT_ID"
                className="skeuo-input flex-1 rounded-xl px-3 py-2 text-xs"
              />
              <button
                onClick={() => setShowEmbed((v) => !v)}
                disabled={!wokwiUrl.startsWith('https://wokwi.com/')}
                className="rounded-xl border border-[#D4C5B4] bg-white px-3 py-2 text-xs font-semibold text-[#50382C] disabled:opacity-40"
              >
                {showEmbed ? 'Hide' : 'Embed'}
              </button>
            </div>
            {showEmbed && wokwiUrl.startsWith('https://wokwi.com/') && (
              <iframe
                title="Wokwi Simulation"
                src={wokwiUrl}
                className="mt-3 h-72 w-full rounded-xl border border-[#D4C5B4]"
              />
            )}
          </div>
        </GlassCard>
      </div>

      {/* Wokwi Project Files Viewer & 1-Click Copy */}
      <GlassCard className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="font-display text-sm font-bold text-[#33271F]">
              Wokwi Project Files (`firmware/wokwi/`)
            </h3>
            <p className="text-xs text-[#897D70]">
              Copy these files into a new ESP32 project on wokwi.com or run directly with VS Code Wokwi Simulator.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['sketch.ino', 'diagram.json', 'libraries.txt', 'wokwi.toml'].map((fname) => (
              <button
                key={fname}
                onClick={() => setActiveFile(fname)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeFile === fname
                    ? 'bg-[#33271F] text-white'
                    : 'bg-[#F5EFE6] text-[#50382C] hover:bg-[#eadfce]'
                }`}
              >
                {fname}
              </button>
            ))}
            <button
              onClick={() => handleCopy(activeFile)}
              className="flex items-center gap-1 rounded-lg border border-[#D4C5B4] bg-white px-3 py-1.5 text-xs font-semibold text-[#50382C] hover:bg-[#FAF6F0]"
            >
              {copiedFile === activeFile ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedFile === activeFile ? 'Copied' : `Copy ${activeFile}`}
            </button>
          </div>
        </div>
        <pre className="max-h-72 overflow-auto rounded-xl bg-[#1E1713] p-4 font-mono text-[11px] text-[#F5EFE6]">
          {filesData?.files?.[activeFile] || 'Loading Wokwi file...'}
        </pre>
      </GlassCard>
    </div>
  );
}
