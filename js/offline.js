/**
 * offline.js — snapshot data lengkap di browser + antrean tulis offline.
 *
 * - Saat login pertama / tombol Sinkron: unduh snapshot lewat action sync.export.
 * - Saat offline: daftar, rekap, saldo, dan beranda dihitung dari snapshot.
 * - Saat offline: absensi, bon, gantungan, dan edit data yang sudah ada
 *   disimpan ke antrean lalu dikirim otomatis ketika online.
 * - Tambah karyawan/proyek baru dan unggah dokumen tetap memerlukan koneksi.
 */
import { postRaw } from './http.js';
import { todayKey } from './utils.js';

const DB_NAME = 'ssp_offline_v1';
const STORE = 'kv';
const BLOCKED_OFFLINE = new Set([
  'karyawan.create',
  'proyek.create',
  'karyawan.uploadDokumen',
  'karyawan.hapusDokumen'
]);

let dbPromise = null;
let snapshot = null;
let queue = [];
let lastSyncAt = '';
let syncing = false;
let lastError = '';
let initialized = false;
let syncTimer = null;
const listeners = new Set();

/* ============================ penyimpanan ============================ */

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('IndexedDB tidak tersedia')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function kvGet(key) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    try {
      const raw = localStorage.getItem('ssp_kv_' + key);
      return raw ? JSON.parse(raw) : null;
    } catch (e2) {
      return null;
    }
  }
}

async function kvSet(key, value) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    try { localStorage.setItem('ssp_kv_' + key, JSON.stringify(value)); } catch (e2) { /* penyimpanan penuh */ }
  }
}

/* ============================ status ============================ */

function emit() {
  const state = getSyncState();
  listeners.forEach((fn) => {
    try { fn(state); } catch (e) { /* abaikan listener rusak */ }
  });
}

export function getSyncState() {
  return {
    ready: !!snapshot,
    online: navigator.onLine,
    syncing,
    lastSyncAt,
    lastError,
    pending: queue.length,
    exportedAt: snapshot ? snapshot.exportedAt : '',
    counts: snapshot ? snapshot.counts : null
  };
}

export function onSyncStatus(fn) {
  listeners.add(fn);
  try { fn(getSyncState()); } catch (e) { /* abaikan */ }
  return () => listeners.delete(fn);
}

export function isSnapshotReady() {
  return !!snapshot;
}

export function isOffline() {
  return !navigator.onLine;
}

/* ============================ sinkronisasi ============================ */

export async function initOffline() {
  if (initialized) {
    scheduleSync(500);
    return getSyncState();
  }
  initialized = true;
  snapshot = await kvGet('snapshot');
  queue = (await kvGet('queue')) || [];
  lastSyncAt = (await kvGet('lastSyncAt')) || '';
  emit();

  if (!snapshot) {
    await syncNow({ silent: true });
  } else {
    scheduleSync(1200);
  }

  // Sinkron latar belakang berkala + saat tab kembali aktif.
  setInterval(() => {
    if (navigator.onLine && !syncing) syncNow({ silent: true });
  }, 10 * 60 * 1000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) scheduleSync(2000);
  });

  return getSyncState();
}

export function scheduleSync(delay = 1500) {
  if (syncTimer) return;
  syncTimer = setTimeout(() => {
    syncTimer = null;
    if (navigator.onLine) syncNow({ silent: true });
  }, delay);
}

export async function syncNow(options = {}) {
  if (syncing) return { ok: false, busy: true, state: getSyncState() };
  if (!navigator.onLine) {
    lastError = 'Tidak ada koneksi internet. Data tetap bisa dipakai offline.';
    emit();
    return { ok: false, error: lastError, state: getSyncState() };
  }

  syncing = true;
  lastError = '';
  emit();

  let flushed = 0;
  const errors = [];
  let remaining = queue.slice();

  try {
    while (remaining.length) {
      const op = remaining[0];
      try {
        await postRaw(op.action, op.payload, op.options || {});
        remaining.shift();
        flushed++;
      } catch (err) {
        if (err.code === 'NETWORK' || err.code === 'TIMEOUT' || err.code === 'LIMIT' || err.code === 'SERVER') {
          lastError = err.message;
          break;
        }
        remaining.shift();
        errors.push({ action: op.action, message: err.message });
      }
    }

    queue = remaining;
    await kvSet('queue', queue);

    if (lastError) {
      emit();
      return { ok: false, error: lastError, flushed, errors, state: getSyncState() };
    }

    const data = await postRaw('sync.export', {});
    snapshot = Object.assign({ potongan: [] }, data);
    lastSyncAt = data.exportedAt || new Date().toISOString();
    await kvSet('snapshot', snapshot);
    await kvSet('lastSyncAt', lastSyncAt);
    emit();
    return {
      ok: true,
      flushed,
      errors,
      counts: data.counts,
      exportedAt: lastSyncAt,
      state: getSyncState()
    };
  } catch (err) {
    lastError = err.message;
    emit();
    return { ok: false, error: err.message, flushed, errors, state: getSyncState() };
  } finally {
    syncing = false;
    emit();
  }
}

/* ============================ helper data ============================ */

function karyawanList() { return (snapshot && snapshot.karyawan) || []; }
function proyekList() { return (snapshot && snapshot.proyek) || []; }
function absensiList() { return (snapshot && snapshot.absensi) || []; }
function bonList() { return (snapshot && snapshot.bon) || []; }
function gantunganList() { return (snapshot && snapshot.gantungan) || []; }
function potonganList() { return (snapshot && snapshot.potongan) || []; }

function findKaryawan(uid) {
  return karyawanList().find((k) => k.uid === uid) || null;
}

function findProyek(id) {
  return proyekList().find((p) => p.idProyek === id) || null;
}

function namaKaryawan(uid) {
  const k = findKaryawan(uid);
  return k ? k.nama : uid;
}

function indexProyek() {
  const map = {};
  proyekList().forEach((p) => { map[p.idProyek] = p; });
  return map;
}

