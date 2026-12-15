/**
 * setup.gs — setup awal & pemeriksaan konfigurasi.
 *
 * Cara pakai (Apps Script editor):
 *   1. Isi Script Properties: SPREADSHEET_ID, DRIVE_ROOT_FOLDER_ID,
 *      ADMIN_USERNAME, ADMIN_PASSWORD.
 *   2. Jalankan setupSpreadsheet().
 *   3. Hapus Script Property ADMIN_PASSWORD setelah berhasil login.
 */

var TEXT_COLUMNS_ = {
  Karyawan: ['A', 'D', 'E', 'F', 'I'],
  Proyek: ['A', 'D', 'F'],
  Absensi: ['A', 'B', 'C', 'D', 'E', 'F', 'I'],
  Gantungan: ['A', 'B', 'C', 'I'],
  Bon: ['A', 'B', 'C', 'G'],
  Potongan: ['A', 'B', 'C', 'D'],
  Users: ['A', 'B', 'C']
};

var PROYEK_HEADERS_LAMA_ = ['ID Proyek', 'Nama Proyek', 'Lokasi', 'Status', 'Dibuat Pada'];

/**
 * Migrasi sheet Proyek versi lama (5 kolom, tanpa Pelaksana) ke skema baru.
 * Menyisipkan kolom Pelaksana di posisi D dan mengisi proyek lama dengan
 * pelaksana default PT Sirla Sirli Puteri. Aman dijalankan berulang.
 */
function migrateProyekPelaksana_(ss) {
  var sh = ss.getSheetByName(SHEET_NAMES_.PROYEK);
  if (!sh || sh.getLastRow() === 0) return false;
  var width = Math.max(sh.getLastColumn(), 5);
  var current = sh.getRange(1, 1, 1, width).getValues()[0].map(trim_);
  var target = HEADERS_.Proyek;

  var already = true;
  for (var i = 0; i < target.length; i++) {
    if (current[i] !== target[i]) { already = false; break; }
  }
  if (already) return false;

  if (current.slice(0, 5).join('|') !== PROYEK_HEADERS_LAMA_.join('|')) {
    Logger.log('Migrasi Proyek dilewati: header tidak dikenali (' + current.join(', ') + '). Periksa manual.');
    return false;
  }

  sh.insertColumnBefore(4);
  sh.getRange(1, 4).setValue('Pelaksana');
  var lastRow = sh.getLastRow();
  if (lastRow > 1) {
    sh.getRange(2, 4, lastRow - 1, 1).setValue(PELAKSANA_DEFAULT_);
  }
  sh.getRange('D:D').setNumberFormat('@');
  sh.getRange('F:F').setNumberFormat('@');
  sh.getRange(1, 1, 1, target.length)
    .setFontWeight('bold')
    .setBackground('#eef2f7')
    .setVerticalAlignment('middle');
  Logger.log('Migrasi Proyek: kolom Pelaksana ditambahkan. Proyek lama diisi "' + PELAKSANA_DEFAULT_ + '". Silakan ubah lewat menu Master Proyek bila perlu.');
  return true;
}

function setupSheet_(ss, name) {
  var headers = HEADERS_[name];
  var sh = ss.getSheetByName(name);
  var created = false;

  if (!sh) {
    sh = ss.insertSheet(name);
    created = true;
  }

  var lastRow = sh.getLastRow();
  if (lastRow === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    var current = sh.getRange(1, 1, 1, headers.length).getValues()[0];
    var mismatch = [];
    for (var i = 0; i < headers.length; i++) {
      if (trim_(current[i]) !== headers[i]) mismatch.push(headers[i]);
    }
    if (mismatch.length) {
      Logger.log('PERINGATAN sheet ' + name + ': header tidak sesuai (' + mismatch.join(', ') + '). Tidak ditimpa otomatis; periksa manual.');
    }
  }

  sh.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold')
    .setBackground('#eef2f7')
    .setVerticalAlignment('middle');
  sh.setFrozenRows(1);

  TEXT_COLUMNS_[name].forEach(function (col) {
    sh.getRange(col + ':' + col).setNumberFormat('@');
  });

  return { sheet: sh, created: created };
}

function applyValidation_(sh, columnLetter, values) {
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(values, true)
    .setAllowInvalid(false)
    .build();
  sh.getRange(columnLetter + '2:' + columnLetter + '5000').setDataValidation(rule);
}

