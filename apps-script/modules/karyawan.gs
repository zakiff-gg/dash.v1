/**
 * karyawan.gs — data karyawan, dokumen Drive, detail.
 * Tidak ada hapus permanen: nonaktifkan lewat Status = Nonaktif.
 */

function mapKaryawan_(row) {
  return {
    uid: trim_(row['UID']),
    nama: trim_(row['Nama']),
    upahHarian: num_(row['Upah Harian'], 0),
    alamat: sanitizeText_(row['Alamat'], 300),
    nik: normalizeDigits_(row['NIK']),
    noHp: trim_(row['No HP']),
    status: trim_(row['Status']) || 'Aktif',
    folderId: trim_(row['ID Folder Drive']),
    dibuatPada: toDateKey_(row['Dibuat Pada'])
  };
}

function readKaryawanRows_() {
  var table = readTable_(SHEET_NAMES_.KARYAWAN);
  var list = table.rows.map(mapKaryawan_).filter(function (k) { return !!k.uid; });
  list.sort(function (a, b) {
    var an = a.nama.toLowerCase();
    var bn = b.nama.toLowerCase();
    if (an !== bn) return an < bn ? -1 : 1;
    return a.uid < b.uid ? -1 : (a.uid > b.uid ? 1 : 0);
  });
  return list;
}

function cachedKaryawanList_() {
  return cachedJson_('karyawan_list', readKaryawanRows_);
}

function karyawanList_(payload) {
  var q = trim_(payload && payload.q).toLowerCase();
  var status = trim_(payload && payload.status);
  var list = cachedKaryawanList_();

  if (status) {
    list = list.filter(function (k) { return k.status === status; });
  }
  if (q) {
    list = list.filter(function (k) {
      return (k.nama + ' ' + k.uid + ' ' + k.noHp + ' ' + k.alamat).toLowerCase().indexOf(q) !== -1;
    });
  }
  return { items: list, total: list.length };
}

function findKaryawanRow_(uid) {
  var table = readTable_(SHEET_NAMES_.KARYAWAN);
  return findRowBy_(table.rows, function (r) { return trim_(r['UID']).toUpperCase() === uid; });
}

function findKaryawan_(uid) {
  var row = findKaryawanRow_(uid);
  return row ? mapKaryawan_(row) : null;
}

function karyawanGet_(payload) {
  var uid = requireUid_(payload.uid);
  var k = findKaryawan_(uid);
  if (!k) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');
  return { karyawan: k };
}

/** Upah harian opsional: kosong = 0 (bisa diisi belakangan). */
function parseUpahOpsional_(value) {
  if (value === null || value === undefined || trim_(value) === '') return 0;
  return requireNumber_(value, 'Upah harian', 0, 100000000, false);
}

/** NIK opsional; bila diisi wajib 16 digit. */
function parseNikOpsional_(value) {
  var nik = normalizeDigits_(value);
  if (nik && !validNik_(nik)) {
    throw appError_('VALIDASI', 'NIK harus 16 digit angka.', { nik: 'NIK harus 16 digit angka.' });
  }
  return nik;
}

/** No HP opsional; bila diisi wajib format Indonesia. */
function parsePhoneOpsional_(value) {
  var noHp = normalizePhone_(value);
  if (noHp && !validPhone_(noHp)) {
    throw appError_('VALIDASI', 'No HP harus format Indonesia, contoh 081234567890.', {
      noHp: 'No HP harus format Indonesia, contoh 081234567890.'
    });
  }
  return noHp;
}

function karyawanCreate_(payload) {
  var nama = requireText_(payload.nama, 'Nama', 100);
  var upah = parseUpahOpsional_(payload.upahHarian);
  var alamat = sanitizeText_(payload.alamat, 300);
  var nik = parseNikOpsional_(payload.nik);
  var noHp = parsePhoneOpsional_(payload.noHp);

  return withLock_(function () {
    var rows = readKaryawanRows_();
    if (nik) {
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].nik === nik) {
          throw appError_('KONFLIK', 'NIK sudah terdaftar untuk karyawan ' + rows[i].nama + '.', { nik: 'NIK sudah terdaftar.' });
        }
      }
    }
    var uid = generateUid_();
    var folderId = createKaryawanFolder_(uid, nama);
    var now = todayKey_();
    appendRows_(SHEET_NAMES_.KARYAWAN, [{
      'UID': uid,
      'Nama': nama,
      'Upah Harian': upah,
      'Alamat': alamat,
      'NIK': nik,
      'No HP': noHp,
      'Status': 'Aktif',
      'ID Folder Drive': folderId,
      'Dibuat Pada': now
    }]);
    invalidateCache_('karyawan_list');
    return {
      karyawan: {
        uid: uid, nama: nama, upahHarian: upah, alamat: alamat, nik: nik,
        noHp: noHp, status: 'Aktif', folderId: folderId, dibuatPada: now
      }
    };
  });
}

