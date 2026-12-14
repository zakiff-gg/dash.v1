/**
 * validate.gs — sanitasi & validasi input sisi server.
 * Jangan pernah percaya validasi frontend: semua payload wajib lewat sini.
 */

function sanitizeText_(value, maxLen) {
  var s = str_(value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (maxLen && s.length > maxLen) s = s.slice(0, maxLen);
  return s;
}

function requireText_(value, label, maxLen) {
  var s = sanitizeText_(value, maxLen);
  if (!s) {
    var fields = {};
    fields[label.toLowerCase()] = label + ' wajib diisi.';
    throw appError_('VALIDASI', label + ' wajib diisi.', fields);
  }
  return s;
}

function requireNumber_(value, label, min, max, allowDecimal, maxDecimals) {
  if (value === null || value === undefined || trim_(value) === '') {
    throw appError_('VALIDASI', label + ' wajib diisi.');
  }
  var n = num_(value, NaN);
  if (!isFinite(n)) throw appError_('VALIDASI', label + ' harus berupa angka.');
  if (n < min) throw appError_('VALIDASI', label + ' minimal ' + min + '.');
  if (max !== null && max !== undefined && n > max) {
    throw appError_('VALIDASI', label + ' maksimal ' + max + '.');
  }
  if (!allowDecimal) n = Math.round(n);
  if (allowDecimal && maxDecimals !== undefined) {
    var factor = Math.pow(10, maxDecimals);
    n = Math.round(n * factor) / factor;
  }
  return n;
}

function normalizeDigits_(value) {
  return str_(value).replace(/\D/g, '');
}

function validNik_(nik) {
  return /^\d{16}$/.test(nik);
}

function normalizePhone_(value) {
  var s = str_(value).replace(/[^\d+]/g, '');
  if (!s) return '';
  if (s.indexOf('+62') === 0) s = '0' + s.slice(3);
  else if (s.indexOf('62') === 0) s = '0' + s.slice(2);
  else if (s.indexOf('0') !== 0) s = '0' + s;
  return s;
}

function validPhone_(noHp) {
  return /^08[1-9][0-9]{7,10}$/.test(noHp);
}

function requireDateKey_(value, label) {
  var d = toDateKey_(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    throw appError_('VALIDASI', label + ' harus berformat yyyy-MM-dd.');
  }
  var y = Number(d.slice(0, 4));
  var m = Number(d.slice(5, 7));
  var day = Number(d.slice(8, 10));
  var probe = new Date(Date.UTC(y, m - 1, day));
  var valid = probe.getUTCFullYear() === y &&
              probe.getUTCMonth() === (m - 1) &&
              probe.getUTCDate() === day &&
              y >= 2000 && y <= 2100;
  if (!valid) throw appError_('VALIDASI', label + ' tidak valid.');
  return d;
}

function requireTime_(value, label) {
  var s = trim_(value);
  if (!s) return '';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) {
    throw appError_('VALIDASI', label + ' harus berformat HH:mm (contoh 08:30).');
  }
  return s;
}

function requireEnum_(value, allowed, label) {
  var s = trim_(value);
  if (allowed.indexOf(s) === -1) {
    throw appError_('VALIDASI', label + ' harus salah satu dari: ' + allowed.join(', ') + '.');
  }
  return s;
}

function requireUid_(value) {
  var s = trim_(value).toUpperCase();
  if (!/^SSP-\d{4,}$/.test(s)) throw appError_('VALIDASI', 'UID karyawan tidak valid.');
  return s;
}

function requireProyekId_(value) {
  var s = trim_(value).toUpperCase();
  if (!/^PRJ-\d{4,}$/.test(s)) throw appError_('VALIDASI', 'ID proyek tidak valid.');
  return s;
}

function requireBonId_(value) {
  var s = trim_(value).toUpperCase();
  if (!/^BON-\d{4,}$/.test(s)) throw appError_('VALIDASI', 'ID bon tidak valid.');
  return s;
}

function requireBoolean_(value) {
  return value === true || value === 'true' || value === 1 || value === '1';
}