function setupSpreadsheet() {
  var ss = SpreadsheetApp.openById(getSpreadsheetId_());
  var created = [];

  migrateProyekPelaksana_(ss);

  Object.keys(HEADERS_).forEach(function (name) {
    var result = setupSheet_(ss, name);
    if (result.created) created.push(name);
    if (name === 'Karyawan') applyValidation_(result.sheet, 'G', ['Aktif', 'Nonaktif']);
    if (name === 'Proyek') {
      applyValidation_(result.sheet, 'D', PELAKSANA_LIST_);
      applyValidation_(result.sheet, 'E', ['Aktif', 'Selesai']);
    }
    if (name === 'Absensi') applyValidation_(result.sheet, 'G', ['Hadir', 'Izin', 'Sakit', 'Alpha']);
    if (name === 'Gantungan') applyValidation_(result.sheet, 'D', ['Gantungan', 'Pelepasan']);
    if (name === 'Bon') applyValidation_(result.sheet, 'F', ['Bon', 'Pelunasan', 'Pembatalan']);
  });

  // Hapus sheet default kosong "Sheet1" bila ada.
  var sheet1 = ss.getSheetByName('Sheet1');
  if (sheet1 && ss.getSheets().length > 1 && sheet1.getLastRow() === 0) {
    ss.deleteSheet(sheet1);
  }

  // Pastikan folder Drive root dapat diakses.
  driveRoot_();

  var adminResult = setupAdmin_();
  invalidateCache_('karyawan_list');
  invalidateCache_('proyek_list');

  Logger.log(
    'Setup selesai.\n' +
    '- Sheet dibuat: ' + (created.length ? created.join(', ') : '(tidak ada, sudah lengkap)') + '\n' +
    '- Admin: ' + (adminResult.created ? 'dibuat' : 'diperbarui / sudah ada') + '\n' +
    '- Versi aplikasi: ' + getAppVersion_() + '\n' +
    'Jangan lupa hapus Script Property ADMIN_PASSWORD setelah login berhasil.'
  );
  return { createdSheets: created, admin: adminResult };
}

function setupAdmin_() {
  var username = trim_(prop_('ADMIN_USERNAME', 'admin')).toLowerCase();
  var password = str_(prop_('ADMIN_PASSWORD', ''));
  if (!username) username = 'admin';
  if (!password) {
    Logger.log('ADMIN_PASSWORD belum diisi. Admin tidak dibuat/diubah.');
    return { created: false, updated: false, reason: 'ADMIN_PASSWORD kosong' };
  }
  if (password.length < 8) {
    throw appError_('VALIDASI', 'ADMIN_PASSWORD minimal 8 karakter.');
  }

  var table = readTable_(SHEET_NAMES_.USERS);
  var existing = findRowBy_(table.rows, function (r) {
    return trim_(r.username).toLowerCase() === username;
  });
  var hashed = hashPassword_(password);
  var value = hashed.salt + '$' + hashed.hash;

  if (existing) {
    writeRow_(SHEET_NAMES_.USERS, existing.__row, { 'password hash': value, 'role': 'admin' });
    return { created: false, updated: true, username: username };
  }
  appendRows_(SHEET_NAMES_.USERS, [{ username: username, 'password hash': value, role: 'admin' }]);
  return { created: true, updated: false, username: username };
}

/** Jalankan manual untuk membuat/mengganti password admin dari Script Properties. */
function setupAdmin() {
  var result = setupAdmin_();
  Logger.log('setupAdmin selesai: ' + JSON.stringify(result));
  Logger.log('Hapus Script Property ADMIN_PASSWORD setelah selesai.');
  return result;
}

function resetAdminPassword() {
  return setupAdmin();
}

function selfTest() {
  var lines = [];
  function add(ok, label, detail) {
    lines.push((ok ? '[OK]    ' : '[GAGAL] ') + label + (detail ? ' — ' + detail : ''));
  }

  try {
    var ss = SpreadsheetApp.openById(getSpreadsheetId_());
    add(true, 'Spreadsheet', ss.getName());
    Object.keys(HEADERS_).forEach(function (name) {
      var sh = ss.getSheetByName(name);
      if (!sh) { add(false, 'Sheet ' + name, 'belum ada'); return; }
      var headerOk = true;
      if (sh.getLastRow() > 0) {
        var row = sh.getRange(1, 1, 1, HEADERS_[name].length).getValues()[0];
        for (var i = 0; i < HEADERS_[name].length; i++) {
          if (trim_(row[i]) !== HEADERS_[name][i]) { headerOk = false; break; }
        }
      }
      add(headerOk, 'Sheet ' + name, headerOk ? 'header sesuai' : 'header tidak sesuai');
    });
  } catch (e) {
    add(false, 'Spreadsheet', e.message);
  }

  try {
    var root = DriveApp.getFolderById(getDriveRootId_());
    add(true, 'Folder Drive root', root.getName());
  } catch (e) {
    add(false, 'Folder Drive root', e.message);
  }

  try {
    var users = readUsers_();
    add(users.length > 0, 'Akun admin', users.length + ' user terdaftar');
  } catch (e) {
    add(false, 'Akun admin', e.message);
  }

  add(true, 'Versi aplikasi', getAppVersion_());
  add(true, 'Tarif lembur', getLemburRate_() === null ? 'upah harian / ' + CONFIG.LEMBUR_DIVISOR : 'Rp ' + getLemburRate_() + ' / jam');

  var report = lines.join('\n');
  Logger.log(report);
  return report;
}
