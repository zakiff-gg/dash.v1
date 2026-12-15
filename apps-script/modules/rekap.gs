/**
 * rekap.gs — agregasi absensi: beranda, rekap rentang tanggal, rekap per proyek.
 *
 * Aturan hari kerja:
 * - Hadir dengan jam masuk DAN jam pulang  = 1 hari penuh.
 * - Hadir dengan hanya salah satu jam      = 1/2 hari.
 * - Hadir tanpa jam sama sekali            = 1 hari (dianggap penuh).
 * - Izin / Sakit / Alpha                   = 0 hari kerja (tetap dihitung di kolomnya).
 * Satu tanggal hanya dihitung sekali per karyawan (ambil kredit terbesar bila ada
 * beberapa baris proyek pada tanggal yang sama).
 *
 * Upah kotor = (hari kerja x upah harian) + (total jam lembur x tarif lembur).
 * Upah bersih = upah kotor - potongan bon.
 * Potongan bon default = saldo bon outstanding (Bon - Pelunasan - Pembatalan),
 * tetapi dapat diganti manual per karyawan & periode lewat sheet Potongan.
 * Tarif lembur default = upah harian / CONFIG.LEMBUR_DIVISOR (10).
 */

function tarifLemburUntuk_(karyawan) {
  var globalRate = getLemburRate_();
  if (globalRate !== null) return globalRate;
  return Math.round((Number(karyawan.upahHarian) || 0) / CONFIG.LEMBUR_DIVISOR);
}

function tarifInfo_() {
  var globalRate = getLemburRate_();
  return {
    mode: globalRate !== null ? 'global' : 'per_karyawan',
    tarifGlobal: globalRate,
    pembagi: CONFIG.LEMBUR_DIVISOR,
    keterangan: globalRate !== null
      ? 'Tarif lembur global dari Script Properties (LEMBUR_RATE).'
      : 'Tarif lembur = upah harian / ' + CONFIG.LEMBUR_DIVISOR + ' (dapat diubah lewat LEMBUR_RATE).'
  };
}

/* ============================ potongan bon ============================ */

function mapPotongan_(row) {
  return {
    id: trim_(row['ID']),
    uid: trim_(row['UID']).toUpperCase(),
    dari: toDateKey_(row['Dari']),
    sampai: toDateKey_(row['Sampai']),
    jumlah: Math.round(num_(row['Jumlah'], 0)),
    keterangan: sanitizeText_(row['Keterangan'], 250),
    diperbaruiPada: toDateKey_(row['Diperbarui Pada']),
    rowNumber: row.__row
  };
}

function readPotonganRows_() {
  var table = readTable_(SHEET_NAMES_.POTONGAN);
  return table.rows.map(mapPotongan_).filter(function (p) { return !!p.id; });
}

/** Saldo bon outstanding per UID. */
function saldoBonMap_() {
  var map = {};
  hitungSaldoBon_().perKaryawan.forEach(function (e) { map[e.uid] = e.saldo; });
  return map;
}

/**
 * Konteks potongan untuk satu periode rekap:
 * - saldoBon: nilai otomatis (saldo bon outstanding) per UID.
 * - manual: override yang tersimpan pada sheet Potongan (kunci UID + periode).
 */
function potonganContext_(dari, sampai) {
  var manual = {};
  if (dari && sampai) {
    readPotonganRows_().forEach(function (p) {
      if (p.dari === dari && p.sampai === sampai) manual[p.uid] = p;
    });
  }
  return { saldoBon: saldoBonMap_(), manual: manual };
}

function potonganSet_(payload) {
  var uid = requireUid_(payload.uid);
  var dari = requireDateKey_(payload.dari, 'Tanggal awal');
  var sampai = requireDateKey_(payload.sampai, 'Tanggal akhir');
  if (dari > sampai) throw appError_('VALIDASI', 'Tanggal awal harus sebelum tanggal akhir.');
  if (jumlahHariRentang_(dari, sampai) > 62) {
    throw appError_('VALIDASI', 'Periode potongan maksimal 62 hari (sekitar 2 bulan).');
  }
  var jumlah = requireNumber_(payload.jumlah, 'Jumlah potongan', 0, 1000000000, false);
  var keterangan = sanitizeText_(payload.keterangan, 250);

  return withLock_(function () {
    var k = findKaryawan_(uid);
    if (!k) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');

    var existing = findRowBy_(readPotonganRows_(), function (p) {
      return p.uid === uid && p.dari === dari && p.sampai === sampai;
    });
    var now = todayKey_();
    var id;

    if (existing) {
      id = existing.id;
      writeRow_(SHEET_NAMES_.POTONGAN, existing.rowNumber, {
        'Jumlah': jumlah,
        'Keterangan': keterangan,
        'Diperbarui Pada': now
      });
    } else {
      id = nextSequence_(SHEET_NAMES_.POTONGAN, 'POT', 4).id;
      appendRows_(SHEET_NAMES_.POTONGAN, [{
        'ID': id,
        'UID': uid,
        'Dari': dari,
        'Sampai': sampai,
        'Jumlah': jumlah,
        'Keterangan': keterangan,
        'Diperbarui Pada': now
      }]);
    }

    return {
      potongan: {
        id: id, uid: uid, nama: k.nama, dari: dari, sampai: sampai,
        jumlah: jumlah, keterangan: keterangan, diperbaruiPada: now
      },
      saldoBon: saldoBonMap_()[uid] || 0
    };
  });
}

