/**
 * router.gs — satu endpoint doGet/doPost, routing berdasarkan parameter "action".
 * Menambah action baru: daftarkan di ROUTES (auth:true jika wajib login).
 */

var ROUTES = {
  'health': { auth: false, handler: health_ },

  'auth.login': { auth: false, handler: authLogin_ },
  'auth.logout': { auth: true, handler: authLogout_ },
  'auth.me': { auth: true, handler: authMe_ },

  'dashboard.summary': { auth: true, handler: dashboardSummary_ },

  'karyawan.list': { auth: true, handler: karyawanList_ },
  'karyawan.get': { auth: true, handler: karyawanGet_ },
  'karyawan.detail': { auth: true, handler: karyawanDetail_ },
  'karyawan.create': { auth: true, handler: karyawanCreate_ },
  'karyawan.update': { auth: true, handler: karyawanUpdate_ },
  'karyawan.setStatus': { auth: true, handler: karyawanSetStatus_ },
  'karyawan.uploadDokumen': { auth: true, handler: karyawanUploadDokumen_ },
  'karyawan.hapusDokumen': { auth: true, handler: karyawanHapusDokumen_ },

  'proyek.list': { auth: true, handler: proyekList_ },
  'proyek.create': { auth: true, handler: proyekCreate_ },
  'proyek.update': { auth: true, handler: proyekUpdate_ },
  'proyek.setStatus': { auth: true, handler: proyekSetStatus_ },

  'absensi.harian': { auth: true, handler: absensiHarian_ },
  'absensi.upsert': { auth: true, handler: absensiUpsert_ },
  'absensi.bulk': { auth: true, handler: absensiBulk_ },
  'absensi.sync': { auth: true, handler: absensiSync_ },

  'absensi.rekap': { auth: true, handler: rekapBulanan_ },
  'absensi.rekapProyek': { auth: true, handler: rekapProyek_ },
  'absensi.potonganSet': { auth: true, handler: potonganSet_ },
  'absensi.potonganReset': { auth: true, handler: potonganReset_ },

  'gantungan.list': { auth: true, handler: gantunganList_ },
  'gantungan.create': { auth: true, handler: gantunganCreate_ },
  'gantungan.saldo': { auth: true, handler: gantunganSaldo_ },

  'sync.export': { auth: true, handler: syncExport_ },

  'bon.list': { auth: true, handler: bonList_ },
  'bon.create': { auth: true, handler: bonCreate_ },
  'bon.saldo': { auth: true, handler: bonSaldo_ }
};

function health_(payload) {
  return {
    status: 'ok',
    app: 'Dashboard SSP',
    version: getAppVersion_(),
    configured: isConfigured_(),
    time: nowIso_()
  };
}

function parseRequestBody_(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  var raw = e.postData.contents;
  if (raw.length > 8 * 1024 * 1024) {
    throw appError_('LIMIT', 'Ukuran permintaan terlalu besar.');
  }
  var body;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    throw appError_('VALIDASI', 'Body permintaan harus JSON yang valid.');
  }
  if (!body || typeof body !== 'object') {
    throw appError_('VALIDASI', 'Body permintaan tidak valid.');
  }
  return body;
}

function doPost(e) {
  try {
    var body = parseRequestBody_(e);
    var action = trim_(body.action);
    if (!action) throw appError_('VALIDASI', 'Parameter "action" wajib diisi.');

    var route = ROUTES[action];
    if (!route) throw appError_('NOT_FOUND', 'Action tidak dikenal: ' + action);

    var session = null;
    if (route.auth) session = requireAuth_(body.token);

    var payload = body.payload;
    if (!payload || typeof payload !== 'object') payload = {};

    var data = route.handler(payload, session);
    return ok_(data);
  } catch (err) {
    return errorOut_(err);
  }
}

/**
 * GET hanya untuk cek kesehatan / membuka URL di browser.
 * Semua data sensitif hanya lewat POST + token.
 */
function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var action = trim_(params.action);
    if (!action || action === 'health') return ok_(health_());
    return fail_('NOT_FOUND', 'Gunakan POST dengan body JSON untuk mengakses API.');
  } catch (err) {
    return errorOut_(err);
  }
}