function karyawanUpdate_(payload) {
  var uid = requireUid_(payload.uid);
  var nama = requireText_(payload.nama, 'Nama', 100);
  var upah = parseUpahOpsional_(payload.upahHarian);
  var alamat = sanitizeText_(payload.alamat, 300);
  var nik = parseNikOpsional_(payload.nik);
  var noHp = parsePhoneOpsional_(payload.noHp);

  return withLock_(function () {
    var table = readTable_(SHEET_NAMES_.KARYAWAN);
    var row = findRowBy_(table.rows, function (r) { return trim_(r['UID']).toUpperCase() === uid; });
    if (!row) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');

    var all = table.rows.map(mapKaryawan_);
    if (nik) {
      for (var i = 0; i < all.length; i++) {
        if (all[i].uid !== uid && all[i].nik === nik) {
          throw appError_('KONFLIK', 'NIK sudah terdaftar untuk karyawan ' + all[i].nama + '.', { nik: 'NIK sudah terdaftar.' });
        }
      }
    }

    writeRow_(SHEET_NAMES_.KARYAWAN, row.__row, {
      'Nama': nama,
      'Upah Harian': upah,
      'Alamat': alamat,
      'NIK': nik,
      'No HP': noHp
    });
    var folderId = trim_(row['ID Folder Drive']);
    if (trim_(row['Nama']) !== nama) renameKaryawanFolder_(folderId, uid, nama);
    invalidateCache_('karyawan_list');
    return {
      karyawan: {
        uid: uid, nama: nama, upahHarian: upah, alamat: alamat, nik: nik,
        noHp: noHp, status: trim_(row['Status']) || 'Aktif', folderId: folderId,
        dibuatPada: toDateKey_(row['Dibuat Pada'])
      }
    };
  });
}

function karyawanSetStatus_(payload) {
  var uid = requireUid_(payload.uid);
  var status = requireEnum_(payload.status, ['Aktif', 'Nonaktif'], 'Status karyawan');

  return withLock_(function () {
    var table = readTable_(SHEET_NAMES_.KARYAWAN);
    var row = findRowBy_(table.rows, function (r) { return trim_(r['UID']).toUpperCase() === uid; });
    if (!row) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');
    writeRow_(SHEET_NAMES_.KARYAWAN, row.__row, { 'Status': status });
    invalidateCache_('karyawan_list');
    return { uid: uid, status: status };
  });
}

function karyawanDetail_(payload) {
  var uid = requireUid_(payload.uid);
  var k = findKaryawan_(uid);
  if (!k) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');

  var parts = todayParts_();
  var bulan = payload.bulan ? parseInt(payload.bulan, 10) : parts.bulan;
  var tahun = payload.tahun ? parseInt(payload.tahun, 10) : parts.tahun;
  if (!(bulan >= 1 && bulan <= 12)) bulan = parts.bulan;
  if (!(tahun >= 2000 && tahun <= 2100)) tahun = parts.tahun;

  return {
    karyawan: k,
    dokumen: listDokumen_(k.folderId),
    ringkasan: rekapKaryawanSatu_(uid, bulan, tahun),
    saldoBon: saldoBonKaryawan_(uid),
    saldoGantungan: saldoGantunganKaryawan_(uid),
    periode: { bulan: bulan, tahun: tahun }
  };
}

/** Pastikan folder Drive ada; simpan ID folder ke sheet bila baru dibuat. */
function ensureKaryawanFolderRow_(uid) {
  var row = findKaryawanRow_(uid);
  if (!row) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');
  var k = mapKaryawan_(row);
  var folderId = ensureKaryawanFolder_(k.folderId, k.uid, k.nama);
  if (folderId !== k.folderId) {
    withLock_(function () {
      writeRow_(SHEET_NAMES_.KARYAWAN, row.__row, { 'ID Folder Drive': folderId });
    });
    invalidateCache_('karyawan_list');
  }
  return folderId;
}

function karyawanUploadDokumen_(payload) {
  var uid = requireUid_(payload.uid);
  var jenis = trim_(payload.jenis).toLowerCase();
  if (!DOC_FOLDERS_[jenis]) throw appError_('VALIDASI', 'Jenis dokumen harus foto, ktp, atau mcu.');

  var folderId = ensureKaryawanFolderRow_(uid);
  var file = uploadDokumen_(folderId, jenis, payload.namaFile, payload.mime, payload.base64);
  return { file: file, dokumen: listDokumen_(folderId) };
}

function karyawanHapusDokumen_(payload) {
  var uid = requireUid_(payload.uid);
  var fileId = requireText_(payload.fileId, 'ID file', 100);
  var row = findKaryawanRow_(uid);
  if (!row) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');
  var k = mapKaryawan_(row);
  if (!k.folderId) throw appError_('NOT_FOUND', 'Folder dokumen karyawan belum tersedia.');
  var dokumen = hapusDokumen_(k.folderId, fileId);
  return { dokumen: dokumen };
}
