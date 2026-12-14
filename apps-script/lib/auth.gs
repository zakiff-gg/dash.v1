/**
 * auth.gs — login admin, hash password, token sesi.
 * Password TIDAK pernah disimpan plain text: format sel "password hash" = salt$hash.
 */

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] + 256) % 256;
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

function hashPassword_(password, salt) {
  salt = salt || Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  var digest = sha256Hex_(salt + '|' + password);
  for (var i = 0; i < CONFIG.HASH_ITERATIONS; i++) {
    digest = sha256Hex_(digest + '|' + salt);
  }
  return { salt: salt, hash: digest };
}

function readUsers_() {
  var table = readTable_(SHEET_NAMES_.USERS);
  return table.rows.map(function (r) {
    return {
      username: trim_(r.username),
      hash: trim_(r['password hash']),
      role: trim_(r.role) || 'admin'
    };
  });
}

function loginCacheKey_(username) {
  return 'LOGINFAIL_' + username;
}

function checkLoginRate_(username) {
  var raw = CacheService.getScriptCache().get(loginCacheKey_(username));
  var count = raw ? Number(raw) : 0;
  if (count >= CONFIG.MAX_LOGIN_ATTEMPTS) {
    throw appError_('LIMIT', 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.');
  }
}

function registerLoginFail_(username) {
  var cache = CacheService.getScriptCache();
  var key = loginCacheKey_(username);
  var count = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(count), CONFIG.LOGIN_WINDOW_SECONDS);
}

function clearLoginFails_(username) {
  CacheService.getScriptCache().remove(loginCacheKey_(username));
}

function authLogin_(payload) {
  var username = trim_(payload.username).toLowerCase();
  var password = str_(payload.password);
  var fields = {};
  if (!username) fields.username = 'Username wajib diisi.';
  if (!password) fields.password = 'Password wajib diisi.';
  if (fields.username || fields.password) {
    throw appError_('VALIDASI', 'Username dan password wajib diisi.', fields);
  }

  checkLoginRate_(username);
  var users = readUsers_();
  var user = null;
  for (var i = 0; i < users.length; i++) {
    if (users[i].username.toLowerCase() === username) { user = users[i]; break; }
  }
  if (!user) {
    registerLoginFail_(username);
    throw appError_('UNAUTHORIZED', 'Username atau password salah.');
  }

  var parts = user.hash.split('$');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw appError_('UNAUTHORIZED', 'Akun belum dikonfigurasi. Jalankan setupAdmin().');
  }
  var calc = hashPassword_(password, parts[0]).hash;
  if (calc !== parts[1]) {
    registerLoginFail_(username);
    throw appError_('UNAUTHORIZED', 'Username atau password salah.');
  }
  clearLoginFails_(username);

  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var exp = Date.now() + CONFIG.SESSION_TTL_SECONDS * 1000;
  PropertiesService.getScriptProperties().setProperty(
    'SES_' + token,
    JSON.stringify({ u: user.username, r: user.role, exp: exp })
  );
  pruneSessions_();

  return {
    token: token,
    expiresAt: new Date(exp).toISOString(),
    user: { username: user.username, role: user.role },
    lemburRate: getLemburRate_(),
    lemburDivisor: CONFIG.LEMBUR_DIVISOR,
    appVersion: getAppVersion_()
  };
}

function requireAuth_(token) {
  token = trim_(token);
  if (!token) throw appError_('UNAUTHORIZED', 'Sesi tidak ditemukan. Silakan login.');
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty('SES_' + token);
  if (!raw) throw appError_('UNAUTHORIZED', 'Sesi tidak valid atau sudah berakhir. Silakan login ulang.');
  var ses = null;
  try { ses = JSON.parse(raw); } catch (e) { ses = null; }
  if (!ses || !ses.exp || Number(ses.exp) < Date.now()) {
    props.deleteProperty('SES_' + token);
    throw appError_('UNAUTHORIZED', 'Sesi sudah berakhir. Silakan login ulang.');
  }
  return {
    username: ses.u,
    role: ses.r || 'admin',
    token: token,
    exp: Number(ses.exp)
  };
}

function authLogout_(payload, session) {
  PropertiesService.getScriptProperties().deleteProperty('SES_' + session.token);
  return { loggedOut: true };
}

function authMe_(payload, session) {
  return {
    user: { username: session.username, role: session.role },
    expiresAt: new Date(session.exp).toISOString()
  };
}

/** Hapus sesi kedaluwarsa agar Script Properties tidak menumpuk. */
function pruneSessions_() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var now = Date.now();
  var checked = 0;
  for (var key in all) {
    if (!/^SES_/.test(key)) continue;
    checked++;
    if (checked > 300) break;
    var exp = 0;
    try { exp = Number(JSON.parse(all[key]).exp) || 0; } catch (e) { exp = 0; }
    if (!exp || exp < now) props.deleteProperty(key);
  }
}
