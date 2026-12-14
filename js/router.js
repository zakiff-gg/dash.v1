/**
 * router.js — hash router modular.
 * Route = id menu di registry. Modul diimpor dinamis dari js/modules/<module>.js.
 * Modul mengekspor render(container, ctx) dan boleh mengembalikan fungsi cleanup.
 */
import { APP_CONFIG } from './config.js';
import { findRoute, menuLabel } from './menu.js';
import { isLoggedIn } from './auth.js';
import { errorPanel } from './ui.js';

let initialized = false;
let cleanup = null;
let renderSeq = 0;

export function parseHash() {
  const raw = String(location.hash || '').replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const id = segments[0] ? decodeURIComponent(segments[0]) : 'dashboard';
  const param = segments[1] ? decodeURIComponent(segments[1]) : '';
  const query = {};
  new URLSearchParams(queryPart || '').forEach((value, key) => { query[key] = value; });
  return { id, param, query };
}

export function navigate(path) {
  const target = path.startsWith('#') ? path : `#/${String(path).replace(/^\/?/, '')}`;
  if (location.hash === target) {
    renderRoute();
  } else {
    location.hash = target;
  }
}

export async function renderRoute() {
  const seq = ++renderSeq;

  if (!isLoggedIn()) {
    window.dispatchEvent(new CustomEvent('auth:login-required'));
    return;
  }

  const parsed = parseHash();
  let route = findRoute(parsed.id);

  if (!route) {
    history.replaceState(null, '', '#/dashboard');
    route = findRoute('dashboard');
  }

  const content = document.getElementById('content');
  if (!content) return;

  if (typeof cleanup === 'function') {
    try { cleanup(); } catch (e) { console.warn('cleanup modul gagal', e); }
  }
  cleanup = null;

  content.innerHTML = '';
  document.getElementById('page-title').textContent = route.label;
  document.title = `${route.label} · ${APP_CONFIG.APP_NAME}`;
  window.dispatchEvent(new CustomEvent('route:changed', { detail: { id: route.id } }));
  window.scrollTo({ top: 0, behavior: 'auto' });

  try {
    const module = await import(`./modules/${route.module}.js`);
    if (seq !== renderSeq) return;
    const result = await module.render(content, {
      param: parsed.param,
      query: parsed.query,
      route,
      navigate,
      setTitle(title) {
        document.getElementById('page-title').textContent = title || route.label;
      }
    });
    if (seq !== renderSeq) return;
    if (typeof result === 'function') cleanup = result;
    else if (result && typeof result.destroy === 'function') cleanup = () => result.destroy();
  } catch (err) {
    if (seq !== renderSeq) return;
    console.error(err);
    content.innerHTML = errorPanel(err.message || 'Modul gagal dimuat.');
  }
}

export function initRouter() {
  if (!initialized) {
    window.addEventListener('hashchange', renderRoute);
    initialized = true;
  }
  if (!location.hash || !findRoute(parseHash().id)) {
    history.replaceState(null, '', '#/dashboard');
  }
  return renderRoute();
}

export function refreshRoute() {
  return renderRoute();
}

export function pageTitle() {
  return menuLabel(parseHash().id);
}
