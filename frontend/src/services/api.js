import { io } from 'socket.io-client';

const API_BASE = import.meta.env.VITE_API_URL || '/api';
const WS_URL = import.meta.env.VITE_WS_URL || '/';

let csrfToken = '';

export const socket = io(WS_URL, {
  transports: ['websocket', 'polling'],
  withCredentials: true,
  autoConnect: false
});

export function connectSocket() {
  if (socket.connected) socket.disconnect();
  socket.connect();
}

export function disconnectSocket() {
  if (socket.connected) socket.disconnect();
}

export function setCsrfToken(token) {
  csrfToken = token || '';
}

async function request(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const needsCsrf = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(needsCsrf && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      ...(options.headers || {})
    },
    ...options
  });

  if (!res.ok) {
    const fallbackError = res.statusText ? `HTTP ${res.status} ${res.statusText}` : `HTTP ${res.status} Request failed`;
    const err = await res.json().catch(() => ({ error: fallbackError }));
    const error = new Error(err.error || fallbackError);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

export const api = {
  getAuthConfig: () => request('/auth/config'),
  establishSession: async () => {
    const data = await request('/auth/session', { method: 'POST' });
    if (data?.csrfToken) setCsrfToken(data.csrfToken);
    connectSocket();
    return data;
  },
  demoLogin: async (email, password) => {
    const data = await request('/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    if (data?.csrfToken) setCsrfToken(data.csrfToken);
    connectSocket();
    return data;
  },
  getMe: async () => {
    const data = await request('/auth/me');
    if (data?.csrfToken) setCsrfToken(data.csrfToken);
    return data;
  },
  logout: async () => {
    try {
      await request('/auth/logout', { method: 'POST' });
    } finally {
      setCsrfToken('');
      disconnectSocket();
    }
  },
  getLoginHistory: () => request('/auth/login-history'),
  getUsers: () => request('/users'),
  updateUserRole: (id, role) => request(`/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  updateUserStatus: (id, isActive) => request(`/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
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
  registerTwin: (id, data = {}) => request(`/designs/${id}/register-twin`, { method: 'POST', body: JSON.stringify(data) }),
  getWokwiFiles: () => request('/wokwi/files'),
  sendWokwiTelemetry: (payload) => request('/wokwi/telemetry', { method: 'POST', body: JSON.stringify(payload) })
};
