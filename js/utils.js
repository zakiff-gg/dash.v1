/**
 * utils.js — format Indonesia, helper DOM, CSV, file.
 */

export const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatNumber(value, decimals = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(n);
}

export function formatRupiah(value) {
  const n = Math.round(Number(value) || 0);
  return 'Rp ' + new Intl.NumberFormat('id-ID').format(n);
}

export function formatDesimal(value) {
  const n = Number(value) || 0;
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);
}

export function formatDateId(key) {
  if (!key) return '-';
  const parts = String(key).slice(0, 10).split('-');
  if (parts.length !== 3) return String(key);
  const d = Number(parts[2]);
  const m = Number(parts[1]);
  if (!(m >= 1 && m <= 12)) return String(key);
  return `${d} ${BULAN[m - 1]} ${parts[0]}`;
}

export function formatDateLongId(key) {
  if (!key) return '-';
  const parts = String(key).slice(0, 10).split('-');
  if (parts.length !== 3) return String(key);
  const m = Number(parts[1]);
  if (!(m >= 1 && m <= 12)) return String(key);
  return `${Number(parts[2])} ${BULAN_PANJANG[m - 1]} ${parts[0]}`;
}

export function formatDateTimeId(iso) {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date).replace(/\./g, ':');
  } catch (e) {
    return String(iso);
  }
}

export function monthLabel(bulan, tahun) {
  return `${BULAN_PANJANG[bulan - 1]} ${tahun}`;
}

export function todayKey() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch (e) {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}

export function currentMonthValue() {
  return todayKey().slice(0, 7);
}

export function parseMonth(value) {
  const [tahun, bulan] = String(value || '').split('-').map(Number);
  if (!bulan || !tahun) {
    const today = todayKey();
    return { bulan: Number(today.slice(5, 7)), tahun: Number(today.slice(0, 4)) };
  }
  return { bulan, tahun };
}

export function monthInputValue(bulan, tahun) {
  return `${tahun}-${String(bulan).padStart(2, '0')}`;
}

export function todayLongId() {
  const key = todayKey();
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return `${HARI[date.getDay()]}, ${d} ${BULAN_PANJANG[m - 1]} ${y}`;
}

export function formatJamRange(masuk, pulang) {
  if (!masuk && !pulang) return '-';
  return `${masuk || '—'} – ${pulang || '—'}`;
}

export function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function initials(name) {
  return String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

export function debounce(fn, wait = 300) {
  let timer = null;
  return function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

export function el(html) {
  const template = document.createElement('template');
  template.innerHTML = String(html).trim();
  return template.content.firstElementChild;
}

export function qs(scope, selector) {
  return (scope || document).querySelector(selector);
}

export function qsa(scope, selector) {
  return Array.from((scope || document).querySelectorAll(selector));
}

export function sum(list, fn) {
  return (list || []).reduce((acc, item) => acc + Number(fn ? fn(item) : item), 0);
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Export CSV (pemisah ";" agar cocok dengan Excel Indonesia, plus BOM UTF-8).
 * rows: array of array.
 */
export function csvDownload(filename, rows) {
  const content = rows.map((row) => row.map((cell) => {
    const s = String(cell === null || cell === undefined ? '' : cell);
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';')).join('\r\n');
  downloadBlob(filename, new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8;' }));
}

export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve({ base64, mime: file.type, name: file.name, size: file.size });
    };
    reader.readAsDataURL(file);
  });
}

export function formatPhone(value) {
  const s = String(value || '').replace(/[^\d+]/g, '');
  if (!s) return '-';
  return s.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3');
}

export function optionHtml(items, selected, placeholder) {
  const head = placeholder ? `<option value="">${escapeHtml(placeholder)}</option>` : '';
  return head + items.map((item) =>
    `<option value="${escapeHtml(item.value)}"${String(item.value) === String(selected) ? ' selected' : ''}>${escapeHtml(item.label)}</option>`
  ).join('');
}