function addDays(key, delta) {
  const d = new Date(key + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(delta || 0));
  return d.toISOString().slice(0, 10);
}

function daysBetween(dari, sampai) {
  return Math.round((new Date(sampai + 'T00:00:00Z') - new Date(dari + 'T00:00:00Z')) / 86400000) + 1;
}

function dateRangeList(dari, sampai) {
  const out = [];
  let cursor = dari;
  while (cursor <= sampai && out.length < 400) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return out;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function hariKredit(row) {
  if (!row || row.status !== 'Hadir') return 0;
  const masuk = !!String(row.jamMasuk || '').trim();
  const pulang = !!String(row.jamPulang || '').trim();
  if (masuk && pulang) return 1;
  if (masuk || pulang) return 0.5;
  return 1;
}

function validasiOfflineError(message, fields) {
  const err = new Error(message);
  err.code = 'VALIDASI';
  err.fields = fields || null;
  return err;
}

/* ============================ baca lokal ============================ */

export function offlineRead(action, payload = {}) {
  if (!snapshot) {
    const err = new Error('Data offline belum tersedia. Sambungkan internet lalu tekan Sinkron sekali.');
    err.code = 'OFFLINE';
    throw err;
  }

  switch (action) {
    case 'dashboard.summary': return localDashboard();
    case 'karyawan.list': return localKaryawanList(payload);
    case 'karyawan.get': {
      const k = findKaryawan(String(payload.uid || '').toUpperCase());
      if (!k) throw validasiOfflineError('Karyawan tidak ditemukan.');
      return { karyawan: k };
    }
    case 'karyawan.detail': return localKaryawanDetail(payload);
    case 'proyek.list': return localProyekList(payload);
    case 'absensi.harian': return localAbsensiHarian(payload);
    case 'absensi.rekap': return localRekap(payload);
    case 'absensi.rekapProyek': return localRekapProyek(payload);
    case 'bon.list': return localBonList(payload);
    case 'bon.saldo': return localBonSaldo(payload);
    case 'gantungan.list': return localGantunganList(payload);
    case 'gantungan.saldo': return localGantunganSaldo(payload);
    default: {
      const err = new Error('Aksi ini belum tersedia saat offline.');
      err.code = 'OFFLINE';
      throw err;
    }
  }
}

function localKaryawanList(payload) {
  const q = String(payload.q || '').trim().toLowerCase();
  const status = String(payload.status || '').trim();
  let list = karyawanList().slice();
  if (status) list = list.filter((k) => k.status === status);
  if (q) {
    list = list.filter((k) => (`${k.nama} ${k.uid} ${k.noHp || ''} ${k.alamat || ''}`).toLowerCase().includes(q));
  }
  list.sort((a, b) => {
    const an = a.nama.toLowerCase();
    const bn = b.nama.toLowerCase();
    if (an !== bn) return an < bn ? -1 : 1;
    return a.uid < b.uid ? -1 : (a.uid > b.uid ? 1 : 0);
  });
  return { items: list, total: list.length };
}

function localProyekList(payload) {
  let list = proyekList().slice();
  if (payload.status) list = list.filter((p) => p.status === payload.status);
  if (payload.pelaksana) list = list.filter((p) => p.pelaksana === payload.pelaksana);
  list.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'Aktif' ? -1 : 1;
    return a.idProyek < b.idProyek ? -1 : (a.idProyek > b.idProyek ? 1 : 0);
  });
  return {
    items: list,
    total: list.length,
    pelaksanaList: (snapshot.pelaksanaList || []).slice()
  };
}

function localAbsensiHarian(payload) {
  const tanggal = payload.tanggal || todayKey();
  const proyekId = String(payload.proyekId || '').toUpperCase();
  const proyekMap = indexProyek();
  const karyawanMap = {};
  karyawanList().forEach((k) => { karyawanMap[k.uid] = k; });

  const rowsToday = absensiList().filter((r) => r.tanggal === tanggal);
  const perUid = {};
  rowsToday.forEach((r) => {
    if (!perUid[r.uid]) perUid[r.uid] = [];
    perUid[r.uid].push(r);
  });

  const uids = {};
  karyawanList().forEach((k) => { if (k.status === 'Aktif') uids[k.uid] = true; });
  rowsToday.forEach((r) => { uids[r.uid] = true; });

  const rows = [];
  Object.keys(uids).sort((a, b) => {
    const ka = karyawanMap[a];
    const kb = karyawanMap[b];
    const na = ka ? ka.nama.toLowerCase() : a;
    const nb = kb ? kb.nama.toLowerCase() : b;
    return na < nb ? -1 : (na > nb ? 1 : 0);
  }).forEach((uid) => {
    const k = karyawanMap[uid] || null;
    let mine = perUid[uid] || [];
    if (proyekId) mine = mine.filter((r) => r.proyekId === proyekId);

    if (mine.length) {
      mine.slice().sort((a, b) => (a.proyekId < b.proyekId ? -1 : 1)).forEach((r) => {
        const p = proyekMap[r.proyekId];
        rows.push({
          id: r.id,
          uid,
          nama: k ? k.nama : uid,
          statusKaryawan: k ? k.status : 'Nonaktif',
          tanggal,
          proyekId: r.proyekId,
          proyekNama: p ? p.nama : '(proyek tidak ditemukan)',
          proyekPelaksana: p ? p.pelaksana : '',
          status: r.status,
          jamMasuk: r.jamMasuk,
          jamPulang: r.jamPulang,
          jamLembur: Number(r.jamLembur) || 0,
          hariKredit: hariKredit(r),
          keterangan: r.keterangan,
          belumAbsen: false
        });
      });
    } else if (k && k.status === 'Aktif') {
      const p2 = proyekId ? proyekMap[proyekId] : null;
      rows.push({
        id: '',
        uid,
        nama: k.nama,
        statusKaryawan: k.status,
        tanggal,
        proyekId: proyekId || '',
        proyekNama: p2 ? p2.nama : '',
        proyekPelaksana: p2 ? p2.pelaksana : '',
        status: 'Belum absen',
        jamMasuk: '',
        jamPulang: '',
        jamLembur: 0,
        hariKredit: 0,
        keterangan: '',
        belumAbsen: true
      });
    }
  });

  const sudah = {};
  const belum = {};
  let totalLembur = 0;
  rows.forEach((r) => {
    if (r.belumAbsen) belum[r.uid] = true; else sudah[r.uid] = true;
    totalLembur += r.jamLembur;
  });

  return {
    tanggal,
    proyekId,
    rows,
    proyekAktif: proyekList().filter((p) => p.status === 'Aktif'),
    ringkasan: {
      totalKaryawan: Object.keys(uids).length,
      sudahAbsen: Object.keys(sudah).length,
      belumAbsen: Object.keys(belum).length,
      totalLembur: round2(totalLembur)
    },
    offline: true
  };
}

