/**
 * gantungan.gs — ledger gantungan (absensi/upah yang ditahan).
 *
 * Aturan:
 * - Gantungan dicatat per karyawan dalam satuan HARI upah.
 * - Nominal dihitung otomatis: jumlah hari x upah harian karyawan saat entri dibuat.
 * - Pelepasan dilakukan manual oleh admin (tidak otomatis berdasarkan tanggal).
 * - Pelepasan memakai urutan FIFO (gantungan tertua dilepas lebih dulu) sehingga
 *   nominal yang dilepas selalu sama dengan nominal saat ditahan.
 * - Tidak ada hapus permanen. Koreksi dilakukan dengan entri lawan (Gantungan/Pelepasan).
 * - Ledger ini TERPISAH dan TIDAK mengurangi estimasi upah di rekap.
 */

var GANTUNGAN_JENIS_ = ['Gantungan', 'Pelepasan'];

function mapGantungan_(row) {
  return {
    id: trim_(row['ID']),
    uid: trim_(row['UID']).toUpperCase(),
    tanggal: toDateKey_(row['Tanggal']),
    jenis: trim_(row['Jenis']) || 'Gantungan',
    jumlahHari: num_(row['Jumlah Hari'], 0),
    upahHarian: num_(row['Upah Harian'], 0),
    nominal: num_(row['Nominal'], 0),
    keterangan: sanitizeText_(row['Keterangan'], 250),
    dibuatPada: toDateKey_(row['Dibuat Pada']),
    rowNumber: row.__row
  };
}

function readGantunganRows_() {
  var table = readTable_(SHEET_NAMES_.GANTUNGAN);
  return table.rows.map(mapGantungan_).filter(function (g) { return !!g.id; });
}

function readGantunganWithNama_() {
  var karyawanMap = indexBy_(cachedKaryawanList_(), 'uid');
  return readGantunganRows_().map(function (g) {
    var k = karyawanMap[g.uid];
    g.nama = k ? k.nama : g.uid;
    g.statusKaryawan = k ? k.status : 'Nonaktif';
    g.upahHarianKaryawan = k ? (Number(k.upahHarian) || 0) : 0;
    return g;
  });
}

function sortGantunganAsc_(rows) {
  // Urutan entri (ID berurutan) dipakai untuk FIFO, bukan tanggal transaksi,
  // agar entri yang di-backdate tidak mengacak urutan pelepasan.
  return rows.slice().sort(function (a, b) {
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  });
}

/**
 * Hitung nominal pelepasan secara FIFO dari saldo gantungan yang tersisa.
 * return null bila hari yang diminta melebihi saldo.
 */
function hitungRilisGantungan_(rows, uid, hariRilis) {
  var list = sortGantunganAsc_(rows.filter(function (r) { return r.uid === uid; }));
  var queue = [];
  list.forEach(function (r) {
    if (r.jenis === 'Gantungan') {
      queue.push({ uid: r.uid, id: r.id, sisa: r.jumlahHari, upah: r.upahHarian });
    } else if (r.jenis === 'Pelepasan') {
      var sisaRilis = r.jumlahHari;
      while (sisaRilis > 1e-9 && queue.length) {
        var q = queue[0];
        var ambil = Math.min(sisaRilis, q.sisa);
        q.sisa -= ambil;
        sisaRilis -= ambil;
        if (q.sisa <= 1e-9) queue.shift();
      }
    }
  });

  var sisa = hariRilis;
  var nominal = 0;
  while (sisa > 1e-9 && queue.length) {
    var head = queue[0];
    var take = Math.min(sisa, head.sisa);
    nominal += take * head.upah;
    head.sisa -= take;
    sisa -= take;
    if (head.sisa <= 1e-9) queue.shift();
  }
  if (sisa > 1e-9) return null;

  var sisaHari = 0;
  queue.forEach(function (q) { sisaHari += q.sisa; });

  return {
    nominal: Math.round(nominal),
    upahEfektif: Math.round(nominal / hariRilis),
    sisaHari: round2_(sisaHari)
  };
}

