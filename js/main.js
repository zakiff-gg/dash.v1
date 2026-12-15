/**
 * main.js — bootstrap aplikasi: login, sidebar, header, router.
 */
import { APP_CONFIG } from './config.js';
import { MENU } from './menu.js';
import { icon } from './icons.js';
import { login, logout, isLoggedIn, getUser, clearSession, getSession } from './auth.js';
import { initRouter, renderRoute, refreshRoute } from './router.js';
import { toast, confirmDialog, setBusy } from './ui.js';
import { escapeHtml, initials } from './utils.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

let authExpiredToastShown = false;
let offlinePrimed = false;
let queuedToastAt = 0;

async function primeOffline() {
  if (offlinePrimed) return;
  try {
    const [{ initOffline }, { initSyncUi }] = await Promise.all([
      import('./offline.js'),
      import('./sync-ui.js')
    ]);
    await initOffline();
    initSyncUi();
    offlinePrimed = true;
  } catch (err) {
    console.warn('Mode offline tidak siap:', err);
  }
}

function setVersionLabels() {
  $$('[data-version]').forEach((el) => {
    el.textContent = `v${APP_CONFIG.APP_VERSION}`;
  });
}

/**
 * Cache app shell lewat service worker agar dashboard tetap bisa dibuka saat offline.
 * Hanya berjalan di HTTPS atau localhost (syarat service worker).
 */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const host = location.hostname;
  const secure = location.protocol === 'https:' || host === 'localhost' || host === '127.0.0.1';
  if (!secure) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(new URL('../sw.js', import.meta.url))
      .catch((err) => console.warn('Service worker tidak aktif:', err));
  });
}

function renderSidebar() {
  const nav = $('#sidebar-nav');
  if (!nav) return;

  nav.innerHTML = MENU.map((item) => {
    if (item.children) {
      return `<div class="nav-group" data-group-wrap="${item.id}">
        <button type="button" class="nav-link nav-group__toggle" data-group="${item.id}" aria-expanded="false">
          ${icon(item.icon)}<span>${escapeHtml(item.label)}</span>${icon('chevron-down', 16, 'nav-chevron')}
        </button>
        <div class="nav-sub">
          ${item.children.map((child) => `<a class="nav-link" href="#/${child.id}" data-nav="${child.id}">${icon(child.icon, 16)}<span>${escapeHtml(child.label)}</span></a>`).join('')}
        </div>
      </div>`;
    }
    return `<a class="nav-link" href="#/${item.id}" data-nav="${item.id}">${icon(item.icon)}<span>${escapeHtml(item.label)}</span></a>`;
  }).join('');

  nav.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-group]');
    if (toggle) {
      const group = toggle.closest('.nav-group');
      const isOpen = group.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(isOpen));
      return;
    }
    if (event.target.closest('a.nav-link')) closeSidebarMobile();
  });
}

function setActiveNav(id) {
  $$('#sidebar-nav [data-nav]').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === id);
  });
  $$('#sidebar-nav .nav-group').forEach((group) => {
    const hasActive = !!group.querySelector('[data-nav].active');
    group.classList.toggle('open', hasActive);
    const toggle = group.querySelector('[data-group]');
    if (toggle) toggle.setAttribute('aria-expanded', String(hasActive));
  });
}

function setUserUi() {
  const user = getUser() || { username: 'Admin', role: 'admin' };
  const nameEl = $('#user-name');
  const roleEl = $('#user-role');
  const avatarEl = $('#user-avatar');
  if (nameEl) nameEl.textContent = user.username;
  if (roleEl) roleEl.textContent = user.role || 'admin';
  if (avatarEl) avatarEl.textContent = initials(user.username);
}

function showLogin() {
  $('#boot').hidden = true;
  $('#app-view').hidden = true;
  $('#login-view').hidden = false;
  document.body.classList.remove('sidebar-open');
  document.title = `Masuk · ${APP_CONFIG.APP_NAME}`;
  const form = $('#login-form');
  if (form) {
    form.username.value = form.username.value || '';
    setTimeout(() => form.username.focus(), 60);
  }
}

function showApp() {
  $('#boot').hidden = true;
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  const loginError = $('#login-error');
  if (loginError) loginError.hidden = true;
  setUserUi();
  authExpiredToastShown = false;
  initRouter();
}

function closeSidebarMobile() {
  document.body.classList.remove('sidebar-open');
}

function wireSidebar() {
  $('#menu-toggle').addEventListener('click', () => {
    document.body.classList.toggle('sidebar-open');
  });
  $('#sidebar-backdrop').addEventListener('click', closeSidebarMobile);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSidebarMobile();
  });
  window.addEventListener('route:changed', (event) => {
    setActiveNav(event.detail.id);
  });
}

function wireLogin() {
  const form = $('#login-form');
  const errorBox = $('#login-error');
  const submit = $('#login-submit');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const username = form.username.value.trim();
    const password = form.password.value;

    errorBox.hidden = true;
    if (!username || !password) {
      errorBox.textContent = 'Username dan password wajib diisi.';
      errorBox.hidden = false;
      return;
    }

    setBusy(submit, true, 'Masuk…');
    try {
      const session = await login(username, password);
      form.reset();
      await primeOffline();
      toast(`Selamat datang, ${session.user.username}.`, 'success');
      showApp();
    } catch (err) {
      errorBox.textContent = err.message || 'Gagal masuk.';
      errorBox.hidden = false;
    } finally {
      setBusy(submit, false);
    }
  });
}

function wireLogout() {
  $('#logout-btn').addEventListener('click', async () => {
    const confirmed = await confirmDialog({
      title: 'Keluar dari dashboard?',
      message: 'Sesi login akan diakhiri dan Anda kembali ke halaman masuk.',
      confirmText: 'Ya, keluar',
      danger: false
    });
    if (!confirmed) return;
    await logout();
    showLogin();
    toast('Anda telah keluar.', 'info');
  });
}

function wireSessionEvents() {
  window.addEventListener('auth:expired', () => {
    clearSession();
    if (authExpiredToastShown) return;
    authExpiredToastShown = true;
    toast('Sesi berakhir. Silakan login kembali.', 'warning', 5000);
    showLogin();
  });

  window.addEventListener('auth:login-required', () => {
    if (!isLoggedIn()) showLogin();
  });

  window.addEventListener('offline:queued', () => {
    const now = Date.now();
    if (now - queuedToastAt < 2000) return;
    queuedToastAt = now;
    toast('Tersimpan di perangkat. Perubahan akan disinkronkan saat online.', 'info', 4500);
  });

  window.addEventListener('sync:complete', (event) => {
    if (!event.detail || !event.detail.manual) return;
    if (document.querySelector('.modal-overlay')) return;
    refreshRoute();
  });
}

function boot() {
  setVersionLabels();
  renderSidebar();
  wireSidebar();
  wireLogin();
  wireLogout();
  wireSessionEvents();
  registerServiceWorker();

  const session = getSession();
  if (session) {
    primeOffline().then(() => showApp());
  } else {
    showLogin();
  }

  // Cek sesi ke backend tanpa memblokir render.
  if (session) {
    import('./api.js').then(({ api }) => api('auth.me')).then((data) => {
      if (!data || !data.user) {
        clearSession();
        showLogin();
      }
    }).catch(() => { /* offline / sesi invalid ditangani interceptor */ });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