function localAggregate(k, rows, proyekMap, potCtx) {
  const statusDates = { Hadir: {}, Izin: {}, Sakit: {}, Alpha: {} };
  const kreditTanggal = {};
  const harian = {};
  const perProyek = {};
  const rank = { alpha: 0, sakit: 1, izin: 2, setengah: 3, penuh: 4 };
  let totalLembur = 0;

  function pick(current, next) {
    if (!current) return next;
    return (rank[next] || 0) > (rank[current] || 0) ? next : current;
  }

  rows.forEach((r) => {
    if (statusDates[r.status]) statusDates[r.status][r.tanggal] = true;
    totalLembur += Number(r.jamLembur) || 0;

    if (r.status === 'Hadir') {
      const kredit = hariKredit(r);
      if (!kreditTanggal[r.tanggal] || kredit > kreditTanggal[r.tanggal]) kreditTanggal[r.tanggal] = kredit;
      harian[r.tanggal] = pick(harian[r.tanggal], kredit >= 1 ? 'penuh' : 'setengah');
    } else if (r.status === 'Izin' || r.status === 'Sakit' || r.status === 'Alpha') {
      harian[r.tanggal] = pick(harian[r.tanggal], r.status.toLowerCase());
    }

    if (!perProyek[r.proyekId]) {
      const p = proyekMap[r.proyekId];
      perProyek[r.proyekId] = {
        proyekId: r.proyekId,
        nama: p ? p.nama : '(proyek tidak ditemukan)',
        pelaksana: p ? p.pelaksana : '',
        kreditTanggal: {},
        lembur: 0
      };
    }
    const pp = perProyek[r.proyekId];
    if (r.status === 'Hadir') {
      const kredit = hariKredit(r);
      if (!pp.kreditTanggal[r.tanggal] || kredit > pp.kreditTanggal[r.tanggal]) {
        pp.kreditTanggal[r.tanggal] = kredit;
      }
    }
    pp.lembur += Number(r.jamLembur) || 0;
  });

  let hariPenuh = 0;
  let hariSetengah = 0;
  Object.keys(kreditTanggal).forEach((t) => {
    if (kreditTanggal[t] >= 1) hariPenuh++;
    else hariSetengah++;
  });
  const hariKerja = round2(hariPenuh + hariSetengah * 0.5);
  const upahHarian = Number(k.upahHarian) || 0;
  const tarifLembur = localTarifLembur(k);
  const upahKotor = Math.round(hariKerja * upahHarian + totalLembur * tarifLembur);

  const autoPotongan = Math.round((potCtx && potCtx.saldoBon[k.uid]) || 0);
  const override = potCtx ? potCtx.manual[k.uid] : null;
  const potonganBon = override ? (Number(override.jumlah) || 0) : autoPotongan;
  const upahBersih = upahKotor - potonganBon;

  const breakdown = Object.keys(perProyek).map((id) => {
    const pp = perProyek[id];
    let penuh = 0;
    let setengah = 0;
    Object.keys(pp.kreditTanggal).forEach((t) => {
      if (pp.kreditTanggal[t] >= 1) penuh++;
      else setengah++;
    });
    return {
      proyekId: pp.proyekId,
      nama: pp.nama,
      pelaksana: pp.pelaksana,
      hariHadir: round2(penuh + setengah * 0.5),
      hariPenuh: penuh,
      hariSetengah: setengah,
      totalLembur: round2(pp.lembur)
    };
  }).filter((pp) => pp.hariHadir > 0 || pp.totalLembur > 0);

  breakdown.sort((a, b) => {
    if (b.hariHadir !== a.hariHadir) return b.hariHadir - a.hariHadir;
    return a.nama < b.nama ? -1 : 1;
  });

  return {
    uid: k.uid,
    nama: k.nama,
    statusKaryawan: k.status,
    upahHarian,
    hadir: Object.keys(statusDates.Hadir).length,
    izin: Object.keys(statusDates.Izin).length,
    sakit: Object.keys(statusDates.Sakit).length,
    alpha: Object.keys(statusDates.Alpha).length,
    hariPenuh,
    hariSetengah,
    hariKerja,
    harian,
    totalLembur: round2(totalLembur),
    tarifLembur,
    upahKotor,
    estimasiUpah: upahKotor,
    saldoBon: autoPotongan,
    potonganBon,
    potonganMode: override ? 'manual' : 'otomatis',
    potonganId: override ? override.id : '',
    potonganKeterangan: override ? (override.keterangan || '') : '',
    potonganDiperbaruiPada: override ? (override.diperbaruiPada || '') : '',
    upahBersih,
    perProyek: breakdown
  };
}

function localSaldoBonMap() {
  const map = {};
  bonList().forEach((b) => {
    const uid = b.uid;
    if (map[uid] === undefined) map[uid] = 0;
    const j = Number(b.jumlah) || 0;
    if (b.jenis === 'Bon') map[uid] += j;
    else if (b.jenis === 'Pelunasan' || b.jenis === 'Pembatalan') map[uid] -= j;
  });
  Object.keys(map).forEach((uid) => { map[uid] = Math.round(map[uid]); });
  return map;
}