function saldoHariKaryawan_(rows, uid) {
  var saldo = 0;
  rows.forEach(function (r) {
    if (r.uid !== uid) return;
    if (r.jenis === 'Gantungan') saldo += r.jumlahHari;
    else if (r.jenis === 'Pelepasan') saldo -= r.jumlahHari;
  });
  return round2_(saldo);
}

function hitungSaldoGantungan_() {
  var karyawanMap = indexBy_(cachedKaryawanList_(), 'uid');
  var rows = readGantunganRows_();
  var map = {};

  function entry(uid) {
    if (!map[uid]) {
      var k = karyawanMap[uid];
      map[uid] = {
        uid: uid,
        nama: k ? k.nama : uid,
        statusKaryawan: k ? k.status : 'Nonaktif',
        totalHariDitahan: 0,
        totalHariDilepas: 0,
        saldoHari: 0,
        totalNominalDitahan: 0,
        totalNominalDilepas: 0,
        saldoNominal: 0
      };
    }
    return map[uid];
  }

  rows.forEach(function (r) {
    var e = entry(r.uid);
    if (r.jenis === 'Gantungan') {
      e.totalHariDitahan += r.jumlahHari;
      e.totalNominalDitahan += r.nominal;
    } else if (r.jenis === 'Pelepasan') {
      e.totalHariDilepas += r.jumlahHari;
      e.totalNominalDilepas += r.nominal;
    }
  });

  var list = Object.keys(map).map(function (uid) {
    var e = map[uid];
    e.totalHariDitahan = round2_(e.totalHariDitahan);
    e.totalHariDilepas = round2_(e.totalHariDilepas);
    e.saldoHari = round2_(e.totalHariDitahan - e.totalHariDilepas);
    e.totalNominalDitahan = Math.round(e.totalNominalDitahan);
    e.totalNominalDilepas = Math.round(e.totalNominalDilepas);
    e.saldoNominal = Math.round(e.totalNominalDitahan - e.totalNominalDilepas);
    return e;
  }).filter(function (e) {
    return e.totalHariDitahan > 0 || e.totalHariDilepas > 0;
  });

  list.sort(function (a, b) {
    if (b.saldoNominal !== a.saldoNominal) return b.saldoNominal - a.saldoNominal;
    var an = a.nama.toLowerCase(), bn = b.nama.toLowerCase();
    return an < bn ? -1 : (an > bn ? 1 : 0);
  });

  var total = 0;
  var totalHari = 0;
  var jumlahKaryawan = 0;
  list.forEach(function (e) {
    total += e.saldoNominal;
    totalHari += e.saldoHari;
    if (e.saldoNominal !== 0 || e.saldoHari !== 0) jumlahKaryawan++;
  });

  return {
    perKaryawan: list,
    total: Math.round(total),
    totalHari: round2_(totalHari),
    jumlahKaryawan: jumlahKaryawan
  };
}

function saldoGantunganKaryawan_(uid) {
  var all = hitungSaldoGantungan_();
  for (var i = 0; i < all.perKaryawan.length; i++) {
    if (all.perKaryawan[i].uid === uid) return all.perKaryawan[i];
  }
  var k = findKaryawan_(uid);
  return {
    uid: uid,
    nama: k ? k.nama : uid,
    statusKaryawan: k ? k.status : '',
    totalHariDitahan: 0,
    totalHariDilepas: 0,
    saldoHari: 0,
    totalNominalDitahan: 0,
    totalNominalDilepas: 0,
    saldoNominal: 0
  };
}

