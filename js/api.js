/**
 * api.js — wrapper fetch ke Web App Apps Script.
 * Body dikirim sebagai text/plain + JSON agar tidak memicu preflight CORS.
 */
import { APP_CONFIG, isApiConfigured } from './config.js';

const TOKEN_KEY = 'dk_token_v1';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (e) { /* localStorage tidak tersedia */ }
}

export function clearToken() {
  setToken('');
}

export async function api(action, payload = {}, options = {}) {
  if (!isApiConfigured()) {
    throw new Error('API_URL belum diatur. Buka js/config.js lalu isi URL Web App Apps Script (akhiran /exec).');
  }

  const controller = new AbortController();
  const timeout = options.timeout || APP_CONFIG.REQUEST_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeout);

  let response;
  try {
    response = await fetch(APP_CONFIG.API_URL, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token: getToken(), payload }),
      signal: controller.signal
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Permintaan melebihi batas waktu. Periksa koneksi lalu coba lagi.');
    }
    throw new Error('Tidak dapat menghubungi server. Periksa koneksi internet dan URL Web App.');
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`Respons server tidak valid (HTTP ${response.status}). Pastikan Web App di-deploy dengan akses "Anyone" dan URL berakhiran /exec.`);
  }

  if (!data || data.ok !== true) {
    const info = (data && data.error) || {};
    const error = new Error(info.message || 'Terjadi kesalahan pada server.');
    error.code = info.code || 'SERVER';
    error.fields = info.fields || null;
    if (error.code === 'UNAUTHORIZED' && action !== 'auth.login') {
      window.dispatchEvent(new CustomEvent('auth:expired'));
    }
    throw error;
  }

  return data.data;
}
