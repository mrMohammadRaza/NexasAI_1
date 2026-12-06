import { io } from 'socket.io-client';
import { supabase, isSupabaseEnabled } from './supabase';

const API_BASE = import.meta.env.VITE_API_URL || '/api';
const WS_URL = import.meta.env.VITE_WS_URL || '/';

export const socket = io(WS_URL, {
  transports: ['websocket', 'polling'],
  autoConnect: false
});

export function connectSocket(token) {
  if (!token) return;
  socket.auth = { token };
  if (socket.connected) socket.disconnect();
  socket.connect();
}

export function disconnectSocket() {
  socket.auth = {};
  if (socket.connected) socket.disconnect();
}

async function tryRefresh() {
  const refreshToken = localStorage.getItem('nexustwin_refresh_token');
  if (!refreshToken) return null;
  const authProvider = localStorage.getItem('nexustwin_auth_provider') || (isSupabaseEnabled ? 'supabase' : 'legacy');
  if (authProvider === 'supabase' && supabase) {
    const accessToken = localStorage.getItem('nexustwin_token');
    if (!accessToken) return null;
    const { data, error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    const session = data?.session;
    if (error || !session?.access_token || !session?.refresh_token) {
      localStorage.removeItem('nexustwin_token');
      localStorage.removeItem('nexustwin_refresh_token');
      localStorage.removeItem('nexustwin_auth_provider');
      disconnectSocket();
      return null;
    }
    localStorage.setItem('nexustwin_token', session.access_token);
    localStorage.setItem('nexustwin_refresh_token', session.refresh_token);
    localStorage.setItem('nexustwin_auth_provider', 'supabase');
    connectSocket(session.access_token);
    return session.access_token;
  }
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken })
  });
  if (!res.ok) {
    localStorage.removeItem('nexustwin_token');
    localStorage.removeItem('nexustwin_refresh_token');
    localStorage.removeItem('nexustwin_auth_provider');
    disconnectSocket();
    return null;
  }
  const data = await res.json();
  localStorage.setItem('nexustwin_token', data.token);
  localStorage.setItem('nexustwin_refresh_token', data.refreshToken);
  localStorage.setItem('nexustwin_auth_provider', 'legacy');
  connectSocket(data.token);
  return data.token;
}

async function request(path, options = {}, retried = false) {
  const token = localStorage.getItem('nexustwin_token');
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });

  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    const newToken = await tryRefresh();
    if (newToken) return request(path, options, true);
  }

  if (!res.ok) {
    const fallbackError = res.statusText ? `HTTP ${res.status} ${res.statusText}` : `HTTP ${res.status} Request failed`;
    const err = await res.json().catch(() => ({ error: fallbackError }));
    throw new Error(err.error || fallbackError);
  }
  return res.json();
}

