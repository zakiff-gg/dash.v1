/**
 * respond.gs — envelope JSON & penanganan error.
 *
 * Sukses : { ok:true,  data:any,  meta:{ ts, version } }
 * Gagal  : { ok:false, error:{ code, message, fields? }, meta:{ ts, version } }
 */

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function ok_(data, extraMeta) {
  var meta = { ts: nowIso_(), version: getAppVersion_() };
  if (extraMeta) {
    for (var key in extraMeta) {
      if (Object.prototype.hasOwnProperty.call(extraMeta, key)) meta[key] = extraMeta[key];
    }
  }
  return jsonOut_({ ok: true, data: (data === undefined ? null : data), meta: meta });
}

function fail_(code, message, fields) {
  var error = {
    code: code || 'SERVER',
    message: message || 'Terjadi kesalahan pada server.'
  };
  if (fields) error.fields = fields;
  return jsonOut_({
    ok: false,
    error: error,
    meta: { ts: nowIso_(), version: getAppVersion_() }
  });
}

/**
 * Membuat Error dengan kode & detail field.
 * Kode: UNAUTHORIZED | FORBIDDEN | VALIDASI | NOT_FOUND | KONFLIK | LIMIT | SERVER
 */
function appError_(code, message, fields) {
  var err = new Error(message);
  err.code = code || 'SERVER';
  err.fields = fields || null;
  return err;
}

function errorOut_(err) {
  var code = (err && err.code) ? err.code : 'SERVER';
  var message = (err && err.message) ? err.message : 'Terjadi kesalahan pada server.';
  if (code === 'SERVER') {
    console.error(err && err.stack ? err.stack : message);
  }
  return fail_(code, message, err && err.fields ? err.fields : null);
}
