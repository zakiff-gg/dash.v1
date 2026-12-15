/**
 * absensi.gs — absensi harian, koreksi manual, input massal, sinkronisasi.
 * Kunci unik: UID + Tanggal + ID Proyek.
 * Satu karyawan boleh punya beberapa baris di tanggal sama (proyek berbeda).
 */

var ABS_STATUS_ = ['Hadir', 'Izin', 'Sakit', 'Alpha'];

function mapAbsensi_(row) {
  var mapped = {
    id: trim_(row['ID']),
    uid: trim_(row['UID']).toUpperCase(),
    tanggal: toDateKey_(row['Tanggal']),
    proyekId: trim_(row['ID Proyek']).toUpperCase(),
    jamMasuk: toTimeKey_(row['Jam Masuk']),
    jamPulang: toTimeKey_(row['Jam Pulang']),
    status: trim_(row['Status']),
    jamLembur: num_(row['Jam Lembur'], 0),
    keterangan: sanitizeText_(row['Keterangan'], 250),
    rowNumber: row.__row
  };
  mapped.hariKredit = hariKreditAbsensi_(mapped);
  return mapped;
}

function readAbsensiRows_() {
  var table = readTable_(SHEET_NAMES_.ABSENSI);
  return table.rows.map(mapAbsensi_).filter(function (r) { return !!r.uid && !!r.tanggal; });
}

function absensiKey_(uid, tanggal, proyekId) {
  return uid + '|' + tanggal + '|' + proyekId;
}

function validateAbsensiFields_(payload) {
  var status = requireEnum_(payload.status, ABS_STATUS_, 'Status absensi');
  var jamMasuk = requireTime_(payload.jamMasuk, 'Jam masuk');
  var jamPulang = requireTime_(payload.jamPulang, 'Jam pulang');
  var rawLembur = payload.jamLembur;
  var jamLembur = (rawLembur === null || rawLembur === undefined || trim_(rawLembur) === '')
    ? 0
    : requireNumber_(rawLembur, 'Jam lembur', 0, CONFIG.MAX_LEMBUR_JAM, true, 2);
  if (status !== 'Hadir' && jamLembur > 0) {
    throw appError_('VALIDASI', 'Jam lembur hanya boleh diisi untuk status Hadir.', { jamLembur: 'Hanya untuk status Hadir.' });
  }
  return {
    status: status,
    jamMasuk: jamMasuk,
    jamPulang: jamPulang,
    jamLembur: jamLembur,
    keterangan: sanitizeText_(payload.keterangan, 250)
  };
}

function assertKaryawanExists_(uid) {
  var k = findKaryawan_(uid);
  if (!k) throw appError_('NOT_FOUND', 'Karyawan ' + uid + ' tidak ditemukan.');
  return k;
}