function gantunganList_(payload) {
  var uid = trim_(payload.uid).toUpperCase();
  if (uid) requireUid_(uid);
  var dari = payload.dari ? requireDateKey_(payload.dari, 'Tanggal awal') : '';
  var sampai = payload.sampai ? requireDateKey_(payload.sampai, 'Tanggal akhir') : '';
  if (dari && sampai && dari > sampai) throw appError_('VALIDASI', 'Tanggal awal harus sebelum tanggal akhir.');

  var page = Math.max(1, parseInt(payload.page, 10) || 1);
  var pageSize = Math.min(500, Math.max(5, parseInt(payload.pageSize, 10) || 20));

  var rows = readGantunganWithNama_().filter(function (g) {
    if (uid && g.uid !== uid) return false;
    if (dari && g.tanggal < dari) return false;
    if (sampai && g.tanggal > sampai) return false;
    return true;
  });

  rows.sort(function (a, b) {
    if (a.tanggal !== b.tanggal) return a.tanggal < b.tanggal ? 1 : -1;
    return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
  });

  var total = rows.length;
  var start = (page - 1) * pageSize;
  var items = rows.slice(start, start + pageSize).map(function (g) {
    return {
      id: g.id,
      uid: g.uid,
      nama: g.nama,
      tanggal: g.tanggal,
      jenis: g.jenis,
      jumlahHari: g.jumlahHari,
      upahHarian: g.upahHarian,
      nominal: g.nominal,
      keterangan: g.keterangan,
      dibuatPada: g.dibuatPada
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

function gantunganCreate_(payload) {
  var uid = requireUid_(payload.uid);
  var tanggal = requireDateKey_(payload.tanggal || todayKey_(), 'Tanggal');
  var jenis = requireEnum_(payload.jenis, GANTUNGAN_JENIS_, 'Jenis transaksi');
  var jumlahHari = requireNumber_(payload.jumlahHari, 'Jumlah hari', 0.5, 100, true, 2);
  var keterangan = requireText_(payload.keterangan, 'Keterangan', 250);

  return withLock_(function () {
    var k = findKaryawan_(uid);
    if (!k) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');

    var existing = readGantunganRows_();
    var saldoHari = saldoHariKaryawan_(existing, uid);
    var nominal = 0;
    var upahHarian = 0;

    if (jenis === 'Gantungan') {
      upahHarian = Number(k.upahHarian) || 0;
      if (upahHarian <= 0) {
        throw appError_('VALIDASI', 'Upah harian karyawan belum diisi / nol, gantungan tidak dapat dihitung.');
      }
      nominal = Math.round(jumlahHari * upahHarian);
      if (nominal <= 0) {
        throw appError_('VALIDASI', 'Nominal gantungan harus lebih dari Rp 0.');
      }
    } else {
      if (saldoHari <= 0) {
        throw appError_('VALIDASI', 'Karyawan ini tidak memiliki saldo gantungan untuk dilepas.');
      }
      if (jumlahHari > saldoHari + 1e-9) {
        throw appError_('VALIDASI', 'Jumlah hari yang dilepas melebihi saldo gantungan (' + saldoHari + ' hari).', {
          jumlahHari: 'Maksimal ' + saldoHari + ' hari.'
        });
      }
      var hasil = hitungRilisGantungan_(existing, uid, jumlahHari);
      if (!hasil) {
        throw appError_('VALIDASI', 'Saldo gantungan tidak mencukupi.');
      }
      nominal = hasil.nominal;
      upahHarian = hasil.upahEfektif;
    }

    var id = generateGantunganId_();
    var now = todayKey_();
    appendRows_(SHEET_NAMES_.GANTUNGAN, [{
      'ID': id,
      'UID': uid,
      'Tanggal': tanggal,
      'Jenis': jenis,
      'Jumlah Hari': jumlahHari,
      'Upah Harian': upahHarian,
      'Nominal': nominal,
      'Keterangan': keterangan,
      'Dibuat Pada': now
    }]);

    var saldo = saldoGantunganKaryawan_(uid);
    return {
      gantungan: {
        id: id, uid: uid, nama: k.nama, tanggal: tanggal, jenis: jenis,
        jumlahHari: jumlahHari, upahHarian: upahHarian, nominal: nominal,
        keterangan: keterangan, dibuatPada: now
      },
      saldo: saldo
    };
  });
}

function gantunganSaldo_(payload) {
  var uid = trim_(payload.uid).toUpperCase();
  if (uid) {
    requireUid_(uid);
    var satu = saldoGantunganKaryawan_(uid);
    return {
      items: [satu],
      total: satu.saldoNominal,
      totalHari: satu.saldoHari,
      jumlahKaryawan: (satu.saldoNominal !== 0 || satu.saldoHari !== 0) ? 1 : 0
    };
  }
  var all = hitungSaldoGantungan_();
  return {
    items: all.perKaryawan,
    total: all.total,
    totalHari: all.totalHari,
    jumlahKaryawan: all.jumlahKaryawan
  };
}