function localPotonganContext(dari, sampai) {
  const manual = {};
  potonganList().forEach((p) => {
    if (p.dari === dari && p.sampai === sampai) manual[p.uid] = p;
  });
  return { saldoBon: localSaldoBonMap(), manual };
}

function localTarifLembur(k) {
  const info = snapshot.tarifInfo || {};
  if (info.mode === 'global' && info.tarifGlobal !== null && info.tarifGlobal !== undefined) {
    return Number(info.tarifGlobal) || 0;
  }
  return Math.round((Number(k.upahHarian) || 0) / (Number(info.pembagi) || 10));
}

function resolveRekapRange(payload) {
  let dari;
  let sampai;
  if (payload.dari || payload.sampai) {
    dari = payload.dari || payload.sampai;
    sampai = payload.sampai || payload.dari;
  } else if (payload.bulan || payload.tahun) {
    const bulan = parseInt(payload.bulan, 10);
    const tahun = parseInt(payload.tahun, 10);
    const last = new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
    dari = `${tahun}-${String(bulan).padStart(2, '0')}-01`;
    sampai = `${tahun}-${String(bulan).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  } else {
    sampai = todayKey();
    dari = addDays(sampai, -27);
  }
  if (dari > sampai) throw validasiOfflineError('Tanggal awal harus sebelum tanggal akhir.');
  if (daysBetween(dari, sampai) > 62) throw validasiOfflineError('Periode rekap maksimal 62 hari (sekitar 2 bulan).');
  return { dari, sampai };
}

function localRekap(payload) {
  const { dari, sampai } = resolveRekapRange(payload);
  const uid = String(payload.uid || '').toUpperCase();
  const proyekId = String(payload.proyekId || '').toUpperCase();
  const pelaksana = String(payload.pelaksana || '').trim();
  const proyekMap = indexProyek();

  const rows = absensiList().filter((r) => {
    if (r.tanggal < dari || r.tanggal > sampai) return false;
    if (uid && r.uid !== uid) return false;
    if (proyekId && r.proyekId !== proyekId) return false;
    if (pelaksana) {
      const p = proyekMap[r.proyekId];
      if (!p || p.pelaksana !== pelaksana) return false;
    }
    return true;
  });

  const perUid = {};
  rows.forEach((r) => {
    if (!perUid[r.uid]) perUid[r.uid] = [];
    perUid[r.uid].push(r);
  });

  const potCtx = localPotonganContext(dari, sampai);
  const items = [];
  karyawanList().forEach((k) => {
    if (uid && k.uid !== uid) return;
    if (!uid && (proyekId || pelaksana) && !perUid[k.uid]) return;
    if (!uid && !proyekId && !pelaksana && k.status !== 'Aktif' && !perUid[k.uid]) return;
    items.push(localAggregate(k, perUid[k.uid] || [], proyekMap, potCtx));
  });

  if (uid && !items.length) {
    const single = findKaryawan(uid);
    if (single) items.push(localAggregate(single, [], proyekMap, potCtx));
  }

  const totals = {
    hadir: 0, izin: 0, sakit: 0, alpha: 0,
    hariPenuh: 0, hariSetengah: 0, hariKerja: 0,
    totalLembur: 0, upahKotor: 0, estimasiUpah: 0,
    saldoBon: 0, potonganBon: 0, upahBersih: 0
  };
  items.forEach((it) => {
    totals.hadir += it.hadir;
    totals.izin += it.izin;
    totals.sakit += it.sakit;
    totals.alpha += it.alpha;
    totals.hariPenuh += it.hariPenuh;
    totals.hariSetengah += it.hariSetengah;
    totals.hariKerja += it.hariKerja;
    totals.totalLembur += it.totalLembur;
    totals.upahKotor += it.upahKotor;
    totals.estimasiUpah += it.upahKotor;
    totals.saldoBon += it.saldoBon;
    totals.potonganBon += it.potonganBon;
    totals.upahBersih += it.upahBersih;
  });
  totals.totalLembur = round2(totals.totalLembur);
  totals.hariKerja = round2(totals.hariKerja);

  return {
    items,
    totals,
    periode: { dari, sampai, jumlahHari: daysBetween(dari, sampai) },
    tanggalList: dateRangeList(dari, sampai),
    filter: { uid, proyekId, pelaksana },
    tarifInfo: snapshot.tarifInfo || null,
    pelaksanaList: (snapshot.pelaksanaList || []).slice(),
    proyekList: proyekList().map((p) => ({
      idProyek: p.idProyek, nama: p.nama, pelaksana: p.pelaksana, status: p.status
    })),
    offline: true
  };
}

function localRekapProyek(payload) {
  const proyekId = String(payload.proyekId || '').toUpperCase();
  const proyek = findProyek(proyekId);
  if (!proyek) throw validasiOfflineError('Proyek tidak ditemukan.');
  const { dari, sampai } = resolveRekapRange(payload);
  const proyekMap = indexProyek();
  const rows = absensiList().filter((r) => r.proyekId === proyekId && r.tanggal >= dari && r.tanggal <= sampai);
  const perUid = {};
  rows.forEach((r) => {
    if (!perUid[r.uid]) perUid[r.uid] = [];
    perUid[r.uid].push(r);
  });

  const items = Object.keys(perUid).map((uid) => {
    const k = findKaryawan(uid) || { uid, nama: uid, upahHarian: 0, status: 'Nonaktif' };
    const agg = localAggregate(k, perUid[uid], proyekMap);
    return {
      uid: agg.uid,
      nama: agg.nama,
      statusKaryawan: agg.statusKaryawan,
      upahHarian: agg.upahHarian,
      hariHadir: agg.hariKerja,
      hariPenuh: agg.hariPenuh,
      hariSetengah: agg.hariSetengah,
      totalLembur: agg.totalLembur,
      tarifLembur: agg.tarifLembur,
      estimasiUpah: agg.estimasiUpah
    };
  }).sort((a, b) => (a.nama.toLowerCase() < b.nama.toLowerCase() ? -1 : 1));

  const totals = { hariHadir: 0, hariPenuh: 0, hariSetengah: 0, totalLembur: 0, estimasiUpah: 0 };
  items.forEach((it) => {
    totals.hariHadir += it.hariHadir;
    totals.hariPenuh += it.hariPenuh;
    totals.hariSetengah += it.hariSetengah;
    totals.totalLembur += it.totalLembur;
    totals.estimasiUpah += it.estimasiUpah;
  });
  totals.hariHadir = round2(totals.hariHadir);
  totals.totalLembur = round2(totals.totalLembur);

  return {
    proyek: {
      idProyek: proyek.idProyek,
      nama: proyek.nama,
      lokasi: proyek.lokasi,
      pelaksana: proyek.pelaksana,
      status: proyek.status
    },
    items,
    totals,
    periode: { dari, sampai },
    tarifInfo: snapshot.tarifInfo || null,
    offline: true
  };
}

function localKaryawanDetail(payload) {
  const uid = String(payload.uid || '').toUpperCase();
  const k = findKaryawan(uid);
  if (!k) throw validasiOfflineError('Karyawan tidak ditemukan.');
  const today = todayKey();
  const bulan = parseInt(payload.bulan, 10) || Number(today.slice(5, 7));
  const tahun = parseInt(payload.tahun, 10) || Number(today.slice(0, 4));
  const last = new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
  const dari = `${tahun}-${String(bulan).padStart(2, '0')}-01`;
  const sampai = `${tahun}-${String(bulan).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  const proyekMap = indexProyek();
  const rows = absensiList().filter((r) => r.uid === uid && r.tanggal >= dari && r.tanggal <= sampai);
  const ringkasan = localAggregate(k, rows, proyekMap, localPotonganContext(dari, sampai));
  ringkasan.periode = { bulan, tahun, dari, sampai };
  ringkasan.tarifInfo = snapshot.tarifInfo || null;

  return {
    karyawan: k,
    dokumen: [],
    ringkasan,
    saldoBon: localSaldoBonKaryawan(uid),
    saldoGantungan: localSaldoGantunganKaryawan(uid),
    periode: { bulan, tahun },
    offline: true
  };
}

function localBonRowsWithNama() {
  return bonList().map((b) => ({ ...b, nama: namaKaryawan(b.uid) }));
}

function localSaldoBonKaryawan(uid) {
  const k = findKaryawan(uid);
  const e = {
    uid,
    nama: k ? k.nama : uid,
    statusKaryawan: k ? k.status : '',
    totalBon: 0,
    totalPelunasan: 0,
    totalPembatalan: 0,
    saldo: 0
  };
  bonList().forEach((b) => {
    if (b.uid !== uid) return;
    if (b.jenis === 'Bon') e.totalBon += Number(b.jumlah) || 0;
    else if (b.jenis === 'Pelunasan') e.totalPelunasan += Number(b.jumlah) || 0;
    else if (b.jenis === 'Pembatalan') e.totalPembatalan += Number(b.jumlah) || 0;
  });
  e.totalBon = Math.round(e.totalBon);
  e.totalPelunasan = Math.round(e.totalPelunasan);
  e.totalPembatalan = Math.round(e.totalPembatalan);
  e.saldo = Math.round(e.totalBon - e.totalPelunasan - e.totalPembatalan);
  return e;
}

function localHitungSaldoBon() {
  const map = {};
  bonList().forEach((b) => {
    if (!map[b.uid]) map[b.uid] = localSaldoBonKaryawan(b.uid);
  });
  const list = Object.keys(map).map((uid) => map[uid])
    .filter((e) => e.totalBon > 0 || e.totalPelunasan > 0 || e.totalPembatalan > 0);
  list.sort((a, b) => {
    if (b.saldo !== a.saldo) return b.saldo - a.saldo;
    return a.nama.toLowerCase() < b.nama.toLowerCase() ? -1 : 1;
  });
  let total = 0;
  let jumlahKaryawan = 0;
  list.forEach((e) => {
    total += e.saldo;
    if (e.saldo !== 0) jumlahKaryawan++;
  });
  return { perKaryawan: list, total: Math.round(total), jumlahKaryawan };
}

function localBonList(payload) {
  const uid = String(payload.uid || '').toUpperCase();
  const dari = payload.dari || '';
  const sampai = payload.sampai || '';
  const page = Math.max(1, parseInt(payload.page, 10) || 1);
  const pageSize = Math.min(500, Math.max(5, parseInt(payload.pageSize, 10) || 20));

  let rows = localBonRowsWithNama().filter((b) => {
    if (uid && b.uid !== uid) return false;
    if (dari && b.tanggal < dari) return false;
    if (sampai && b.tanggal > sampai) return false;
    return true;
  });
  rows.sort((a, b) => {
    if (a.tanggal !== b.tanggal) return a.tanggal < b.tanggal ? 1 : -1;
    return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
  });

  const total = rows.length;
  const start = (page - 1) * pageSize;
  const items = rows.slice(start, start + pageSize).map((b) => ({
    id: b.id, uid: b.uid, nama: b.nama, tanggal: b.tanggal, jumlah: b.jumlah,
    keterangan: b.keterangan, jenis: b.jenis, dibuatPada: b.dibuatPada
  }));
  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    filter: { uid, dari, sampai },
    offline: true
  };
}

function localBonSaldo(payload) {
  const uid = String(payload.uid || '').toUpperCase();
  if (uid) {
    const satu = localSaldoBonKaryawan(uid);
    return { items: [satu], total: satu.saldo };
  }
  const all = localHitungSaldoBon();
  return { items: all.perKaryawan, total: all.total, jumlahKaryawan: all.jumlahKaryawan };
}

function localSaldoGantunganKaryawan(uid) {
  const k = findKaryawan(uid);
  const e = {
    uid,
    nama: k ? k.nama : uid,
    statusKaryawan: k ? k.status : '',
    totalHariDitahan: 0,
    totalHariDilepas: 0,
    saldoHari: 0,
    totalNominalDitahan: 0,
    totalNominalDilepas: 0,
    saldoNominal: 0
  };
  gantunganList().forEach((g) => {
    if (g.uid !== uid) return;
    if (g.jenis === 'Gantungan') {
      e.totalHariDitahan += Number(g.jumlahHari) || 0;
      e.totalNominalDitahan += Number(g.nominal) || 0;
    } else if (g.jenis === 'Pelepasan') {
      e.totalHariDilepas += Number(g.jumlahHari) || 0;
      e.totalNominalDilepas += Number(g.nominal) || 0;
    }
  });
  e.totalHariDitahan = round2(e.totalHariDitahan);
  e.totalHariDilepas = round2(e.totalHariDilepas);
  e.saldoHari = round2(e.totalHariDitahan - e.totalHariDilepas);
  e.totalNominalDitahan = Math.round(e.totalNominalDitahan);
  e.totalNominalDilepas = Math.round(e.totalNominalDilepas);
  e.saldoNominal = Math.round(e.totalNominalDitahan - e.totalNominalDilepas);
  return e;
}

function localHitungSaldoGantungan() {
  const map = {};
  gantunganList().forEach((g) => {
    if (!map[g.uid]) map[g.uid] = localSaldoGantunganKaryawan(g.uid);
  });
  const list = Object.keys(map).map((uid) => map[uid])
    .filter((e) => e.totalHariDitahan > 0 || e.totalHariDilepas > 0);
  list.sort((a, b) => {
    if (b.saldoNominal !== a.saldoNominal) return b.saldoNominal - a.saldoNominal;
    return a.nama.toLowerCase() < b.nama.toLowerCase() ? -1 : 1;
  });
  let total = 0;
  let totalHari = 0;
  let jumlahKaryawan = 0;
  list.forEach((e) => {
    total += e.saldoNominal;
    totalHari += e.saldoHari;
    if (e.saldoNominal !== 0 || e.saldoHari !== 0) jumlahKaryawan++;
  });
  return { perKaryawan: list, total: Math.round(total), totalHari: round2(totalHari), jumlahKaryawan };
}

function localGantunganSaldo(payload) {
  const uid = String(payload.uid || '').toUpperCase();
  if (uid) {
    const satu = localSaldoGantunganKaryawan(uid);
    return {
      items: [satu],
      total: satu.saldoNominal,
      totalHari: satu.saldoHari,
      jumlahKaryawan: (satu.saldoNominal !== 0 || satu.saldoHari !== 0) ? 1 : 0
    };
  }
  const all = localHitungSaldoGantungan();
  return {
    items: all.perKaryawan,
    total: all.total,
    totalHari: all.totalHari,
    jumlahKaryawan: all.jumlahKaryawan
  };
}

function localGantunganList(payload) {
  const uid = String(payload.uid || '').toUpperCase();
  const dari = payload.dari || '';
  const sampai = payload.sampai || '';
  const page = Math.max(1, parseInt(payload.page, 10) || 1);
  const pageSize = Math.min(500, Math.max(5, parseInt(payload.pageSize, 10) || 20));

  let rows = gantunganList().map((g) => ({ ...g, nama: namaKaryawan(g.uid) })).filter((g) => {
    if (uid && g.uid !== uid) return false;
    if (dari && g.tanggal < dari) return false;
    if (sampai && g.tanggal > sampai) return false;
    return true;
  });
  rows.sort((a, b) => {
    if (a.tanggal !== b.tanggal) return a.tanggal < b.tanggal ? 1 : -1;
    return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
  });

  const total = rows.length;
  const start = (page - 1) * pageSize;
  const items = rows.slice(start, start + pageSize).map((g) => ({
    id: g.id, uid: g.uid, nama: g.nama, tanggal: g.tanggal, jenis: g.jenis,
    jumlahHari: g.jumlahHari, upahHarian: g.upahHarian, nominal: g.nominal,
    keterangan: g.keterangan, dibuatPada: g.dibuatPada
  }));
  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    filter: { uid, dari, sampai },
    offline: true
  };
}

