/**
 * bon.gs — pencatatan bon & pelunasan.
 * Tidak ada hapus permanen. Koreksi memakai entri "Pembatalan" yang tercatat.
 * Saldo = total Bon - total Pelunasan - total Pembatalan.
 */

var BON_JENIS_ = ['Bon', 'Pelunasan', 'Pembatalan'];

function mapBon_(row) {
  return {
    id: trim_(row['ID']),
    uid: trim_(row['UID']).toUpperCase(),
    tanggal: toDateKey_(row['Tanggal']),
    jumlah: num_(row['Jumlah'], 0),
    keterangan: sanitizeText_(row['Keterangan'], 250),
    jenis: trim_(row['Jenis']) || 'Bon',
    dibuatPada: toDateKey_(row['Dibuat Pada']),
    rowNumber: row.__row
  };
}

function readBonRows_() {
  var table = readTable_(SHEET_NAMES_.BON);
  return table.rows.map(mapBon_).filter(function (b) { return !!b.id; });
}

function readBonWithNama_() {
  var karyawanMap = indexBy_(cachedKaryawanList_(), 'uid');
  return readBonRows_().map(function (b) {
    var k = karyawanMap[b.uid];
    b.nama = k ? k.nama : b.uid;
    return b;
  });
}

function hitungSaldoBon_() {
  var karyawan = cachedKaryawanList_();
  var karyawanMap = indexBy_(karyawan, 'uid');
  var rows = readBonRows_();
  var map = {};

  function entry(uid) {
    if (!map[uid]) {
      var k = karyawanMap[uid];
      map[uid] = {
        uid: uid,
        nama: k ? k.nama : uid,
        statusKaryawan: k ? k.status : 'Nonaktif',
        totalBon: 0,
        totalPelunasan: 0,
        totalPembatalan: 0,
        saldo: 0
      };
    }
    return map[uid];
  }

  rows.forEach(function (b) {
    var e = entry(b.uid);
    if (b.jenis === 'Bon') e.totalBon += b.jumlah;
    else if (b.jenis === 'Pelunasan') e.totalPelunasan += b.jumlah;
    else if (b.jenis === 'Pembatalan') e.totalPembatalan += b.jumlah;
  });

  var list = Object.keys(map).map(function (uid) {
    var e = map[uid];
    e.totalBon = Math.round(e.totalBon);
    e.totalPelunasan = Math.round(e.totalPelunasan);
    e.totalPembatalan = Math.round(e.totalPembatalan);
    e.saldo = Math.round(e.totalBon - e.totalPelunasan - e.totalPembatalan);
    return e;
  }).filter(function (e) {
    return e.totalBon > 0 || e.totalPelunasan > 0 || e.totalPembatalan > 0;
  });

  list.sort(function (a, b) {
    if (b.saldo !== a.saldo) return b.saldo - a.saldo;
    var an = a.nama.toLowerCase(), bn = b.nama.toLowerCase();
    return an < bn ? -1 : (an > bn ? 1 : 0);
  });

  var total = 0;
  var jumlahKaryawan = 0;
  list.forEach(function (e) {
    total += e.saldo;
    if (e.saldo !== 0) jumlahKaryawan++;
  });

  return { perKaryawan: list, total: Math.round(total), jumlahKaryawan: jumlahKaryawan };
}

function saldoBonKaryawan_(uid) {
  var all = hitungSaldoBon_();
  for (var i = 0; i < all.perKaryawan.length; i++) {
    if (all.perKaryawan[i].uid === uid) return all.perKaryawan[i];
  }
  var k = findKaryawan_(uid);
  return {
    uid: uid,
    nama: k ? k.nama : uid,
    statusKaryawan: k ? k.status : '',
    totalBon: 0,
    totalPelunasan: 0,
    totalPembatalan: 0,
    saldo: 0
  };
}

