/**
 * rekap.gs — agregasi absensi: beranda, rekap bulanan, rekap per proyek.
 * Estimasi upah = (hari hadir x upah harian) + (total jam lembur x tarif lembur).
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

function aggregateKaryawan_(karyawan, rows, proyekMap) {
  var statusDates = { Hadir: {}, Izin: {}, Sakit: {}, Alpha: {} };
  var totalLembur = 0;
  var perProyek = {};

  rows.forEach(function (r) {
    if (statusDates[r.status]) setAdd_(statusDates[r.status], r.tanggal);
    totalLembur += r.jamLembur || 0;

    var pp = perProyek[r.proyekId];
    if (!pp) {
      var proyek = proyekMap[r.proyekId];
      pp = perProyek[r.proyekId] = {
        proyekId: r.proyekId,
        nama: proyek ? proyek.nama : '(proyek tidak ditemukan)',
        pelaksana: proyek ? proyek.pelaksana : '',
        hadirDates: {},
        lembur: 0
      };
    }
    if (r.status === 'Hadir') setAdd_(pp.hadirDates, r.tanggal);
    pp.lembur += r.jamLembur || 0;
  });

  var hadir = setSize_(statusDates.Hadir);
  var izin = setSize_(statusDates.Izin);
  var sakit = setSize_(statusDates.Sakit);
  var alpha = setSize_(statusDates.Alpha);
  var tarif = tarifLemburUntuk_(karyawan);
  var estimasiUpah = Math.round(hadir * (Number(karyawan.upahHarian) || 0) + totalLembur * tarif);

  var breakdown = Object.keys(perProyek).map(function (id) {
    var pp = perProyek[id];
    return {
      proyekId: pp.proyekId,
      nama: pp.nama,
      pelaksana: pp.pelaksana,
      hariHadir: setSize_(pp.hadirDates),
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
    upahHarian: Number(karyawan.upahHarian) || 0,
    hadir: hadir,
    izin: izin,
    sakit: sakit,
    alpha: alpha,
    hariKerja: hadir,
    totalLembur: round2_(totalLembur),
    tarifLembur: tarif,
    estimasiUpah: estimasiUpah,
    perProyek: breakdown
  };
}

/** Rekap satu karyawan untuk halaman detail. */
function rekapKaryawanSatu_(uid, bulan, tahun) {
  var range = monthRange_(bulan, tahun);
  var karyawan = findKaryawan_(uid);
  if (!karyawan) throw appError_('NOT_FOUND', 'Karyawan tidak ditemukan.');
  var proyekMap = indexBy_(cachedProyekList_(), 'idProyek');
  var rows = readAbsensiRows_().filter(function (r) {
    return r.uid === uid && r.tanggal >= range.dari && r.tanggal <= range.sampai;
  });
  var agg = aggregateKaryawan_(karyawan, rows, proyekMap);
  agg.periode = { bulan: bulan, tahun: tahun, dari: range.dari, sampai: range.sampai };
  agg.tarifInfo = tarifInfo_();
  return agg;
}

function rekapBulanan_(payload) {
  var bulan = parseInt(payload.bulan, 10);
  var tahun = parseInt(payload.tahun, 10);
  if (!(bulan >= 1 && bulan <= 12)) throw appError_('VALIDASI', 'Bulan tidak valid.');
  if (!(tahun >= 2000 && tahun <= 2100)) throw appError_('VALIDASI', 'Tahun tidak valid.');

  var uid = trim_(payload.uid).toUpperCase();
  var proyekId = trim_(payload.proyekId).toUpperCase();
  var pelaksana = trim_(payload.pelaksana);
  if (pelaksana) requireEnum_(pelaksana, PELAKSANA_LIST_, 'Pelaksana');
  var range = monthRange_(bulan, tahun);

  var proyekList = cachedProyekList_();
  var proyekMap = indexBy_(proyekList, 'idProyek');
  var karyawanList = cachedKaryawanList_();
  var rows = readAbsensiRows_().filter(function (r) {
    if (r.tanggal < range.dari || r.tanggal > range.sampai) return false;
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

  var items = [];
  karyawanList.forEach(function (k) {
    if (uid && k.uid !== uid) return;
    if (!uid && (proyekId || pelaksana) && !perUid[k.uid]) return;      // filter proyek/pelaksana: hanya yang punya data
    if (!uid && !proyekId && !pelaksana && k.status !== 'Aktif' && !perUid[k.uid]) return;
    items.push(aggregateKaryawan_(k, perUid[k.uid] || [], proyekMap));
  });

  if (uid && !items.length) {
    var single = findKaryawan_(uid);
    if (single) items.push(aggregateKaryawan_(single, [], proyekMap));
  }

  var totals = { hadir: 0, izin: 0, sakit: 0, alpha: 0, hariKerja: 0, totalLembur: 0, estimasiUpah: 0 };
  items.forEach(function (it) {
    totals.hadir += it.hadir;
    totals.izin += it.izin;
    totals.sakit += it.sakit;
    totals.alpha += it.alpha;
    totals.hariKerja += it.hariKerja;
    totals.totalLembur += it.totalLembur;
    totals.estimasiUpah += it.estimasiUpah;
  });
  totals.totalLembur = round2_(totals.totalLembur);

  return {
    items: items,
    totals: totals,
    periode: { bulan: bulan, tahun: tahun, dari: range.dari, sampai: range.sampai },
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
      hariHadir: agg.hadir,
      totalLembur: agg.totalLembur,
      tarifLembur: agg.tarifLembur,
      estimasiUpah: agg.estimasiUpah
    });
  });

  items.sort(function (a, b) {
    var an = a.nama.toLowerCase(), bn = b.nama.toLowerCase();
    return an < bn ? -1 : (an > bn ? 1 : 0);
  });

  var totals = { hariHadir: 0, totalLembur: 0, estimasiUpah: 0 };
  items.forEach(function (it) {
    totals.hariHadir += it.hariHadir;
    totals.totalLembur += it.totalLembur;
    totals.estimasiUpah += it.estimasiUpah;
  });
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