function localHitungRilis(uid, hariRilis) {
  const rows = gantunganList().filter((g) => g.uid === uid).slice()
    .sort((a, b) => (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)));
  const q = [];
  rows.forEach((r) => {
    if (r.jenis === 'Gantungan') {
      q.push({ sisa: Number(r.jumlahHari) || 0, upah: Number(r.upahHarian) || 0 });
    } else if (r.jenis === 'Pelepasan') {
      let sisaRilis = Number(r.jumlahHari) || 0;
      while (sisaRilis > 1e-9 && q.length) {
        const ambil = Math.min(sisaRilis, q[0].sisa);
        q[0].sisa -= ambil;
        sisaRilis -= ambil;
        if (q[0].sisa <= 1e-9) q.shift();
      }
    }
  });

  let sisa = hariRilis;
  let nominal = 0;
  while (sisa > 1e-9 && q.length) {
    const take = Math.min(sisa, q[0].sisa);
    nominal += take * q[0].upah;
    q[0].sisa -= take;
    sisa -= take;
    if (q[0].sisa <= 1e-9) q.shift();
  }
  if (sisa > 1e-9) return null;
  let sisaHari = 0;
  q.forEach((item) => { sisaHari += item.sisa; });
  return {
    nominal: Math.round(nominal),
    upahEfektif: Math.round(nominal / hariRilis),
    sisaHari: round2(sisaHari)
  };
}