function bonList_(payload) {
  var uid = trim_(payload.uid).toUpperCase();
  var dari = payload.dari ? requireDateKey_(payload.dari, 'Tanggal awal') : '';
  var sampai = payload.sampai ? requireDateKey_(payload.sampai, 'Tanggal akhir') : '';
  if (dari && sampai && dari > sampai) throw appError_('VALIDASI', 'Tanggal awal harus sebelum tanggal akhir.');

  var page = Math.max(1, parseInt(payload.page, 10) || 1);
  var pageSize = Math.min(500, Math.max(5, parseInt(payload.pageSize, 10) || 20));

  var rows = readBonWithNama_().filter(function (b) {
    if (uid && b.uid !== uid) return false;
    if (dari && b.tanggal < dari) return false;
    if (sampai && b.tanggal > sampai) return false;
    return true;
  });

  rows.sort(function (a, b) {
    if (a.tanggal !== b.tanggal) return a.tanggal < b.tanggal ? 1 : -1;
    return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
  });

  var total = rows.length;
  var start = (page - 1) * pageSize;
  var items = rows.slice(start, start + pageSize).map(function (b) {
    return {
      id: b.id, uid: b.uid, nama: b.nama, tanggal: b.tanggal, jumlah: b.jumlah,
      keterangan: b.keterangan, jenis: b.jenis, dibuatPada: b.dibuatPada
    };
  });

  return {
    items: items,
    total: total,
    page: page,
    pageSize: pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    filter: { uid: uid, dari: dari, sampai: sampai }
  };
}

function bonCreate_(payload) {
  var uid = requireUid_(payload.uid);
  var tanggal = requireDateKey_(payload.tanggal, 'Tanggal');
  var jenis = requireEnum_(payload.jenis, BON_JENIS_, 'Jenis transaksi');
  var keterangan = requireText_(payload.keterangan, 'Keterangan', 250);
  var jumlah = requireNumber_(payload.jumlah, 'Jumlah', 1, 1000000000, false);
  var refId = payload.refId ? requireBonId_(payload.refId) : '';

  return withLock_(function () {
    var k = findKaryawan_(uid);
    if (!k) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');

    var existing = readBonRows_();
    var note = keterangan;

    if (jenis === 'Pembatalan' && refId) {
      var target = null;
      for (var i = 0; i < existing.length; i++) {
        if (existing[i].id === refId) { target = existing[i]; break; }
      }
      if (!target) throw appError_('NOT_FOUND', 'Bon yang akan dibatalkan tidak ditemukan.');
      if (target.uid !== uid) throw appError_('VALIDASI', 'Bon yang dibatalkan milik karyawan lain.');
      if (target.jenis !== 'Bon') throw appError_('VALIDASI', 'Hanya transaksi Bon yang dapat dibatalkan.');
      for (var j = 0; j < existing.length; j++) {
        if (existing[j].jenis === 'Pembatalan' && existing[j].keterangan.indexOf('[Batal ' + refId + ']') === 0) {
          throw appError_('KONFLIK', 'Bon ' + refId + ' sudah pernah dibatalkan.');
        }
      }
      jumlah = Math.round(target.jumlah);
      note = '[Batal ' + refId + '] ' + keterangan;
    }

    var id = generateBonId_();
    var now = todayKey_();
    appendRows_(SHEET_NAMES_.BON, [{
      'ID': id,
      'UID': uid,
      'Tanggal': tanggal,
      'Jumlah': jumlah,
      'Keterangan': note,
      'Jenis': jenis,
      'Dibuat Pada': now
    }]);

    return {
      bon: {
        id: id, uid: uid, nama: k.nama, tanggal: tanggal, jumlah: jumlah,
        keterangan: note, jenis: jenis, dibuatPada: now
      },
      saldo: saldoBonKaryawan_(uid)
    };
  });
}

function bonSaldo_(payload) {
  var uid = trim_(payload.uid).toUpperCase();
  if (uid) {
    requireUid_(uid);
    return { items: [saldoBonKaryawan_(uid)], total: saldoBonKaryawan_(uid).saldo };
  }
  var all = hitungSaldoBon_();
  return { items: all.perKaryawan, total: all.total, jumlahKaryawan: all.jumlahKaryawan };
}
