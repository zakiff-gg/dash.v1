/**
 * cache.gs — cache daftar yang jarang berubah (karyawan, proyek).
 * Invalidasi dilakukan dengan menaikkan versi di Script Properties.
 */

function cacheVersionKey_(entity) {
  return 'CACHEVER_' + entity;
}

function cacheVersion_(entity) {
  var v = PropertiesService.getScriptProperties().getProperty(cacheVersionKey_(entity));
  return v || '1';
}

function invalidateCache_(entity) {
  var next = String(Number(cacheVersion_(entity)) + 1);
  PropertiesService.getScriptProperties().setProperty(cacheVersionKey_(entity), next);
}

function cachedJson_(entity, producer) {
  var cache = CacheService.getScriptCache();
  var key = entity + '_v' + cacheVersion_(entity);
  var raw = cache.get(key);
  if (raw) {
    try { return JSON.parse(raw); } catch (e) { /* cache rusak, bangun ulang */ }
  }
  var value = producer();
  try {
    var json = JSON.stringify(value);
    // Batas aman nilai CacheService adalah 100 KB.
    if (json.length < 90000) cache.put(key, json, CONFIG.CACHE_TTL_SECONDS);
  } catch (e) {
    console.warn('Gagal menyimpan cache ' + entity + ': ' + e.message);
  }
  return value;
}
