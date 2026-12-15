/**
 * config.gs — konfigurasi terpusat.
 *
 * JANGAN mengisi password/token di file ini dan jangan commit nilainya.
 * Nilai produksi dibaca dari Script Properties (Project Settings > Script Properties):
 *   SPREADSHEET_ID       (wajib) ID spreadsheet database
 *   DRIVE_ROOT_FOLDER_ID (wajib) ID folder Drive root dokumen karyawan
 *   LEMBUR_RATE          (opsional) tarif lembur Rp/jam. Kosong = upah harian / 10
 *   APP_VERSION          (opsional) default "1.0"
 *   ADMIN_USERNAME       (saat setup) default "admin"
 *   ADMIN_PASSWORD       (saat setup) password admin awal, hapus setelah setup
 */

var CONFIG = {
  // Biarkan kosong. Isi lewat Script Properties agar tidak ikut ter-commit.
  SPREADSHEET_ID: '',
  DRIVE_ROOT_FOLDER_ID: '',

  APP_VERSION: '1.0',
  SESSION_TTL_SECONDS: 8 * 60 * 60,   // 8 jam
  HASH_ITERATIONS: 1000,
  CACHE_TTL_SECONDS: 300,             // 5 menit
  MAX_UPLOAD_BYTES: 5 * 1024 * 1024,  // 5 MB
  ALLOWED_UPLOAD_MIME: ['image/jpeg', 'image/png', 'application/pdf'],
  LEMBUR_DIVISOR: 10,                 // tarif default = upah harian / 10
  MAX_LEMBUR_JAM: 12,
  MAX_LOGIN_ATTEMPTS: 10,
  LOGIN_WINDOW_SECONDS: 900
};

/**
 * Pelaksana proyek. Keduanya berada di bawah satu manajemen (SSP).
 * Dipakai untuk memisahkan proyek yang dikerjakan PT Sirla Sirli Puteri
 * dan proyek yang dikerjakan Mandor Khayat.
 */
var PELAKSANA_LIST_ = ['PT Sirla Sirli Puteri', 'Mandor Khayat'];
var PELAKSANA_DEFAULT_ = 'PT Sirla Sirli Puteri';

var SHEET_NAMES_ = {
  KARYAWAN: 'Karyawan',
  PROYEK: 'Proyek',
  ABSENSI: 'Absensi',
  GANTUNGAN: 'Gantungan',
  BON: 'Bon',
  POTONGAN: 'Potongan',
  USERS: 'Users'
};

var HEADERS_ = {
  Karyawan: ['UID', 'Nama', 'Upah Harian', 'Alamat', 'NIK', 'No HP', 'Status', 'ID Folder Drive', 'Dibuat Pada'],
  Proyek: ['ID Proyek', 'Nama Proyek', 'Lokasi', 'Pelaksana', 'Status', 'Dibuat Pada'],
  Absensi: ['ID', 'UID', 'Tanggal', 'ID Proyek', 'Jam Masuk', 'Jam Pulang', 'Status', 'Jam Lembur', 'Keterangan'],
  Gantungan: ['ID', 'UID', 'Tanggal', 'Jenis', 'Jumlah Hari', 'Upah Harian', 'Nominal', 'Keterangan', 'Dibuat Pada'],
  Bon: ['ID', 'UID', 'Tanggal', 'Jumlah', 'Keterangan', 'Jenis', 'Dibuat Pada'],
  Potongan: ['ID', 'UID', 'Dari', 'Sampai', 'Jumlah', 'Keterangan', 'Diperbarui Pada'],
  Users: ['username', 'password hash', 'role']
};

// Subfolder dokumen di dalam folder karyawan.
var DOC_FOLDERS_ = {
  foto: 'Pas Foto',
  ktp: 'KTP',
  mcu: 'MCU'
};

function prop_(key, fallback) {
  var value = PropertiesService.getScriptProperties().getProperty(key);
  return (value === null || value === '') ? fallback : value;
}

function getSpreadsheetId_() {
  var id = trim_(prop_('SPREADSHEET_ID', CONFIG.SPREADSHEET_ID));
  if (!id) {
    throw appError_('SERVER', 'SPREADSHEET_ID belum diatur di Script Properties. Jalankan panduan setup terlebih dahulu.');
  }
  return id;
}

function getDriveRootId_() {
  var id = trim_(prop_('DRIVE_ROOT_FOLDER_ID', CONFIG.DRIVE_ROOT_FOLDER_ID));
  if (!id) {
    throw appError_('SERVER', 'DRIVE_ROOT_FOLDER_ID belum diatur di Script Properties.');
  }
  return id;
}

function getAppVersion_() {
  return trim_(prop_('APP_VERSION', CONFIG.APP_VERSION)) || CONFIG.APP_VERSION;
}

/**
 * Tarif lembur global (Rp/jam). null artinya pakai upah harian / LEMBUR_DIVISOR.
 */
function getLemburRate_() {
  var raw = prop_('LEMBUR_RATE', '');
  if (raw === '') return null;
  var n = num_(raw, null);
  return (n !== null && n >= 0) ? n : null;
}

function isConfigured_() {
  return !!trim_(prop_('SPREADSHEET_ID', CONFIG.SPREADSHEET_ID)) &&
         !!trim_(prop_('DRIVE_ROOT_FOLDER_ID', CONFIG.DRIVE_ROOT_FOLDER_ID));
}
