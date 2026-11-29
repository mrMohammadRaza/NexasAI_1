import { io } from 'socket.io-client';

const API_BASE = '/api';

export const socket = io('/', {
  transports: ['websocket', 'polling'],
  autoConnect: true
});

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

export const api = {
  getHealth: () => request('/health'),
  getMachines: () => request('/machines'),
  createMachine: (data) => request('/machines', { method: 'POST', body: JSON.stringify(data) }),
  deleteMachine: (id) => request(`/machines/${id}`, { method: 'DELETE' }),
  setMode: (id, mode) => request(`/machines/${id}/mode`, { method: 'POST', body: JSON.stringify({ mode }) }),
  injectFault: (id, fault) => request(`/machines/${id}/fault`, { method: 'POST', body: JSON.stringify({ fault }) }),
  triggerSafeguard: (id) => request(`/machines/${id}/safeguard`, { method: 'POST' }),
  resetMachine: (id) => request(`/machines/${id}/reset`, { method: 'POST' }),
  runWhatIf: (params) => request('/ai/what-if', { method: 'POST', body: JSON.stringify(params) }),
  askCopilot: (machineId, question) => request('/ai/copilot', { method: 'POST', body: JSON.stringify({ machineId, question }) }),
  getAlerts: () => request('/alerts'),
  ackAlert: (id) => request(`/alerts/${id}/ack`, { method: 'POST' }),
  getMaintenance: () => request('/maintenance'),
  createMaintenance: (data) => request('/maintenance', { method: 'POST', body: JSON.stringify(data) }),
  updateMaintenance: (id, data) => request(`/maintenance/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  getReportSummary: () => request('/reports/summary'),
  getSettings: () => request('/settings'),
  updateSettings: (data) => request('/settings', { method: 'PUT', body: JSON.stringify(data) })
};
