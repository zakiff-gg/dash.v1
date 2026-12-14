/**
 * ui.js — komponen kecil: toast, modal, konfirmasi, loading, pagination, badge.
 */
import { icon } from './icons.js';
import { escapeHtml, clamp } from './utils.js';

export function toast(message, type = 'success', timeout = 3800) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const iconName = type === 'error' ? 'alert-triangle'
    : type === 'warning' ? 'alert-triangle'
    : type === 'info' ? 'info'
    : 'check-circle';
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.innerHTML = `${icon(iconName, 18)}<span>${escapeHtml(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .2s ease';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, timeout);
}

export function setLoading(container, text = 'Memuat data…') {
  if (!container) return;
  container.innerHTML = `<div class="loading-block"><span class="spinner spinner--lg"></span><p>${escapeHtml(text)}</p></div>`;
}

export function setBusy(button, busy, busyText = 'Menyimpan…') {
  if (!button) return;
  if (busy) {
    if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.classList.add('is-busy');
    button.innerHTML = `<span class="spinner"></span><span>${escapeHtml(busyText)}</span>`;
  } else {
    button.disabled = false;
    button.classList.remove('is-busy');
    if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
  }
}

export function badge(status) {
  const map = {
    Aktif: 'success',
    Hadir: 'success',
    Pelunasan: 'success',
    Nonaktif: 'muted',
    Selesai: 'muted',
    Pembatalan: 'muted',
    Izin: 'warning',
    Bon: 'warning',
    Gantungan: 'warning',
    Pelepasan: 'success',
    Sakit: 'info',
    Alpha: 'danger',
    'Belum absen': 'danger'
  };
  return `<span class="badge badge--${map[status] || 'muted'}">${escapeHtml(status)}</span>`;
}

export function emptyState(title, description = '', iconName = 'folder') {
  return `<div class="empty-state">
    <div class="empty-state__icon">${icon(iconName, 24)}</div>
    <strong>${escapeHtml(title)}</strong>
    ${description ? `<p>${escapeHtml(description)}</p>` : ''}
  </div>`;
}

export function errorPanel(message) {
  return `<div class="error-panel">
    ${icon('alert-triangle', 22)}
    <strong>Terjadi kesalahan</strong>
    <span>${escapeHtml(message || 'Silakan coba lagi.')}</span>
    <button type="button" class="btn btn--secondary btn--sm" onclick="location.reload()">Muat ulang</button>
  </div>`;
}

/**
 * Modal generik. Mengembalikan { root, close }.
 */
export function openModal(options = {}) {
  const {
    title = '',
    subtitle = '',
    body = '',
    footer = '',
    size = '',
    onMount = null,
    onClose = null
  } = options;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal ${size ? 'modal--' + size : ''}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal__head">
        <div>
          <h2>${escapeHtml(title)}</h2>
          ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn" data-modal-close aria-label="Tutup">${icon('x', 20)}</button>
      </div>
      <div class="modal__body">${body}</div>
      ${footer ? `<div class="modal__foot">${footer}</div>` : ''}
    </div>`;

  document.getElementById('modal-root').appendChild(overlay);
  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (typeof onClose === 'function') onClose();
  }

  function onKey(event) {
    if (event.key === 'Escape') close();
  }

  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
    const trigger = event.target.closest('[data-modal-close]');
    if (trigger) close();
  });

  if (typeof onMount === 'function') onMount(overlay, close);

  requestAnimationFrame(() => {
    const target = overlay.querySelector('input:not([type="hidden"]):not([disabled]), select, textarea')
      || overlay.querySelector('[data-modal-close]');
    if (target) target.focus();
  });

  return { root: overlay, close };
}

export function confirmDialog(options = {}) {
  const {
    title = 'Konfirmasi',
    message = '',
    confirmText = 'Ya, lanjutkan',
    cancelText = 'Batal',
    danger = false
  } = options;

  return new Promise((resolve) => {
    let settled = false;
    function finish(value) {
      if (settled) return;
      settled = true;
      resolve(value);
    }

    const modal = openModal({
      title,
      size: 'sm',
      body: `<p class="muted" style="line-height:1.65">${escapeHtml(message)}</p>`,
      footer: `<button type="button" class="btn btn--secondary" data-modal-close>${escapeHtml(cancelText)}</button>
        <button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" id="confirm-ok">${escapeHtml(confirmText)}</button>`,
      onMount(root, close) {
        root.querySelector('#confirm-ok').addEventListener('click', () => {
          finish(true);
          close();
        });
      },
      onClose() {
        finish(false);
      }
    });

    return modal;
  });
}

export function renderPager(container, options) {
  if (!container) return;
  const total = Number(options.total) || 0;
  const pageSize = Number(options.pageSize) || 10;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = clamp(Number(options.page) || 1, 1, totalPages);
  const start = total === 0 ? 0 : (current - 1) * pageSize + 1;
  const end = Math.min(total, current * pageSize);

  const from = Math.max(1, current - 2);
  const to = Math.min(totalPages, from + 4);
  const pages = [];
  for (let i = from; i <= to; i++) pages.push(i);

  container.innerHTML = `<div class="pagination">
    <span class="pagination__info">Menampilkan ${start}–${end} dari ${total} data</span>
    <div class="pagination__pages">
      <button type="button" class="page-btn" data-page="${current - 1}" ${current === 1 ? 'disabled' : ''} aria-label="Halaman sebelumnya">${icon('chevron-left', 16)}</button>
      ${pages.map((p) => `<button type="button" class="page-btn ${p === current ? 'active' : ''}" data-page="${p}">${p}</button>`).join('')}
      <button type="button" class="page-btn" data-page="${current + 1}" ${current === totalPages ? 'disabled' : ''} aria-label="Halaman berikutnya">${icon('chevron-right', 16)}</button>
    </div>
  </div>`;

  container.querySelectorAll('[data-page]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.dataset.page);
      if (target >= 1 && target <= totalPages && target !== current) options.onChange(target);
    });
  });
}

export function clearFieldErrors(scope) {
  if (!scope) return;
  scope.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
  scope.querySelectorAll('.field-error').forEach((el) => el.remove());
}

export function applyFieldErrors(scope, fields) {
  if (!scope || !fields) return;
  clearFieldErrors(scope);
  Object.entries(fields).forEach(([name, message]) => {
    let input = scope.querySelector(`[name="${name}"]`);
    if (!input) {
      const map = { nama: 'nama', nik: 'nik', noHp: 'noHp', upahHarian: 'upahHarian', lokasi: 'lokasi' };
      if (map[name]) input = scope.querySelector(`[name="${map[name]}"]`);
    }
    if (!input) return;
    input.classList.add('is-invalid');
    const holder = input.closest('.field') || input.parentElement;
    const err = document.createElement('span');
    err.className = 'field-error';
    err.textContent = message;
    holder.appendChild(err);
  });
}

export function showFormAlert(scope, message) {
  if (!scope) return;
  let alert = scope.querySelector('.form-alert');
  if (!alert) {
    alert = document.createElement('div');
    alert.className = 'form-alert';
    const body = scope.querySelector('.modal__body') || scope;
    body.prepend(alert);
  }
  alert.hidden = !message;
  alert.textContent = message || '';
}