export const api = {
  login: async (email, password, turnstileToken) => {
    const authConfig = await request('/auth/config');
    if (authConfig.provider === 'unconfigured') throw new Error('Authentication is not configured on the server. Ask the project administrator to add the Supabase environment variables in Vercel.');
    if (authConfig.provider === 'supabase' && (!isSupabaseEnabled || !supabase)) throw new Error('The backend uses Supabase, but the frontend Supabase URL/public key are missing. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the frontend Vercel project, then redeploy.');
    if (authConfig.provider === 'supabase' && supabase) {
      if (turnstileToken) await request('/auth/turnstile-verify', { method: 'POST', body: JSON.stringify({ turnstileToken }) });
      const { data: authData, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
      const token = authData.session?.access_token;
      const refreshToken = authData.session?.refresh_token;
      if (!token || !refreshToken) throw new Error('Supabase did not return a complete session.');
      try {
        const sessionRes = await request('/auth/supabase-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify({ eventType: 'LOGIN_SUCCESS' })
        });
        localStorage.setItem('nexustwin_token', token);
        localStorage.setItem('nexustwin_refresh_token', refreshToken);
        localStorage.setItem('nexustwin_auth_provider', 'supabase');
        connectSocket(token);
        return { token, refreshToken, user: sessionRes.user };
      } catch (err) {
        await supabase.auth.signOut().catch(() => {});
        localStorage.removeItem('nexustwin_token');
        localStorage.removeItem('nexustwin_refresh_token');
        localStorage.removeItem('nexustwin_auth_provider');
        disconnectSocket();
        throw err;
      }
    }
    if (turnstileToken) {
      await request('/auth/turnstile-verify', { method: 'POST', body: JSON.stringify({ turnstileToken }) });
    }
    const data = await request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    localStorage.setItem('nexustwin_token', data.token);
    localStorage.setItem('nexustwin_refresh_token', data.refreshToken);
    localStorage.setItem('nexustwin_auth_provider', 'legacy');
    connectSocket(data.token);
    return data;
  },
  register: async (name, email, password, turnstileToken) => {
    const authConfig = await request('/auth/config');
    if (authConfig.provider === 'unconfigured') throw new Error('Authentication is not configured on the server. Ask the project administrator to add the Supabase environment variables in Vercel.');
    if (authConfig.provider === 'supabase' && (!isSupabaseEnabled || !supabase)) throw new Error('The backend uses Supabase, but the frontend Supabase URL/public key are missing. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the frontend Vercel project, then redeploy.');
    if (authConfig.provider === 'supabase' && supabase) {
      if (turnstileToken) await request('/auth/turnstile-verify', { method: 'POST', body: JSON.stringify({ turnstileToken }) });
      const { data: authData, error } = await supabase.auth.signUp({ email, password, options: { data: { name } } });
      if (error) throw new Error(error.message);
      if (!authData.session) return { requiresEmailConfirmation: true, email };
      const token = authData.session.access_token;
      const refreshToken = authData.session.refresh_token;
      if (!token || !refreshToken) throw new Error('Supabase did not return a complete session.');
      try {
        const sessionRes = await request('/auth/supabase-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify({ eventType: 'REGISTER' })
        });
        localStorage.setItem('nexustwin_token', token);
        localStorage.setItem('nexustwin_refresh_token', refreshToken);
        localStorage.setItem('nexustwin_auth_provider', 'supabase');
        connectSocket(token);
        return { token, refreshToken, user: sessionRes.user };
      } catch (err) {
        await supabase.auth.signOut().catch(() => {});
        localStorage.removeItem('nexustwin_token');
        localStorage.removeItem('nexustwin_refresh_token');
        localStorage.removeItem('nexustwin_auth_provider');
        disconnectSocket();
        throw err;
      }
    }
    if (turnstileToken) {
      await request('/auth/turnstile-verify', { method: 'POST', body: JSON.stringify({ turnstileToken }) });
    }
    const data = await request('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) });
    localStorage.setItem('nexustwin_token', data.token);
    localStorage.setItem('nexustwin_refresh_token', data.refreshToken);
    localStorage.setItem('nexustwin_auth_provider', 'legacy');
    connectSocket(data.token);
    return data;
  },
  logout: async () => {
    const refreshToken = localStorage.getItem('nexustwin_refresh_token');
    const authProvider = localStorage.getItem('nexustwin_auth_provider') || (isSupabaseEnabled ? 'supabase' : 'legacy');
    try {
      await request('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) });
    } finally {
      if (authProvider === 'supabase' && supabase) await supabase.auth.signOut().catch(() => {});
      localStorage.removeItem('nexustwin_token');
      localStorage.removeItem('nexustwin_refresh_token');
      localStorage.removeItem('nexustwin_auth_provider');
      disconnectSocket();
    }
  },
  getLoginHistory: () => request('/auth/login-history'),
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
  registerTwin: (id, data = {}) => request(`/designs/${id}/register-twin`, { method: 'POST', body: JSON.stringify(data) }),
  getWokwiFiles: () => request('/wokwi/files'),
  sendWokwiTelemetry: (payload) => request('/wokwi/telemetry', { method: 'POST', body: JSON.stringify(payload) })
};
