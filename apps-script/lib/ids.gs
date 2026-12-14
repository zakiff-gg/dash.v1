/**
 * ids.gs — pembangkit ID berurutan berdasarkan isi kolom A sheet.
 * Harus dipanggil di dalam withLock_().
 */

function nextSequence_(sheetName, prefix, digits) {
  var sh = sheet_(sheetName);
  var lastRow = sh.getLastRow();
  var max = 0;
  var re = new RegExp('^' + prefix + '-(\\d+)$');
  if (lastRow > 1) {
    var values = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < values.length; i++) {
      var m = re.exec(trim_(values[i][0]));
      if (m) {
        var n = parseInt(m[1], 10);
        if (n > max) max = n;
      }
    }
  }
  return {
    id: prefix + '-' + pad_(max + 1, digits),
    nextNumber: max + 1,
    prefix: prefix,
    digits: digits
  };
}

function formatSequence_(prefix, number, digits) {
  return prefix + '-' + pad_(number, digits);
}

function generateUid_() {
  return nextSequence_(SHEET_NAMES_.KARYAWAN, 'SSP', 4).id;
}

function generateProyekId_() {
  return nextSequence_(SHEET_NAMES_.PROYEK, 'PRJ', 4).id;
}

function generateAbsensiId_() {
  return nextSequence_(SHEET_NAMES_.ABSENSI, 'ABS', 5).id;
}

function generateBonId_() {
  return nextSequence_(SHEET_NAMES_.BON, 'BON', 5).id;
}

function generateGantunganId_() {
  return nextSequence_(SHEET_NAMES_.GANTUNGAN, 'GNT', 4).id;
}