function localDashboard() {
  const today = todayKey();
  const monthKey = today.slice(0, 7);
  const hadir = {};
  let totalLembur = 0;
  absensiList().forEach((r) => {
    if (r.tanggal === today && r.status === 'Hadir') hadir[r.uid] = true;
    if (String(r.tanggal).slice(0, 7) === monthKey) totalLembur += Number(r.jamLembur) || 0;
  });
  const bon = localHitungSaldoBon();
  const gantungan = localHitungSaldoGantungan();
  const pelaksanaList = snapshot.pelaksanaList || [];
  const perPelaksana = pelaksanaList.map((nama) => {
    const milik = proyekList().filter((p) => p.pelaksana === nama);
    return {
      pelaksana: nama,
      total: milik.length,
      aktif: milik.filter((p) => p.status === 'Aktif').length
    };
  });

  return {
    tanggal: today,
    karyawanAktif: karyawanList().filter((k) => k.status === 'Aktif').length,
    karyawanTotal: karyawanList().length,
    hadirHariIni: Object.keys(hadir).length,
    proyekAktif: proyekList().filter((p) => p.status === 'Aktif').length,
    proyekTotal: proyekList().length,
    proyekPerPelaksana: perPelaksana,
    totalLemburBulanIni: round2(totalLembur),
    totalSaldoBon: bon.total,
    jumlahKaryawanSaldoBon: bon.jumlahKaryawan,
    totalSaldoGantungan: gantungan.total,
    totalHariGantungan: gantungan.totalHari,
    jumlahKaryawanGantungan: gantungan.jumlahKaryawan,
    offline: true
  };
}

