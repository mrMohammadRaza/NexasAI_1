import { io } from 'socket.io-client';

const API_BASE = import.meta.env.VITE_API_URL || '/api';
const WS_URL = import.meta.env.VITE_WS_URL || '/';

export const socket = io(WS_URL, {
  transports: ['websocket', 'polling'],
  autoConnect: true
});

async function request(path, options = {}) {
  const token = localStorage.getItem('nexustwin_token');
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    },
    ...options
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

export const api = {
  login: (email, password) => request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  getMe: () => request('/auth/me'),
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
  updateSettings: (data) => request('/settings', { method: 'PUT', body: JSON.stringify(data) }),
  getDesigns: () => request('/designs'),
  createDesign: (data) => request('/designs', { method: 'POST', body: JSON.stringify(data) }),
  updateDesign: (id, data) => request(`/designs/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  duplicateDesign: (id) => request(`/designs/${id}/duplicate`, { method: 'POST' }),
  deleteDesign: (id) => request(`/designs/${id}`, { method: 'DELETE' }),
  registerTwin: (id, data = {}) => request(`/designs/${id}/register-twin`, { method: 'POST', body: JSON.stringify(data) })
};
