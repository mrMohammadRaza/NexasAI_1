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

export default function TelemetryCharts({ history = [], dataSource = 'SIMULATED' }) {
  const tooltipStyle = {
    backgroundColor: '#FFF9EE',
    borderColor: '#D8C9B4',
    color: '#33271F',
    borderRadius: '12px',
    boxShadow: '0 6px 18px rgba(63, 44, 35, 0.14)',
    fontSize: '12px'
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <div className="skeuo-card rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-bold text-[#33271F]">
              Vibration RMS (mm/s) &amp; Kurtosis Waveform
            </h3>
            <p className="text-[11px] text-[#897D70]">ISO 10816-3 mechanical vibration envelope</p>
          </div>
          <span className="skeuo-panel-inset rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-[#50382C]">
            {dataSource}
          </span>
        </div>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5D9C6" />
              <XAxis dataKey="time" stroke="#897D70" fontSize={11} />
              <YAxis stroke="#897D70" fontSize={11} />
              <Tooltip contentStyle={tooltipStyle} />
              <Area
                type="monotone"
                dataKey="vibrationRms"
                name="Vibration (mm/s)"
                stroke="#4E6E52"
                strokeWidth={2.2}
                fill="#899477"
                fillOpacity={0.22}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="kurtosis"
                name="Kurtosis"
                stroke="#C49A52"
                strokeWidth={2.2}
                fill="#C49A52"
                fillOpacity={0.18}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="skeuo-card rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-bold text-[#33271F]">
              Bearing Temperature (°C) &amp; Motor Current (A)
            </h3>
            <p className="text-[11px] text-[#897D70]">Thermal &amp; electrical load trend</p>
          </div>
          <span className="skeuo-panel-inset rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-[#50382C]">
            {dataSource}
          </span>
        </div>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={history}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5D9C6" />
              <XAxis dataKey="time" stroke="#897D70" fontSize={11} />
              <YAxis stroke="#897D70" fontSize={11} />
              <Tooltip contentStyle={tooltipStyle} />
              <Line
                type="monotone"
                dataKey="temperature"
                name="Temp (°C)"
                stroke="#A64B3B"
                strokeWidth={2.2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="current"
                name="Current (A)"
                stroke="#50382C"
                strokeWidth={2.2}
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
