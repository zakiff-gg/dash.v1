/**
 * sheets.gs — akses spreadsheet secara batch.
 * Semua tulis-menulis WAJIB dibungkus withLock_ agar tidak bentrok.
 */

var __SS_CACHE = null;

function ss_() {
  if (!__SS_CACHE) __SS_CACHE = SpreadsheetApp.openById(getSpreadsheetId_());
  return __SS_CACHE;
}

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) {
    throw appError_('SERVER', 'Sheet "' + name + '" belum ada. Jalankan fungsi setupSpreadsheet() di Apps Script.');
  }
  return sh;
}

function headersFor_(name) {
  return HEADERS_[name] || [];
}

/**
 * Baca seluruh tabel dalam satu kali getValues().
 * return { headers, values, rows } — rows berisi object + properti __row (nomor baris sheet).
 */
function readTable_(name) {
  var sh = sheet_(name);
  var headers = headersFor_(name);
  var lastRow = sh.getLastRow();
  var lastCol = Math.max(sh.getLastColumn(), headers.length, 1);
  if (lastRow < 1) return { headers: headers, values: [], rows: [] };

  var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var head = headers.length
    ? headers
    : values[0].map(function (h) { return trim_(h); });

  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var obj = {};
    var isEmpty = true;
    for (var c = 0; c < head.length; c++) {
      var key = head[c];
      if (!key) continue;
      var val = values[r][c];
      obj[key] = val;
      if (val !== '' && val !== null && val !== undefined) isEmpty = false;
    }
    if (isEmpty) continue;
    obj.__row = r + 1;
    rows.push(obj);
  }
  return { headers: head, values: values, rows: rows };
}

/** Tambah beberapa baris sekaligus (satu setValues). */
function appendRows_(name, objects) {
  if (!objects || !objects.length) return;
  var sh = sheet_(name);
  var headers = headersFor_(name);
  var startRow = Math.max(sh.getLastRow(), 1) + 1;
  var matrix = objects.map(function (obj) {
    return headers.map(function (h) {
      var v = obj[h];
      return (v === undefined || v === null) ? '' : v;
    });
  });
  sh.getRange(startRow, 1, matrix.length, headers.length).setValues(matrix);
}

/** Update satu baris berdasarkan nomor baris (1-based). */
function writeRow_(name, rowNumber, patch) {
  var sh = sheet_(name);
  var headers = headersFor_(name);
  var current = sh.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    if (Object.prototype.hasOwnProperty.call(patch, headers[i])) {
      current[i] = patch[headers[i]];
    }
  }
  sh.getRange(rowNumber, 1, 1, headers.length).setValues([current]);
}

/** Tulis ulang blok data (tanpa header). Dipakai untuk operasi massal. */
function writeTableBody_(name, bodyMatrix) {
  var sh = sheet_(name);
  var headers = headersFor_(name);
  var lastRow = sh.getLastRow();
  if (lastRow > 1) {
    sh.getRange(2, 1, lastRow - 1, headers.length).clearContent();
  }
  if (!bodyMatrix || !bodyMatrix.length) return;
  sh.getRange(2, 1, bodyMatrix.length, headers.length).setValues(bodyMatrix);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    throw appError_('LIMIT', 'Server sedang memproses data lain. Coba lagi beberapa detik lagi.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function findRowBy_(rows, predicate) {
  for (var i = 0; i < rows.length; i++) {
    if (predicate(rows[i])) return rows[i];
  }
  return null;
}

function lastNonEmptyRow_(name) {
  return sheet_(name).getLastRow();
}

function truncateSheetIfNeeded_(name) {
  // Tidak dipakai untuk hapus data. Placeholder agar modul tidak salah pakai clear().
  return name;
}