/* ============================ tulis lokal ============================ */

export async function queueWrite(action, payload) {
  if (BLOCKED_OFFLINE.has(action)) {
    throw new Error('Aksi ini memerlukan koneksi internet. Sambungkan perangkat lalu coba lagi.');
  }
  const result = applyLocalWrite(action, payload);
  queue.push({ action, payload, at: new Date().toISOString() });
  await kvSet('queue', queue);
  await kvSet('snapshot', snapshot);
  emit();
  return Object.assign({}, result, { queued: true, offline: true });
}

function tempId(prefix) {
  return 'TMP-' + prefix + '-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
}

function upsertAbsensiLocal(payload) {
  const uid = String(payload.uid || '').toUpperCase();
  const tanggal = payload.tanggal;
  const proyekId = String(payload.proyekId || '').toUpperCase();
  if (!findKaryawan(uid)) throw validasiOfflineError('Karyawan tidak ditemukan.');
  if (!findProyek(proyekId)) throw validasiOfflineError('Proyek tidak ditemukan.');
  if (!tanggal) throw validasiOfflineError('Tanggal wajib diisi.');
  if (!['Hadir', 'Izin', 'Sakit', 'Alpha'].includes(payload.status)) {
    throw validasiOfflineError('Status absensi tidak valid.');
  }

  let row = absensiList().find((r) => r.uid === uid && r.tanggal === tanggal && r.proyekId === proyekId);
  if (!row) {
    row = {
      id: tempId('ABS'),
      uid,
      tanggal,
      proyekId,
      jamMasuk: '',
      jamPulang: '',
      status: 'Hadir',
      jamLembur: 0,
      keterangan: '',
      hariKredit: 0
    };
    snapshot.absensi.push(row);
  }
  row.jamMasuk = payload.jamMasuk || '';
  row.jamPulang = payload.jamPulang || '';
  row.status = payload.status;
  row.jamLembur = Number(payload.jamLembur) || 0;
  row.keterangan = payload.keterangan || '';
  row.hariKredit = hariKredit(row);

  return {
    row: {
      ...row,
      nama: namaKaryawan(uid)
    }
  };
}

