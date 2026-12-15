/**
 * config.js — konfigurasi frontend.
 * Satu-satunya tempat untuk URL API. Jangan taruh rahasia di sini.
 */
export const APP_CONFIG = {
  APP_NAME: 'Dashboard SSP',
  COMPANY_NAME: 'PT Sirla Sirli Puteri',
  APP_VERSION: '1.0',

  // GANTI dengan URL Web App Apps Script yang diakhiri /exec
  API_URL: 'https://script.google.com/macros/s/AKfycbwd-DAQyeH4djOVjnfY8lhG5iWeeKqjXVifJpMAUn9gjKcAwrs_PuvFmYaptE9Lwi9ePw/exec',

  PAGE_SIZE: 10,
  BON_PAGE_SIZE: 20,
  MAX_UPLOAD_MB: 5,
  ALLOWED_UPLOAD_MIME: ['image/jpeg', 'image/png', 'application/pdf'],
  REQUEST_TIMEOUT_MS: 60000,
  UPLOAD_TIMEOUT_MS: 120000
};

export function isApiConfigured() {
  const url = String(APP_CONFIG.API_URL || '').trim();
  return /^http:\/\/localhost:8123\/mock$/.test(url) ||
    (/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/.test(url) && url.indexOf('GANTI_DEPLOYMENT_ID') === -1);
}
