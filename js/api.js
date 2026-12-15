/**
 * api.js — API offline-first.
 *
 * - Online: request langsung ke Web App, lalu snapshot latar belakang disegarkan.
 * - Offline: baca dari snapshot lokal; tulis masuk antrean dan dikirim saat online.
 */
import { APP_CONFIG, isApiConfigured } from './config.js';
import { postRaw, getToken, setToken, clearToken } from './http.js';
import { queueWrite, offlineRead, isSnapshotReady, scheduleSync } from './offline.js';

export { getToken, setToken, clearToken };

const WRITE_ACTIONS = new Set([
  'auth.logout',
  'karyawan.create',
  'karyawan.update',
  'karyawan.setStatus',
  'karyawan.uploadDokumen',
  'karyawan.hapusDokumen',
  'proyek.create',
  'proyek.update',
  'proyek.setStatus',
  'absensi.upsert',
  'absensi.bulk',
  'absensi.sync',
  'absensi.potonganSet',
  'absensi.potonganReset',
  'bon.create',
  'gantungan.create'
]);

function isNetworkError(err) {
  return err && (err.code === 'NETWORK' || err.code === 'TIMEOUT');
}

export async function api(action, payload = {}, options = {}) {
  if (!isApiConfigured()) {
    throw new Error('API_URL belum diatur. Buka js/config.js lalu isi URL Web App Apps Script (akhiran /exec).');
  }

  if (WRITE_ACTIONS.has(action)) {
    if (!navigator.onLine) {
      const result = await queueWrite(action, payload);
      window.dispatchEvent(new CustomEvent('offline:queued', { detail: { action } }));
      return result;
    }
    try {
      const data = await postRaw(action, payload, options);
      scheduleSync(1500);
      return data;
    } catch (err) {
      if (isNetworkError(err)) {
        const result = await queueWrite(action, payload);
        window.dispatchEvent(new CustomEvent('offline:queued', { detail: { action } }));
        return result;
      }
      throw err;
    }
  }

  if (!navigator.onLine) {
    return offlineRead(action, payload);
  }

  try {
    return await postRaw(action, payload, options);
  } catch (err) {
    if (isNetworkError(err) && isSnapshotReady()) {
      return offlineRead(action, payload);
    }
    throw err;
  }
}
