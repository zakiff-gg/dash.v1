/**
 * sync.gs — unduhan snapshot lengkap untuk mode offline frontend.
 *
 * Frontend memanggil action ini saat login pertama, saat tombol Sinkron ditekan,
 * dan secara berkala di latar belakang. Semua data dikirim sekali agar aplikasi
 * bisa dibuka tanpa internet. Penulisan offline diantrekan di browser lalu
 * dikirim ulang saat online.
 */

function syncExport_() {
  var absensi = readAbsensiRows_().map(function (r) {
    return {
      id: r.id,
      uid: r.uid,
      tanggal: r.tanggal,
      proyekId: r.proyekId,
      jamMasuk: r.jamMasuk,
      jamPulang: r.jamPulang,
      status: r.status,
      jamLembur: r.jamLembur,
      hariKredit: r.hariKredit,
      keterangan: r.keterangan
    };
  });

  var bon = readBonRows_().map(function (b) {
    return {
      id: b.id,
      uid: b.uid,
      tanggal: b.tanggal,
      jumlah: b.jumlah,
      keterangan: b.keterangan,
      jenis: b.jenis,
      dibuatPada: b.dibuatPada
    };
  });

  var gantungan = readGantunganRows_().map(function (g) {
    return {
      id: g.id,
      uid: g.uid,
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
    exportedAt: new Date().toISOString(),
    appVersion: getAppVersion_(),
    karyawan: readKaryawanRows_(),
    proyek: cachedProyekList_(),
    absensi: absensi,
    bon: bon,
    gantungan: gantungan,
    potongan: readPotonganRows_().map(function (p) {
      return {
        id: p.id,
        uid: p.uid,
        dari: p.dari,
        sampai: p.sampai,
        jumlah: p.jumlah,
        keterangan: p.keterangan,
        diperbaruiPada: p.diperbaruiPada
      };
    }),
    pelaksanaList: PELAKSANA_LIST_.slice(),
    tarifInfo: tarifInfo_(),
    counts: {
      karyawan: readKaryawanRows_().length,
      proyek: cachedProyekList_().length,
      absensi: absensi.length,
      bon: bon.length,
      gantungan: gantungan.length,
      potongan: readPotonganRows_().length
    }
  };
}
