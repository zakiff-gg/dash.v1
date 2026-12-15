/**
 * util.gs — helper umum: string, angka, tanggal, koleksi.
 */

function str_(v) {
  return (v === null || v === undefined) ? '' : String(v);
}

function trim_(v) {
  return str_(v).replace(/\s+/g, ' ').trim();
}

function num_(v, fallback) {
  if (v === null || v === undefined || v === '') {
    return (fallback === undefined) ? 0 : fallback;
  }
  var n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return isFinite(n) ? n : ((fallback === undefined) ? 0 : fallback);
}

function round2_(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function pad_(n, len) {
  var s = String(n);
  while (s.length < len) s = '0' + s;
  return s;
}

function pad2_(n) {
  return pad_(n, 2);
}

function nowIso_() {
  return new Date().toISOString();
}

function tz_() {
  return Session.getScriptTimeZone() || 'Asia/Jakarta';
}

/** Tanggal hari ini (zona waktu script), format yyyy-MM-dd. */
function todayKey_() {
  return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
}

/** Normalisasi nilai sel menjadi yyyy-MM-dd. */
function toDateKey_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  var s = trim_(v);
  if (!s) return '';
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return m[3] + '-' + pad2_(m[2]) + '-' + pad2_(m[1]);
  return s;
}

/** Normalisasi nilai sel jam menjadi HH:mm. */
function toTimeKey_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'HH:mm');
  var s = str_(v).trim();
  if (!s) return '';
  var m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return pad2_(m[1]) + ':' + m[2];
  return s;
}

function monthRange_(bulan, tahun) {
  var last = new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
  return {
    dari: tahun + '-' + pad2_(bulan) + '-01',
    sampai: tahun + '-' + pad2_(bulan) + '-' + pad2_(last)
  };
}

/** Tambah/kurangi hari dari string yyyy-MM-dd (zona UTC agar stabil). */
function tambahHari_(dateKey, delta) {
  var d = new Date(dateKey + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(delta || 0));
  return d.toISOString().slice(0, 10);
}

function indexBy_(list, key) {
  var out = {};
  for (var i = 0; i < list.length; i++) out[list[i][key]] = list[i];
  return out;
}

function todayParts_() {
  var today = todayKey_();
  return { tahun: Number(today.slice(0, 4)), bulan: Number(today.slice(5, 7)) };
}

function setAdd_(set, value) {
  set[value] = true;
}

function setSize_(set) {
  return Object.keys(set).length;
}
