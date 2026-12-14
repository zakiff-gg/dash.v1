/**
 * proyek.gs — master proyek.
 * Tidak ada hapus permanen: proyek hanya diubah statusnya Aktif <-> Selesai.
 * Setiap proyek memiliki pelaksana: PT Sirla Sirli Puteri atau Mandor Khayat.
 */

function normalizePelaksana_(value) {
  var s = trim_(value);
  if (!s) return PELAKSANA_DEFAULT_;
  return requireEnum_(s, PELAKSANA_LIST_, 'Pelaksana');
}

function mapProyek_(row) {
  return {
    idProyek: trim_(row['ID Proyek']),
    nama: trim_(row['Nama Proyek']),
    lokasi: sanitizeText_(row['Lokasi'], 200),
    pelaksana: trim_(row['Pelaksana']) || PELAKSANA_DEFAULT_,
    status: trim_(row['Status']) || 'Aktif',
    dibuatPada: toDateKey_(row['Dibuat Pada'])
  };
}

function readProyekRows_() {
  var table = readTable_(SHEET_NAMES_.PROYEK);
  var list = table.rows.map(mapProyek_).filter(function (p) { return !!p.idProyek; });
  list.sort(function (a, b) {
    if (a.status !== b.status) return a.status === 'Aktif' ? -1 : 1;
    return a.idProyek < b.idProyek ? -1 : (a.idProyek > b.idProyek ? 1 : 0);
  });
  return list;
}

function cachedProyekList_() {
  return cachedJson_('proyek_list', readProyekRows_);
}

function findProyek_(idProyek) {
  var list = readProyekRows_();
  for (var i = 0; i < list.length; i++) {
    if (list[i].idProyek === idProyek) return list[i];
  }
  return null;
}

function proyekList_(payload) {
  var status = trim_(payload && payload.status);
  var pelaksana = trim_(payload && payload.pelaksana);
  var list = cachedProyekList_();
  if (status) {
    list = list.filter(function (p) { return p.status === status; });
  }
  if (pelaksana) {
    list = list.filter(function (p) { return p.pelaksana === pelaksana; });
  }
  return { items: list, total: list.length, pelaksanaList: PELAKSANA_LIST_.slice() };
}

function proyekCreate_(payload) {
  var nama = requireText_(payload.nama, 'Nama proyek', 100);
  var lokasi = sanitizeText_(payload.lokasi, 200);
  if (!lokasi) throw appError_('VALIDASI', 'Lokasi proyek wajib diisi.', { lokasi: 'Lokasi proyek wajib diisi.' });
  var pelaksana = normalizePelaksana_(payload.pelaksana);

  return withLock_(function () {
    var existing = readProyekRows_();
    for (var i = 0; i < existing.length; i++) {
      if (existing[i].nama.toLowerCase() === nama.toLowerCase()) {
        throw appError_('KONFLIK', 'Nama proyek sudah terdaftar.', { nama: 'Nama proyek sudah terdaftar.' });
      }
    }
    var idProyek = generateProyekId_();
    var now = todayKey_();
    appendRows_(SHEET_NAMES_.PROYEK, [
      {
        'ID Proyek': idProyek,
        'Nama Proyek': nama,
        'Lokasi': lokasi,
        'Pelaksana': pelaksana,
        'Status': 'Aktif',
        'Dibuat Pada': now
      }
    ]);
    invalidateCache_('proyek_list');
    return {
      idProyek: idProyek,
      nama: nama,
      lokasi: lokasi,
      pelaksana: pelaksana,
      status: 'Aktif',
      dibuatPada: now
    };
  });
}

function proyekUpdate_(payload) {
  var idProyek = requireProyekId_(payload.idProyek);
  var nama = requireText_(payload.nama, 'Nama proyek', 100);
  var lokasi = sanitizeText_(payload.lokasi, 200);
  if (!lokasi) throw appError_('VALIDASI', 'Lokasi proyek wajib diisi.', { lokasi: 'Lokasi proyek wajib diisi.' });
  var pelaksana = normalizePelaksana_(payload.pelaksana);

  return withLock_(function () {
    var table = readTable_(SHEET_NAMES_.PROYEK);
    var row = findRowBy_(table.rows, function (r) { return trim_(r['ID Proyek']) === idProyek; });
    if (!row) throw appError_('NOT_FOUND', 'Proyek tidak ditemukan.');
    var all = readProyekRows_();
    for (var i = 0; i < all.length; i++) {
      if (all[i].idProyek !== idProyek && all[i].nama.toLowerCase() === nama.toLowerCase()) {
        throw appError_('KONFLIK', 'Nama proyek sudah terdaftar.', { nama: 'Nama proyek sudah terdaftar.' });
      }
    }
    writeRow_(SHEET_NAMES_.PROYEK, row.__row, {
      'Nama Proyek': nama,
      'Lokasi': lokasi,
      'Pelaksana': pelaksana
    });
    invalidateCache_('proyek_list');
    return {
      idProyek: idProyek,
      nama: nama,
      lokasi: lokasi,
      pelaksana: pelaksana,
      status: trim_(row['Status']) || 'Aktif'
    };
  });
}

function proyekSetStatus_(payload) {
  var idProyek = requireProyekId_(payload.idProyek);
  var status = requireEnum_(payload.status, ['Aktif', 'Selesai'], 'Status proyek');

  return withLock_(function () {
    var table = readTable_(SHEET_NAMES_.PROYEK);
    var row = findRowBy_(table.rows, function (r) { return trim_(r['ID Proyek']) === idProyek; });
    if (!row) throw appError_('NOT_FOUND', 'Proyek tidak ditemukan.');
    writeRow_(SHEET_NAMES_.PROYEK, row.__row, { 'Status': status });
    invalidateCache_('proyek_list');
    return { idProyek: idProyek, status: status };
  });
}
