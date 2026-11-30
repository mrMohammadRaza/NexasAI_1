import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';

export default function TelemetryCharts({ history = [] }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="glass-panel rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            Vibration RMS (mm/s) & Kurtosis Waveform
          </h3>
          <span className="glass-pill rounded-full px-2.5 py-0.5 text-[10px] font-medium text-cyan-300">
            1 kHz Edge DSP
          </span>
        </div>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(51,65,85,0.4)" />
              <XAxis dataKey="time" stroke="#64748b" fontSize={11} />
              <YAxis stroke="#64748b" fontSize={11} />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'rgba(2, 6, 23, 0.85)',
                  backdropFilter: 'blur(12px)',
                  borderColor: 'rgba(148, 163, 184, 0.2)',
                  borderRadius: '12px',
                  fontSize: '12px'
                }}
              />
              <Area
                type="monotone"
                dataKey="vibrationRms"
                name="Vibration (mm/s)"
                stroke="#22d3ee"
                strokeWidth={2}
                fill="#06b6d4"
                fillOpacity={0.22}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="kurtosis"
                name="Kurtosis"
                stroke="#fb923c"
                strokeWidth={2}
                fill="#f97316"
                fillOpacity={0.14}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="glass-panel rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            Bearing Temperature (°C) & Motor Current (A)
          </h3>
          <span className="glass-pill rounded-full px-2.5 py-0.5 text-[10px] font-medium text-emerald-300">
            Live Stream
          </span>
        </div>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={history}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(51,65,85,0.4)" />
              <XAxis dataKey="time" stroke="#64748b" fontSize={11} />
              <YAxis stroke="#64748b" fontSize={11} />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'rgba(2, 6, 23, 0.85)',
                  backdropFilter: 'blur(12px)',
                  borderColor: 'rgba(148, 163, 184, 0.2)',
                  borderRadius: '12px',
                  fontSize: '12px'
                }}
              />
              <Line
                type="monotone"
                dataKey="temperature"
                name="Temp (°C)"
                stroke="#f43f5e"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="current"
                name="Current (A)"
                stroke="#10b981"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
