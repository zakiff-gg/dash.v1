/**
 * modules/proyek.js — master proyek (sub-menu Absensi).
 */
import { api } from '../api.js';
import { setLoading, errorPanel, emptyState, badge, openModal, confirmDialog, setBusy, renderPager, applyFieldErrors, clearFieldErrors, showFormAlert, toast } from '../ui.js';
import { icon } from '../icons.js';
import { escapeHtml, formatDateId, clamp, debounce } from '../utils.js';
import { APP_CONFIG } from '../config.js';

export async function render(container) {
  setLoading(container, 'Memuat daftar proyek…');

  let all = [];
  let pelaksanaList = [];
  try {
    const data = await api('proyek.list');
    all = data.items || [];
    pelaksanaList = data.pelaksanaList || [];
  } catch (err) {
    container.innerHTML = errorPanel(err.message);
    return;
  }

  const state = { q: '', status: '', pelaksana: '', page: 1 };

  container.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div>
          <h2>Master Proyek</h2>
          <p>Hanya proyek berstatus <strong>Aktif</strong> yang muncul di form input absensi.</p>
        </div>
        <button type="button" class="btn btn--primary" id="p-add">${icon('plus', 16)} Tambah Proyek</button>
      </div>

      <div class="toolbar">
        <div class="toolbar__left">
          <div class="search-box">
            ${icon('search', 17)}
            <input type="search" id="p-search" placeholder="Cari nama / ID proyek…" autocomplete="off">
          </div>
          <select id="p-status" aria-label="Filter status">
            <option value="">Semua status</option>
            <option value="Aktif">Aktif</option>
            <option value="Selesai">Selesai</option>
          </select>
          <select id="p-pelaksana" aria-label="Filter pelaksana">
            <option value="">Semua pelaksana</option>
            ${pelaksanaList.map((pl) => `<option value="${escapeHtml(pl)}">${escapeHtml(pl)}</option>`).join('')}
          </select>
        </div>
      </div>

      <section class="card card--flush">
        <div id="p-table"></div>
        <div id="p-pager"></div>
        <div class="table-note">
          ${icon('shield', 14)} Proyek yang sudah dipakai di data absensi tidak dapat dihapus permanen.
          Gunakan status <strong>Selesai</strong> agar proyek tidak lagi muncul di input baru.
        </div>
      </section>
    </div>`;

  const tableArea = container.querySelector('#p-table');
  const pagerArea = container.querySelector('#p-pager');

  function draw() {
    const q = state.q.toLowerCase();
    let rows = all.filter((p) => {
      if (state.status && p.status !== state.status) return false;
      if (state.pelaksana && p.pelaksana !== state.pelaksana) return false;
      if (q && !(`${p.idProyek} ${p.nama} ${p.lokasi} ${p.pelaksana}`.toLowerCase().includes(q))) return false;
      return true;
    });

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / APP_CONFIG.PAGE_SIZE));
    state.page = clamp(state.page, 1, totalPages);
    const start = (state.page - 1) * APP_CONFIG.PAGE_SIZE;
    const pageRows = rows.slice(start, start + APP_CONFIG.PAGE_SIZE);

    if (!pageRows.length) {
      tableArea.innerHTML = emptyState(
        total === 0 ? 'Belum ada proyek' : 'Tidak ada proyek yang cocok',
        total === 0 ? 'Tambahkan proyek terlebih dahulu agar absensi bisa dicatat per proyek.' : 'Coba ubah kata kunci atau filter status.',
        'briefcase'
      );
      pagerArea.innerHTML = '';
      return;
    }

    tableArea.innerHTML = `<div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Nama Proyek</th>
            <th>Lokasi</th>
            <th>Pelaksana</th>
            <th>Status</th>
            <th>Dibuat</th>
            <th class="text-right">Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${pageRows.map((p) => `
            <tr>
              <td class="mono nowrap">${escapeHtml(p.idProyek)}</td>
              <td><strong>${escapeHtml(p.nama)}</strong></td>
              <td>${escapeHtml(p.lokasi || '-')}</td>
              <td><span class="badge ${p.pelaksana === 'Mandor Khayat' ? 'badge--warning' : 'badge--primary'}">${escapeHtml(p.pelaksana || '-')}</span></td>
              <td>${badge(p.status)}</td>
              <td class="nowrap">${formatDateId(p.dibuatPada)}</td>
              <td>
                <div class="cell-actions">
                  <button type="button" class="btn btn--ghost btn--sm" data-edit="${escapeHtml(p.idProyek)}">${icon('edit', 15)} Edit</button>
                  <button type="button" class="btn btn--ghost btn--sm" data-toggle="${escapeHtml(p.idProyek)}">
                    ${p.status === 'Aktif' ? `${icon('check', 15)} Selesaikan` : `${icon('refresh', 15)} Aktifkan`}
                  </button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;

    renderPager(pagerArea, {
      total,
      page: state.page,
      pageSize: APP_CONFIG.PAGE_SIZE,
      onChange(page) {
        state.page = page;
        draw();
      }
    });

    tableArea.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const proyek = all.find((p) => p.idProyek === btn.dataset.edit);
        if (proyek) openForm(proyek);
      });
    });

    tableArea.querySelectorAll('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => toggleStatus(btn.dataset.toggle));
    });
  }

  async function reload() {
    const data = await api('proyek.list');
    all = data.items || [];
    draw();
  }

  function openForm(proyek) {
    const isEdit = !!proyek;
    const defaultPelaksana = isEdit ? proyek.pelaksana : (pelaksanaList[0] || '');
    const modal = openModal({
      title: isEdit ? 'Edit Proyek' : 'Tambah Proyek',
      subtitle: isEdit ? proyek.idProyek : 'ID proyek dibuat otomatis (PRJ-0001).',
      body: `<form id="p-form" class="form-grid" novalidate>
        <div class="form-alert" hidden></div>
        <label class="field span-2">
          <span>Nama proyek <b class="req">*</b></span>
          <input name="nama" maxlength="100" required placeholder="Contoh: Renovasi Gedung A" value="${escapeHtml(isEdit ? proyek.nama : '')}">
        </label>
        <label class="field span-2">
          <span>Lokasi <b class="req">*</b></span>
          <input name="lokasi" maxlength="200" required placeholder="Contoh: Jl. Sudirman No. 12, Jakarta" value="${escapeHtml(isEdit ? proyek.lokasi : '')}">
        </label>
        <label class="field span-2">
          <span>Pelaksana <b class="req">*</b></span>
          <select name="pelaksana" required>
            ${pelaksanaList.map((pl) => `<option value="${escapeHtml(pl)}"${pl === defaultPelaksana ? ' selected' : ''}>${escapeHtml(pl)}</option>`).join('')}
          </select>
          <span class="hint">Pilih pihak yang mengerjakan proyek. Keduanya masih dalam satu manajemen SSP.</span>
        </label>
      </form>`,
      footer: `<button type="button" class="btn btn--secondary" data-modal-close>Batal</button>
        <button type="submit" form="p-form" class="btn btn--primary" id="p-save">${icon('save', 16)} Simpan</button>`
    });

    const form = modal.root.querySelector('#p-form');
    const save = modal.root.querySelector('#p-save');

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      showFormAlert(modal.root, '');
      clearFieldErrors(modal.root);

      const nama = form.nama.value.trim();
      const lokasi = form.lokasi.value.trim();
      const pelaksana = form.pelaksana.value;
      if (!nama || !lokasi || !pelaksana) {
        const fields = {};
        if (!nama) fields.nama = 'Nama proyek wajib diisi.';
        if (!lokasi) fields.lokasi = 'Lokasi proyek wajib diisi.';
        if (!pelaksana) fields.pelaksana = 'Pelaksana wajib dipilih.';
        applyFieldErrors(modal.root, fields);
        return;
      }

      setBusy(save, true);
      try {
        if (isEdit) {
          await api('proyek.update', { idProyek: proyek.idProyek, nama, lokasi, pelaksana });
          toast('Proyek berhasil diperbarui.', 'success');
        } else {
          const result = await api('proyek.create', { nama, lokasi, pelaksana });
          toast(`Proyek ${result.idProyek} berhasil dibuat.`, 'success');
        }
        modal.close();
        await reload();
      } catch (err) {
        showFormAlert(modal.root, err.message);
        applyFieldErrors(modal.root, err.fields);
      } finally {
        setBusy(save, false);
      }
    });
  }

  async function toggleStatus(idProyek) {
    const proyek = all.find((p) => p.idProyek === idProyek);
    if (!proyek) return;
    const next = proyek.status === 'Aktif' ? 'Selesai' : 'Aktif';
    const confirmed = await confirmDialog({
      title: next === 'Selesai' ? 'Selesaikan proyek?' : 'Aktifkan kembali proyek?',
      message: next === 'Selesai'
        ? `Proyek "${proyek.nama}" tidak akan muncul di form input absensi baru. Data absensi lama tetap tersimpan dan bisa direkap.`
        : `Proyek "${proyek.nama}" akan muncul kembali di form input absensi.`,
      confirmText: next === 'Selesai' ? 'Ya, selesaikan' : 'Ya, aktifkan'
    });
    if (!confirmed) return;

    try {
      await api('proyek.setStatus', { idProyek, status: next });
      toast(`Status proyek diubah menjadi ${next}.`, 'success');
      await reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  container.querySelector('#p-add').addEventListener('click', () => openForm(null));
  container.querySelector('#p-search').addEventListener('input', debounce((event) => {
    state.q = event.target.value.trim();
    state.page = 1;
    draw();
  }, 250));
  container.querySelector('#p-status').addEventListener('change', (event) => {
    state.status = event.target.value;
    state.page = 1;
    draw();
  });
  container.querySelector('#p-pelaksana').addEventListener('change', (event) => {
    state.pelaksana = event.target.value;
    state.page = 1;
    draw();
  });

  draw();
}
