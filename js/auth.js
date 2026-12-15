/**
 * auth.js — sesi login di browser.
 */
import { api, setToken, getToken, clearToken } from './api.js';

const SESSION_KEY = 'dk_session_v1';

export function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || !session.token || !session.expiresAt) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      clearSession();
      return null;
    }
    if (getToken() !== session.token) setToken(session.token);
    return session;
  } catch (e) {
    return null;
  }
}

export function isLoggedIn() {
  return !!getSession();
}

export function getUser() {
  const session = getSession();
  return session ? session.user : null;
}

export function getLemburInfo() {
  const session = getSession();
  return session ? { rate: session.lemburRate, divisor: session.lemburDivisor || 10 } : { rate: null, divisor: 10 };
}

export async function login(username, password) {
  const data = await api('auth.login', { username, password });
  const session = {
    token: data.token,
    expiresAt: data.expiresAt,
    user: data.user,
    lemburRate: data.lemburRate,
    lemburDivisor: data.lemburDivisor,
    appVersion: data.appVersion
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  setToken(data.token);
  return session;
}

export async function logout() {
  try {
    await api('auth.logout');
  } catch (e) {
    // Sesi mungkin sudah kedaluwarsa; tetap bersihkan sisi browser.
  }
  clearSession();
}

export function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* abaikan */ }
  clearToken();
}