function potonganReset_(payload) {
  var uid = requireUid_(payload.uid);
  var dari = requireDateKey_(payload.dari, 'Tanggal awal');
  var sampai = requireDateKey_(payload.sampai, 'Tanggal akhir');

  return withLock_(function () {
    var existing = findRowBy_(readPotonganRows_(), function (p) {
      return p.uid === uid && p.dari === dari && p.sampai === sampai;
    });
    if (existing) sheet_(SHEET_NAMES_.POTONGAN).deleteRow(existing.rowNumber);
    return {
      reset: true, uid: uid, dari: dari, sampai: sampai,
      saldoBon: saldoBonMap_()[uid] || 0
    };
  });
}


/** Kredit hari untuk satu baris absensi: 1, 0.5, atau 0. */
function hariKreditAbsensi_(row) {
  if (!row || row.status !== 'Hadir') return 0;
  var masuk = !!trim_(row.jamMasuk);
  var pulang = !!trim_(row.jamPulang);
  if (masuk && pulang) return 1;
  if (masuk || pulang) return 0.5;
  return 1;
}

var HARI_RANK_ = { alpha: 0, sakit: 1, izin: 2, setengah: 3, penuh: 4 };

function pilihTipeHarian_(current, next) {
  if (!current) return next;
  return (HARI_RANK_[next] || 0) > (HARI_RANK_[current] || 0) ? next : current;
}

