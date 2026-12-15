/**
 * sync-ui.js — indikator & tombol sinkron di header.
 */
import { onSyncStatus, syncNow } from './offline.js';
import { toast } from './ui.js';

let initialized = false;

function jamSinkron(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(iso)).replace(/\./g, ':');
  } catch (e) {
    return '—';
  }
}

export function initSyncUi() {
  if (initialized) return;
  initialized = true;

  const btn = document.getElementById('sync-btn');
  const dot = document.getElementById('sync-dot');
  const timeEl = document.getElementById('sync-time');
  const pendingEl = document.getElementById('sync-pending');
  const labelEl = document.getElementById('sync-label');
  if (!btn) return;

  onSyncStatus((state) => {
    if (timeEl) timeEl.textContent = state.lastSyncAt ? `Terakhir ${jamSinkron(state.lastSyncAt)}` : 'Terakhir —';
    if (dot) {
      dot.classList.toggle('is-offline', !state.online);
      dot.classList.toggle('is-syncing', state.syncing);
    }
    if (labelEl) labelEl.textContent = state.syncing ? 'Menyinkron…' : (state.online ? 'Sinkron' : 'Offline');
    if (pendingEl) {
      pendingEl.hidden = !state.pending;
      pendingEl.textContent = String(state.pending);
    }
    btn.title = state.lastSyncAt
      ? `Terakhir sinkron ${jamSinkron(state.lastSyncAt)}`
      : 'Belum pernah sinkron';
  });

  btn.addEventListener('click', async () => {
    if (!navigator.onLine) {
      toast('Tidak ada koneksi. Data offline tetap bisa dipakai.', 'warning', 4000);
      return;
    }
    btn.disabled = true;
    const result = await syncNow({ manual: true });
    btn.disabled = false;

    if (result.ok) {
      const counts = result.counts || {};
      const ringkas = [];
      if (counts.karyawan !== undefined) ringkas.push(`${counts.karyawan} karyawan`);
      if (counts.proyek !== undefined) ringkas.push(`${counts.proyek} proyek`);
      if (counts.absensi !== undefined) ringkas.push(`${counts.absensi} absensi`);
      const pesan = result.flushed
        ? `Sinkron selesai: ${result.flushed} perubahan terkirim, data diperbarui${ringkas.length ? ' (' + ringkas.join(', ') + ')' : ''}.`
        : `Sinkron selesai. Data diperbarui${ringkas.length ? ': ' + ringkas.join(', ') : ''}.`;
      toast(pesan, 'success', 5000);
      if (result.errors && result.errors.length) {
        toast(`${result.errors.length} perubahan ditolak server: ${result.errors[0].message}`, 'warning', 7000);
      }
      window.dispatchEvent(new CustomEvent('sync:complete', { detail: { manual: true } }));
    } else {
      toast(result.error || 'Sinkron gagal. Coba lagi.', 'warning', 6000);
    }
  });

  window.addEventListener('online', () => {
    toast('Kembali online. Menyinkronkan data…', 'info', 3500);
    syncNow({ silent: true }).then((result) => {
      if (result.ok) window.dispatchEvent(new CustomEvent('sync:complete'));
    });
  });
}