function applyLocalWrite(action, payload) {
  if (!snapshot) {
    const err = new Error('Data offline belum tersedia. Sambungkan internet lalu tekan Sinkron sekali.');
    err.code = 'OFFLINE';
    throw err;
  }

  switch (action) {
    case 'absensi.upsert':
      return upsertAbsensiLocal(payload);

    case 'absensi.bulk': {
      const rows = payload.rows || [];
      if (!rows.length) throw validasiOfflineError('Tidak ada baris yang dipilih.');
      let tersimpan = 0;
      rows.forEach((item) => {
        upsertAbsensiLocal({ ...item, tanggal: payload.tanggal, proyekId: payload.proyekId });
        tersimpan++;
      });
      return {
        tanggal: payload.tanggal,
        proyekId: payload.proyekId,
        tersimpan,
        dilewati: 0,
        errors: []
      };
    }

    case 'absensi.potonganSet': {
      const uid = String(payload.uid || '').toUpperCase();
      const k = findKaryawan(uid);
      if (!k) throw validasiOfflineError('Karyawan tidak ditemukan.');
      const dari = payload.dari;
      const sampai = payload.sampai;
      if (!dari || !sampai) throw validasiOfflineError('Periode potongan wajib diisi.');
      if (dari > sampai) throw validasiOfflineError('Tanggal awal harus sebelum tanggal akhir.');
      if (daysBetween(dari, sampai) > 62) throw validasiOfflineError('Periode potongan maksimal 62 hari.');
      const jumlah = Math.round(Number(payload.jumlah));
      if (!Number.isFinite(jumlah) || jumlah < 0 || jumlah > 1000000000) {
        throw validasiOfflineError('Jumlah potongan tidak valid.');
      }
      const keterangan = String(payload.keterangan || '').trim();
      if (!Array.isArray(snapshot.potongan)) snapshot.potongan = [];
      let pot = snapshot.potongan.find((p) => p.uid === uid && p.dari === dari && p.sampai === sampai);
      const now = todayKey();
      if (pot) {
        pot.jumlah = jumlah;
        pot.keterangan = keterangan;
        pot.diperbaruiPada = now;
      } else {
        pot = {
          id: tempId('POT'), uid, dari, sampai, jumlah, keterangan, diperbaruiPada: now
        };
        snapshot.potongan.push(pot);
      }
      return {
        potongan: { ...pot, nama: k.nama },
        saldoBon: localSaldoBonKaryawan(uid).saldo
      };
    }

    case 'absensi.potonganReset': {
      const uid = String(payload.uid || '').toUpperCase();
      if (!findKaryawan(uid)) throw validasiOfflineError('Karyawan tidak ditemukan.');
      const dari = payload.dari;
      const sampai = payload.sampai;
      snapshot.potongan = (snapshot.potongan || []).filter(
        (p) => !(p.uid === uid && p.dari === dari && p.sampai === sampai)
      );
      return {
        reset: true, uid, dari, sampai,
        saldoBon: localSaldoBonKaryawan(uid).saldo
      };
    }

    case 'bon.create': {
      const uid = String(payload.uid || '').toUpperCase();
      if (!findKaryawan(uid)) throw validasiOfflineError('Karyawan tidak ditemukan.');
      const jenis = payload.jenis;
      if (!['Bon', 'Pelunasan', 'Pembatalan'].includes(jenis)) {
        throw validasiOfflineError('Jenis transaksi tidak valid.');
      }
      let jumlah = Number(payload.jumlah) || 0;
      let keterangan = String(payload.keterangan || '').trim();
      if (!keterangan) throw validasiOfflineError('Keterangan wajib diisi.');
      if (jenis === 'Pembatalan' && payload.refId) {
        const target = bonList().find((b) => b.id === payload.refId);
        if (!target) throw validasiOfflineError('Bon yang akan dibatalkan tidak ditemukan.');
        jumlah = Math.round(Number(target.jumlah) || 0);
        keterangan = `[Batal ${payload.refId}] ${keterangan}`;
      } else if (!(jumlah >= 1)) {
        throw validasiOfflineError('Jumlah minimal Rp 1.');
      }

      const bon = {
        id: tempId('BON'),
        uid,
        tanggal: payload.tanggal || todayKey(),
        jumlah,
        keterangan,
        jenis,
        dibuatPada: todayKey()
      };
      snapshot.bon.push(bon);
      return {
        bon: { ...bon, nama: namaKaryawan(uid) },
        saldo: localSaldoBonKaryawan(uid)
      };
    }

    case 'gantungan.create': {
      const uid = String(payload.uid || '').toUpperCase();
      const k = findKaryawan(uid);
      if (!k) throw validasiOfflineError('Karyawan tidak ditemukan.');
      const jenis = payload.jenis;
      if (!['Gantungan', 'Pelepasan'].includes(jenis)) {
        throw validasiOfflineError('Jenis transaksi tidak valid.');
      }
      const jumlahHari = Number(payload.jumlahHari) || 0;
      if (!(jumlahHari >= 0.5 && jumlahHari <= 100)) {
        throw validasiOfflineError('Jumlah hari harus antara 0,5 dan 100.');
      }
      const keterangan = String(payload.keterangan || '').trim();
      if (!keterangan) throw validasiOfflineError('Keterangan wajib diisi.');

      let nominal = 0;
      let upahHarian = 0;
      if (jenis === 'Gantungan') {
        upahHarian = Number(k.upahHarian) || 0;
        if (upahHarian <= 0) throw validasiOfflineError('Upah harian karyawan belum diisi.');
        nominal = Math.round(jumlahHari * upahHarian);
      } else {
        const saldo = localSaldoGantunganKaryawan(uid);
        if (jumlahHari > saldo.saldoHari) {
          throw validasiOfflineError(`Jumlah hari yang dilepas melebihi saldo gantungan (${saldo.saldoHari} hari).`);
        }
        const hasil = localHitungRilis(uid, jumlahHari);
        if (!hasil) throw validasiOfflineError('Saldo gantungan tidak mencukupi.');
        nominal = hasil.nominal;
        upahHarian = hasil.upahEfektif;
      }

      const gantungan = {
        id: tempId('GNT'),
        uid,
        tanggal: payload.tanggal || todayKey(),
        jenis,
        jumlahHari,
        upahHarian,
        nominal,
        keterangan,
        dibuatPada: todayKey()
      };
      snapshot.gantungan.push(gantungan);
      return {
        gantungan: { ...gantungan, nama: k.nama },
        saldo: localSaldoGantunganKaryawan(uid)
      };
    }

    case 'karyawan.update': {
      const uid = String(payload.uid || '').toUpperCase();
      const k = findKaryawan(uid);
      if (!k) throw validasiOfflineError('Karyawan tidak ditemukan.');
      if (!String(payload.nama || '').trim()) throw validasiOfflineError('Nama wajib diisi.');
      k.nama = String(payload.nama).trim();
      k.upahHarian = Number(payload.upahHarian) || 0;
      k.alamat = payload.alamat || '';
      k.nik = payload.nik || '';
      k.noHp = payload.noHp || '';
      return { karyawan: { ...k } };
    }

    case 'karyawan.setStatus': {
      const uid = String(payload.uid || '').toUpperCase();
      const k = findKaryawan(uid);
      if (!k) throw validasiOfflineError('Karyawan tidak ditemukan.');
      k.status = payload.status;
      return { uid, status: payload.status };
    }

    case 'proyek.update': {
      const p = findProyek(String(payload.idProyek || '').toUpperCase());
      if (!p) throw validasiOfflineError('Proyek tidak ditemukan.');
      p.nama = String(payload.nama || '').trim();
      p.lokasi = payload.lokasi || '';
      p.pelaksana = payload.pelaksana || p.pelaksana;
      return { ...p };
    }

    case 'proyek.setStatus': {
      const p = findProyek(String(payload.idProyek || '').toUpperCase());
      if (!p) throw validasiOfflineError('Proyek tidak ditemukan.');
      p.status = payload.status;
      return { idProyek: p.idProyek, status: p.status };
    }

    default: {
      const err = new Error('Aksi ini belum didukung saat offline.');
      err.code = 'OFFLINE';
      throw err;
    }
  }
}
