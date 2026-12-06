const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '';
const TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY || '';

function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

function getBaseClient() {
  if (!isSupabaseConfigured()) return null;
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

function getUserClient(accessToken) {
  if (!isSupabaseConfigured() || !accessToken) return null;
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

async function verifySupabaseToken(token) {
  const client = getBaseClient();
  if (!client || !token) return null;
  try {
    const { data, error } = await client.auth.getUser(token);
    if (error || !data?.user) return null;
    const u = data.user;
    const userClient = getUserClient(token);
    let profile = null;
    if (userClient) {
      const { data: prof } = await userClient
        .from('profiles')
        .select('id, email, name, role, last_login_at, created_at')
        .eq('id', u.id)
        .maybeSingle();
      profile = prof;
    }
    return {
      id: u.id,
      email: profile?.email || u.email,
      name: profile?.name || u.user_metadata?.name || u.email?.split('@')[0] || 'User',
      role: profile?.role || 'Viewer',
      provider: 'supabase',
      lastLoginAt: profile?.last_login_at || null
    };
  } catch {
    return null;
  }
}

async function verifyTurnstileToken(token, remoteip) {
  if (!TURNSTILE_SECRET_KEY) {
    return { success: true, skipped: true };
  }
  if (!token || typeof token !== 'string') {
    return { success: false, 'error-codes': ['missing-input-response'] };
  }
  try {
    const form = new URLSearchParams();
    form.append('secret', TURNSTILE_SECRET_KEY);
    form.append('response', token);
    if (remoteip) form.append('remoteip', remoteip);
    form.append('idempotency_key', crypto.randomUUID());

    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString()
    });
    return await resp.json();
  } catch (err) {
    return { success: false, 'error-codes': ['internal-error'], message: err.message };
  }
}

async function logSupabaseAuthEvent({ token, userId, email, eventType, ipAddress, userAgent, turnstileVerified }) {
  const userClient = getUserClient(token);
  if (!userClient || !userId) return;
  try {
    await userClient.from('login_logs').insert({
      user_id: userId,
      email: email || '',
      event_type: eventType,
      ip_address: ipAddress || null,
      user_agent: userAgent || null,
      turnstile_verified: Boolean(turnstileVerified)
    });
    if (eventType === 'LOGIN_SUCCESS' || eventType === 'REGISTER') {
      await userClient
        .from('profiles')
        .update({ last_login_at: new Date().toISOString() })
        .eq('id', userId);
    }
  } catch {
    // Non-blocking audit log
  }
}

module.exports = {
  isSupabaseConfigured,
  getBaseClient,
  getUserClient,
  verifySupabaseToken,
  verifyTurnstileToken,
  logSupabaseAuthEvent
};