function absensiHarian_(payload) {
  var tanggal = requireDateKey_(payload.tanggal || todayKey_(), 'Tanggal');
  var proyekId = trim_(payload.proyekId).toUpperCase();
  if (proyekId) requireProyekId_(proyekId);

  var karyawanList = cachedKaryawanList_();
  var proyekList = cachedProyekList_();
  var proyekMap = indexBy_(proyekList, 'idProyek');
  var karyawanMap = indexBy_(karyawanList, 'uid');
  var rowsToday = readAbsensiRows_().filter(function (r) { return r.tanggal === tanggal; });

  var perUid = {};
  rowsToday.forEach(function (r) {
    if (!perUid[r.uid]) perUid[r.uid] = [];
    perUid[r.uid].push(r);
  });

  var uids = {};
  karyawanList.forEach(function (k) { if (k.status === 'Aktif') uids[k.uid] = true; });
  rowsToday.forEach(function (r) { uids[r.uid] = true; });

  var rows = [];
  Object.keys(uids).sort(function (a, b) {
    var ka = karyawanMap[a], kb = karyawanMap[b];
    var na = ka ? ka.nama.toLowerCase() : a;
    var nb = kb ? kb.nama.toLowerCase() : b;
    return na < nb ? -1 : (na > nb ? 1 : 0);
  }).forEach(function (uid) {
    var k = karyawanMap[uid] || null;
    var mine = perUid[uid] || [];
    if (proyekId) {
      mine = mine.filter(function (r) { return r.proyekId === proyekId; });
    }
    if (mine.length) {
      mine.sort(function (a, b) { return a.proyekId < b.proyekId ? -1 : 1; });
      mine.forEach(function (r) {
        var p = proyekMap[r.proyekId];
        rows.push({
          id: r.id,
          uid: uid,
          nama: k ? k.nama : uid,
          statusKaryawan: k ? k.status : 'Nonaktif',
          tanggal: tanggal,
          proyekId: r.proyekId,
          proyekNama: p ? p.nama : '(proyek tidak ditemukan)',
          proyekPelaksana: p ? p.pelaksana : '',
          status: r.status,
          jamMasuk: r.jamMasuk,
          jamPulang: r.jamPulang,
          jamLembur: r.jamLembur,
          hariKredit: r.hariKredit,
          keterangan: r.keterangan,
          belumAbsen: false
        });
      });
    } else if (k && k.status === 'Aktif') {
      var p2 = proyekId ? proyekMap[proyekId] : null;
      rows.push({
        id: '',
        uid: uid,
        nama: k.nama,
        statusKaryawan: k.status,
        tanggal: tanggal,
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

  var sudah = {};
  var belum = {};
  var totalLembur = 0;
  rows.forEach(function (r) {
    if (r.belumAbsen) belum[r.uid] = true; else sudah[r.uid] = true;
    totalLembur += r.jamLembur;
  });

  return {
    tanggal: tanggal,
    proyekId: proyekId,
    rows: rows,
    proyekAktif: proyekList.filter(function (p) { return p.status === 'Aktif'; }),
    ringkasan: {
      totalKaryawan: Object.keys(uids).length,
      sudahAbsen: Object.keys(sudah).length,
      belumAbsen: Object.keys(belum).length,
      totalLembur: round2_(totalLembur)
    }
  };
}

function absensiUpsert_(payload) {
  var uid = requireUid_(payload.uid);
  var tanggal = requireDateKey_(payload.tanggal, 'Tanggal');
  var proyekId = requireProyekId_(payload.proyekId);
  var fields = validateAbsensiFields_(payload);

  return withLock_(function () {
    var k = assertKaryawanExists_(uid);
    if (!findProyek_(proyekId)) throw appError_('NOT_FOUND', 'Proyek tidak ditemukan.');

    var table = readTable_(SHEET_NAMES_.ABSENSI);
    var existing = null;
    for (var i = 0; i < table.rows.length; i++) {
      var mapped = mapAbsensi_(table.rows[i]);
      if (absensiKey_(mapped.uid, mapped.tanggal, mapped.proyekId) === absensiKey_(uid, tanggal, proyekId)) {
        existing = { row: table.rows[i], data: mapped };
        break;
      }
    }

    var result;
    if (existing) {
      writeRow_(SHEET_NAMES_.ABSENSI, existing.row.__row, {
        'Jam Masuk': fields.jamMasuk,
        'Jam Pulang': fields.jamPulang,
        'Status': fields.status,
        'Jam Lembur': fields.jamLembur,
        'Keterangan': fields.keterangan
      });
      result = {
        id: existing.data.id, uid: uid, nama: k.nama, tanggal: tanggal,
        proyekId: proyekId, jamMasuk: fields.jamMasuk, jamPulang: fields.jamPulang,
        status: fields.status, jamLembur: fields.jamLembur, keterangan: fields.keterangan
      };
    } else {
      var id = generateAbsensiId_();
      appendRows_(SHEET_NAMES_.ABSENSI, [{
        'ID': id, 'UID': uid, 'Tanggal': tanggal, 'ID Proyek': proyekId,
        'Jam Masuk': fields.jamMasuk, 'Jam Pulang': fields.jamPulang,
        'Status': fields.status, 'Jam Lembur': fields.jamLembur, 'Keterangan': fields.keterangan
      }]);
      result = {
        id: id, uid: uid, nama: k.nama, tanggal: tanggal,
        proyekId: proyekId, jamMasuk: fields.jamMasuk, jamPulang: fields.jamPulang,
        status: fields.status, jamLembur: fields.jamLembur, keterangan: fields.keterangan
      };
    }
    return { row: result };
  });
}

/**
 * Input massal untuk satu tanggal + satu proyek.
 * payload.rows = [{uid, status, jamMasuk, jamPulang, jamLembur, keterangan}]
 */
function absensiBulk_(payload) {
  var tanggal = requireDateKey_(payload.tanggal, 'Tanggal');
  var proyekId = requireProyekId_(payload.proyekId);
  if (!findProyek_(proyekId)) throw appError_('NOT_FOUND', 'Proyek tidak ditemukan.');
  var inputRows = payload.rows;
  if (!inputRows || !inputRows.length) throw appError_('VALIDASI', 'Tidak ada baris yang dipilih.');
  if (inputRows.length > 200) throw appError_('VALIDASI', 'Maksimal 200 baris per input massal.');

  var karyawanMap = indexBy_(cachedKaryawanList_(), 'uid');
  var valid = [];
  var errors = [];
  var seen = {};

  inputRows.forEach(function (item) {
    var uid;
    try {
      uid = requireUid_(item.uid);
      if (!karyawanMap[uid]) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');
      var f = validateAbsensiFields_(item);
      seen[uid] = true;
      valid.push({
        uid: uid, nama: karyawanMap[uid].nama,
        status: f.status, jamMasuk: f.jamMasuk, jamPulang: f.jamPulang,
        jamLembur: f.jamLembur, keterangan: f.keterangan
      });
    } catch (e) {
      errors.push({
        uid: trim_(item.uid),
        nama: karyawanMap[trim_(item.uid)] ? karyawanMap[trim_(item.uid)].nama : trim_(item.uid),
        message: e.message || 'Baris tidak valid.'
      });
    }
  });

  if (!valid.length) {
    return { tanggal: tanggal, proyekId: proyekId, tersimpan: 0, dilewati: errors.length, errors: errors };
  }

  return withLock_(function () {
    var sh = sheet_(SHEET_NAMES_.ABSENSI);
    var table = readTable_(SHEET_NAMES_.ABSENSI);
    var headers = HEADERS_.Absensi;
    var body = table.values.length > 1
      ? table.values.slice(1).map(function (row) { return row.slice(0, headers.length); })
      : [];
    var keyIndex = {};
    for (var i = 0; i < body.length; i++) {
      var key = trim_(body[i][1]).toUpperCase() + '|' + toDateKey_(body[i][2]) + '|' + trim_(body[i][3]).toUpperCase();
      keyIndex[key] = i;
    }

    var seq = nextSequence_(SHEET_NAMES_.ABSENSI, 'ABS', 5);
    var nextNum = seq.nextNumber;
    var saved = 0;

    valid.forEach(function (row) {
      var key = absensiKey_(row.uid, tanggal, proyekId);
      var idx = keyIndex[key];
      var values = [
        idx !== undefined ? trim_(body[idx][0]) : formatSequence_('ABS', nextNum++, 5),
        row.uid, tanggal, proyekId,
        row.jamMasuk, row.jamPulang, row.status, row.jamLembur, row.keterangan
      ];
      if (idx !== undefined) {
        body[idx] = values;
      } else {
        body.push(values);
        keyIndex[key] = body.length - 1;
      }
      saved++;
    });

    if (body.length) {
      sh.getRange(2, 1, body.length, headers.length).setValues(body);
    }
    return {
      tanggal: tanggal,
      proyekId: proyekId,
      tersimpan: saved,
      dilewati: errors.length,
      errors: errors
    };
  });
}

/**
 * Sinkronisasi dari sistem absensi lain (NFC/aplikasi).
 * Hanya memperbarui baris yang SUDAH ADA dan TIDAK menyentuh Jam Lembur.
 * payload.rows = [{uid, tanggal, proyekId, status, jamMasuk, jamPulang}]
 */
function absensiSync_(payload) {
  var inputRows = payload.rows;
  if (!inputRows || !inputRows.length) throw appError_('VALIDASI', 'Tidak ada data sinkronisasi.');
  if (inputRows.length > 500) throw appError_('VALIDASI', 'Maksimal 500 baris per sinkronisasi.');

  var prepared = [];
  var errors = [];
  inputRows.forEach(function (item) {
    try {
      prepared.push({
        uid: requireUid_(item.uid),
        tanggal: requireDateKey_(item.tanggal, 'Tanggal'),
        proyekId: requireProyekId_(item.proyekId),
        status: requireEnum_(item.status, ABS_STATUS_, 'Status absensi'),
        jamMasuk: requireTime_(item.jamMasuk, 'Jam masuk'),
        jamPulang: requireTime_(item.jamPulang, 'Jam pulang')
      });
    } catch (e) {
      errors.push({ uid: trim_(item.uid), message: e.message });
    }
  });

  return withLock_(function () {
    var sh = sheet_(SHEET_NAMES_.ABSENSI);
    var table = readTable_(SHEET_NAMES_.ABSENSI);
    var body = table.values.length > 1
      ? table.values.slice(1).map(function (row) { return row.slice(0, HEADERS_.Absensi.length); })
      : [];
    var keyIndex = {};
    for (var i = 0; i < body.length; i++) {
      keyIndex[trim_(body[i][1]).toUpperCase() + '|' + toDateKey_(body[i][2]) + '|' + trim_(body[i][3]).toUpperCase()] = i;
    }
    var updated = 0;
    var skipped = errors.length;
    var lemburDipertahankan = 0;

    prepared.forEach(function (row) {
      var idx = keyIndex[absensiKey_(row.uid, row.tanggal, row.proyekId)];
      if (idx === undefined) { skipped++; return; }
      if (num_(body[idx][7], 0) > 0) lemburDipertahankan++;
      body[idx][4] = row.jamMasuk;
      body[idx][5] = row.jamPulang;
      body[idx][6] = row.status;
      updated++;
    });

    if (updated && body.length) {
      sh.getRange(2, 1, body.length, HEADERS_.Absensi.length).setValues(body);
    }
    return {
      diperbarui: updated,
      dilewati: skipped,
      lemburDipertahankan: lemburDipertahankan,
      errors: errors
    };
  });
}