function dateRangeList_(dari, sampai) {
  var out = [];
  var d = new Date(dari + 'T00:00:00Z');
  var end = new Date(sampai + 'T00:00:00Z');
  while (d.getTime() <= end.getTime()) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function jumlahHariRentang_(dari, sampai) {
  var a = new Date(dari + 'T00:00:00Z').getTime();
  var b = new Date(sampai + 'T00:00:00Z').getTime();
  return Math.round((b - a) / 86400000) + 1;
}

function aggregateKaryawan_(karyawan, rows, proyekMap, potCtx) {
  var statusDates = { Hadir: {}, Izin: {}, Sakit: {}, Alpha: {} };
  var kreditTanggal = {};
  var harian = {};
  var totalLembur = 0;
  var perProyek = {};

  rows.forEach(function (r) {
    if (statusDates[r.status]) setAdd_(statusDates[r.status], r.tanggal);
    totalLembur += r.jamLembur || 0;

    if (r.status === 'Hadir') {
      var kredit = hariKreditAbsensi_(r);
      if (!kreditTanggal[r.tanggal] || kredit > kreditTanggal[r.tanggal]) {
        kreditTanggal[r.tanggal] = kredit;
      }
      harian[r.tanggal] = pilihTipeHarian_(harian[r.tanggal], kredit >= 1 ? 'penuh' : 'setengah');
    } else if (r.status === 'Izin' || r.status === 'Sakit' || r.status === 'Alpha') {
      harian[r.tanggal] = pilihTipeHarian_(harian[r.tanggal], r.status.toLowerCase());
    }

    var pp = perProyek[r.proyekId];
    if (!pp) {
      var proyek = proyekMap[r.proyekId];
      pp = perProyek[r.proyekId] = {
        proyekId: r.proyekId,
        nama: proyek ? proyek.nama : '(proyek tidak ditemukan)',
        pelaksana: proyek ? proyek.pelaksana : '',
        kreditTanggal: {},
        lembur: 0
      };
    }
    if (r.status === 'Hadir') {
      var kp = hariKreditAbsensi_(r);
      if (!pp.kreditTanggal[r.tanggal] || kp > pp.kreditTanggal[r.tanggal]) {
        pp.kreditTanggal[r.tanggal] = kp;
      }
    }
    pp.lembur += r.jamLembur || 0;
  });

  var hadir = setSize_(statusDates.Hadir);
  var izin = setSize_(statusDates.Izin);
  var sakit = setSize_(statusDates.Sakit);
  var alpha = setSize_(statusDates.Alpha);
  var hariPenuh = 0;
  var hariSetengah = 0;
  Object.keys(kreditTanggal).forEach(function (tanggal) {
    if (kreditTanggal[tanggal] >= 1) hariPenuh++;
    else hariSetengah++;
  });
  var hariKerja = round2_(hariPenuh + hariSetengah * 0.5);
  var tarif = tarifLemburUntuk_(karyawan);
  var upahHarian = Number(karyawan.upahHarian) || 0;
  var upahKotor = Math.round(hariKerja * upahHarian + totalLembur * tarif);

  var autoPotongan = Math.round((potCtx && potCtx.saldoBon[karyawan.uid]) || 0);
  var override = potCtx ? potCtx.manual[karyawan.uid] : null;
  var potonganBon = override ? override.jumlah : autoPotongan;
  var upahBersih = upahKotor - potonganBon;

  var breakdown = Object.keys(perProyek).map(function (id) {
    var pp = perProyek[id];
    var penuh = 0;
    var setengah = 0;
    Object.keys(pp.kreditTanggal).forEach(function (t) {
      if (pp.kreditTanggal[t] >= 1) penuh++;
      else setengah++;
    });
    return {
      proyekId: pp.proyekId,
      nama: pp.nama,
      pelaksana: pp.pelaksana,
      hariHadir: round2_(penuh + setengah * 0.5),
      hariPenuh: penuh,
      hariSetengah: setengah,
      totalLembur: round2_(pp.lembur)
    };
  }).filter(function (pp) { return pp.hariHadir > 0 || pp.totalLembur > 0; });

  breakdown.sort(function (a, b) {
    if (b.hariHadir !== a.hariHadir) return b.hariHadir - a.hariHadir;
    return a.nama < b.nama ? -1 : 1;
  });

  return {
    uid: karyawan.uid,
    nama: karyawan.nama,
    statusKaryawan: karyawan.status,
    upahHarian: upahHarian,
    hadir: hadir,
    izin: izin,
    sakit: sakit,
    alpha: alpha,
    hariPenuh: hariPenuh,
    hariSetengah: hariSetengah,
    hariKerja: hariKerja,
    harian: harian,
    totalLembur: round2_(totalLembur),
    tarifLembur: tarif,
    upahKotor: upahKotor,
    estimasiUpah: upahKotor,
    saldoBon: autoPotongan,
    potonganBon: potonganBon,
    potonganMode: override ? 'manual' : 'otomatis',
    potonganId: override ? override.id : '',
    potonganKeterangan: override ? override.keterangan : '',
    potonganDiperbaruiPada: override ? override.diperbaruiPada : '',
    upahBersih: upahBersih,
    perProyek: breakdown
  };
}

/** Rekap satu karyawan untuk halaman detail (satu bulan). */
function rekapKaryawanSatu_(uid, bulan, tahun) {
  var range = monthRange_(bulan, tahun);
  var karyawan = findKaryawan_(uid);
  if (!karyawan) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');
  var proyekMap = indexBy_(cachedProyekList_(), 'idProyek');
  var rows = readAbsensiRows_().filter(function (r) {
    return r.uid === uid && r.tanggal >= range.dari && r.tanggal <= range.sampai;
  });
  var agg = aggregateKaryawan_(karyawan, rows, proyekMap, potonganContext_(range.dari, range.sampai));
  agg.periode = { bulan: bulan, tahun: tahun, dari: range.dari, sampai: range.sampai };
  agg.tarifInfo = tarifInfo_();
  return agg;
}

/**
 * Rekap upah untuk rentang tanggal bebas (default 28 hari terakhir bila kosong).
 * payload: {dari, sampai, uid?, proyekId?, pelaksana?}
 * Kompatibel dengan payload lama {bulan, tahun}.
 */
function rekapBulanan_(payload) {
  var dari;
  var sampai;

  if (payload.dari || payload.sampai) {
    dari = requireDateKey_(payload.dari || payload.sampai, 'Tanggal awal');
    sampai = requireDateKey_(payload.sampai || payload.dari, 'Tanggal akhir');
  } else if (payload.bulan || payload.tahun) {
    var bulan = parseInt(payload.bulan, 10);
    var tahun = parseInt(payload.tahun, 10);
    if (!(bulan >= 1 && bulan <= 12)) throw appError_('VALIDASI', 'Bulan tidak valid.');
    if (!(tahun >= 2000 && tahun <= 2100)) throw appError_('VALIDASI', 'Tahun tidak valid.');
    var range = monthRange_(bulan, tahun);
    dari = range.dari;
    sampai = range.sampai;
  } else {
    sampai = todayKey_();
    dari = tambahHari_(sampai, -27);
  }

  if (dari > sampai) throw appError_('VALIDASI', 'Tanggal awal harus sebelum tanggal akhir.');
  var jumlahHari = jumlahHariRentang_(dari, sampai);
  if (jumlahHari > 62) throw appError_('VALIDASI', 'Periode rekap maksimal 62 hari (sekitar 2 bulan).');

  var uid = trim_(payload.uid).toUpperCase();
  var proyekId = trim_(payload.proyekId).toUpperCase();
  var pelaksana = trim_(payload.pelaksana);
  if (pelaksana) requireEnum_(pelaksana, PELAKSANA_LIST_, 'Pelaksana');

  var proyekList = cachedProyekList_();
  var proyekMap = indexBy_(proyekList, 'idProyek');
  var karyawanList = cachedKaryawanList_();
  var rows = readAbsensiRows_().filter(function (r) {
    if (r.tanggal < dari || r.tanggal > sampai) return false;
    if (uid && r.uid !== uid) return false;
    if (proyekId && r.proyekId !== proyekId) return false;
    if (pelaksana) {
      var p = proyekMap[r.proyekId];
      if (!p || p.pelaksana !== pelaksana) return false;
    }
    return true;
  });

  var perUid = {};
  rows.forEach(function (r) {
    if (!perUid[r.uid]) perUid[r.uid] = [];
    perUid[r.uid].push(r);
  });

  var potCtx = potonganContext_(dari, sampai);
  var items = [];
  karyawanList.forEach(function (k) {
    if (uid && k.uid !== uid) return;
    if (!uid && (proyekId || pelaksana) && !perUid[k.uid]) return;
    if (!uid && !proyekId && !pelaksana && k.status !== 'Aktif' && !perUid[k.uid]) return;
    items.push(aggregateKaryawan_(k, perUid[k.uid] || [], proyekMap, potCtx));
  });

  if (uid && !items.length) {
    var single = findKaryawan_(uid);
    if (single) items.push(aggregateKaryawan_(single, [], proyekMap, potCtx));
  }

  var totals = {
    hadir: 0, izin: 0, sakit: 0, alpha: 0,
    hariPenuh: 0, hariSetengah: 0, hariKerja: 0,
    totalLembur: 0, upahKotor: 0, estimasiUpah: 0,
    saldoBon: 0, potonganBon: 0, upahBersih: 0
  };
  items.forEach(function (it) {
    totals.hadir += it.hadir;
    totals.izin += it.izin;
    totals.sakit += it.sakit;
    totals.alpha += it.alpha;
    totals.hariPenuh += it.hariPenuh;
    totals.hariSetengah += it.hariSetengah;
    totals.hariKerja += it.hariKerja;
    totals.totalLembur += it.totalLembur;
    totals.upahKotor += it.upahKotor;
    totals.estimasiUpah += it.upahKotor;
    totals.saldoBon += it.saldoBon;
    totals.potonganBon += it.potonganBon;
    totals.upahBersih += it.upahBersih;
  });
  totals.totalLembur = round2_(totals.totalLembur);
  totals.hariKerja = round2_(totals.hariKerja);

  return {
    items: items,
    totals: totals,
    periode: { dari: dari, sampai: sampai, jumlahHari: jumlahHari },
    tanggalList: dateRangeList_(dari, sampai),
    filter: { uid: uid, proyekId: proyekId, pelaksana: pelaksana },
    tarifInfo: tarifInfo_(),
    pelaksanaList: PELAKSANA_LIST_.slice(),
    proyekList: proyekList.map(function (p) {
      return { idProyek: p.idProyek, nama: p.nama, pelaksana: p.pelaksana, status: p.status };
    })
  };
}

function rekapProyek_(payload) {
  var proyekId = requireProyekId_(payload.proyekId);
  var proyek = findProyek_(proyekId);
  if (!proyek) throw appError_('NOT_FOUND', 'Proyek tidak ditemukan.');

  var parts = todayParts_();
  var range = monthRange_(parts.bulan, parts.tahun);
  var dari = payload.dari ? requireDateKey_(payload.dari, 'Tanggal awal') : range.dari;
  var sampai = payload.sampai ? requireDateKey_(payload.sampai, 'Tanggal akhir') : range.sampai;
  if (dari > sampai) throw appError_('VALIDASI', 'Tanggal awal harus sebelum tanggal akhir.');
  if (jumlahHariRentang_(dari, sampai) > 62) {
    throw appError_('VALIDASI', 'Periode rekap maksimal 62 hari (sekitar 2 bulan).');
  }

  var proyekMap = indexBy_(cachedProyekList_(), 'idProyek');
  var karyawanList = cachedKaryawanList_();
  var karyawanMap = indexBy_(karyawanList, 'uid');
  var rows = readAbsensiRows_().filter(function (r) {
    return r.proyekId === proyekId && r.tanggal >= dari && r.tanggal <= sampai;
  });

  var perUid = {};
  rows.forEach(function (r) {
    if (!perUid[r.uid]) perUid[r.uid] = [];
    perUid[r.uid].push(r);
  });

  var items = [];
  Object.keys(perUid).forEach(function (uid) {
    var k = karyawanMap[uid];
    if (!k) k = { uid: uid, nama: uid, upahHarian: 0, status: 'Nonaktif' };
    var agg = aggregateKaryawan_(k, perUid[uid], proyekMap);
    items.push({
      uid: agg.uid,
      nama: agg.nama,
      statusKaryawan: agg.statusKaryawan,
      upahHarian: agg.upahHarian,
      hariHadir: agg.hariKerja,
      hariPenuh: agg.hariPenuh,
      hariSetengah: agg.hariSetengah,
      totalLembur: agg.totalLembur,
      tarifLembur: agg.tarifLembur,
      estimasiUpah: agg.estimasiUpah
    });
  });

  items.sort(function (a, b) {
    var an = a.nama.toLowerCase(), bn = b.nama.toLowerCase();
    return an < bn ? -1 : (an > bn ? 1 : 0);
  });

  var totals = { hariHadir: 0, hariPenuh: 0, hariSetengah: 0, totalLembur: 0, estimasiUpah: 0 };
  items.forEach(function (it) {
    totals.hariHadir += it.hariHadir;
    totals.hariPenuh += it.hariPenuh;
    totals.hariSetengah += it.hariSetengah;
    totals.totalLembur += it.totalLembur;
    totals.estimasiUpah += it.estimasiUpah;
  });
  totals.hariHadir = round2_(totals.hariHadir);
  totals.totalLembur = round2_(totals.totalLembur);

  return {
    proyek: {
      idProyek: proyek.idProyek,
      nama: proyek.nama,
      lokasi: proyek.lokasi,
      pelaksana: proyek.pelaksana,
      status: proyek.status
    },
    items: items,
    totals: totals,
    periode: { dari: dari, sampai: sampai },
    tarifInfo: tarifInfo_()
  };
}

function dashboardSummary_() {
  var today = todayKey_();
  var monthKey = today.slice(0, 7);
  var karyawan = readKaryawanRows_();
  var proyek = cachedProyekList_();
  var absensi = readAbsensiRows_();

  var hadirHariIni = {};
  var totalLembur = 0;
  absensi.forEach(function (r) {
    if (r.tanggal === today && r.status === 'Hadir') hadirHariIni[r.uid] = true;
    if (r.tanggal.slice(0, 7) === monthKey) totalLembur += r.jamLembur || 0;
  });

  var saldo = hitungSaldoBon_();
  var gantungan = hitungSaldoGantungan_();
  var aktif = karyawan.filter(function (k) { return k.status === 'Aktif'; }).length;

  var perPelaksana = PELAKSANA_LIST_.map(function (namaPelaksana) {
    var milik = proyek.filter(function (p) { return p.pelaksana === namaPelaksana; });
    return {
      pelaksana: namaPelaksana,
      total: milik.length,
      aktif: milik.filter(function (p) { return p.status === 'Aktif'; }).length
    };
  });

  return {
    tanggal: today,
    karyawanAktif: aktif,
    karyawanTotal: karyawan.length,
    hadirHariIni: Object.keys(hadirHariIni).length,
    proyekAktif: proyek.filter(function (p) { return p.status === 'Aktif'; }).length,
    proyekTotal: proyek.length,
    proyekPerPelaksana: perPelaksana,
    totalLemburBulanIni: round2_(totalLembur),
    totalSaldoBon: saldo.total,
    jumlahKaryawanSaldoBon: saldo.jumlahKaryawan,
    totalSaldoGantungan: gantungan.total,
    totalHariGantungan: gantungan.totalHari,
    jumlahKaryawanGantungan: gantungan.jumlahKaryawan
  };
}
