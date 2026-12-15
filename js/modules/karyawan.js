/**
 * modules/karyawan.js — daftar, form, detail, dan dokumen karyawan.
 */
import { api } from '../api.js';
import {
  setLoading, errorPanel, emptyState, badge, openModal, confirmDialog, setBusy,
  renderPager, applyFieldErrors, clearFieldErrors, showFormAlert, toast
} from '../ui.js';
import { icon } from '../icons.js';
import {
  escapeHtml, initials, formatRupiah, formatDateId, formatDateLongId, formatFileSize,
  formatDesimal, clamp, debounce, readFileAsBase64, monthLabel, todayKey
} from '../utils.js';
import { APP_CONFIG } from '../config.js';

const DOC_META = {
  foto: { label: 'Pas Foto', icon: 'camera' },
  ktp: { label: 'KTP', icon: 'image' },
  mcu: { label: 'MCU', icon: 'file' }
};

function normalizePhone(value) {
  let s = String(value || '').replace(/[^\d+]/g, '');
  if (!s) return '';
  if (s.startsWith('+62')) s = '0' + s.slice(3);
  else if (s.startsWith('62')) s = '0' + s.slice(2);
  else if (!s.startsWith('0')) s = '0' + s;
  return s;
}

export async function render(container, ctx) {
  if (ctx.param) return renderDetail(container, ctx.param, ctx);
  return renderList(container);
}

/* ============================ LIST ============================ */

async function renderList(container) {
  setLoading(container, 'Memuat data karyawan…');

  let all = [];
  try {
    const data = await api('karyawan.list');
    all = data.items || [];
  } catch (err) {
    container.innerHTML = errorPanel(err.message);
    return;
  }

  const state = { q: '', status: '', page: 1 };

  container.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div>
          <h2>Data Karyawan</h2>
          <p>Kelola data karyawan, upah harian, dan dokumen pendukung.</p>
        </div>
        <button type="button" class="btn btn--primary" id="k-add">${icon('plus', 16)} Tambah Karyawan</button>
      </div>

      <div class="toolbar">
        <div class="toolbar__left">
          <div class="search-box">
            ${icon('search', 17)}
            <input type="search" id="k-search" placeholder="Cari nama, UID, no HP, alamat…" autocomplete="off">
          </div>
          <select id="k-status" aria-label="Filter status">
            <option value="">Semua status</option>
            <option value="Aktif">Aktif</option>
            <option value="Nonaktif">Nonaktif</option>
          </select>
        </div>
        <div class="toolbar__right">
          <span class="chip">Total: <strong id="k-count">${all.length}</strong></span>
        </div>
      </div>

      <section class="card card--flush">
        <div id="k-table"></div>
        <div id="k-pager"></div>
        <div class="table-note">
          ${icon('shield', 14)} NIK dan dokumen hanya dapat diakses setelah login.
          Karyawan yang keluar cukup dinonaktifkan — data absensi dan bon lamanya tetap utuh.
        </div>
      </section>
    </div>`;

  const tableArea = container.querySelector('#k-table');
  const pagerArea = container.querySelector('#k-pager');
  const countEl = container.querySelector('#k-count');

  function draw() {
    const q = state.q.toLowerCase();
    const rows = all.filter((k) => {
      if (state.status && k.status !== state.status) return false;
      if (q && !(`${k.nama} ${k.uid} ${k.noHp} ${k.alamat}`.toLowerCase().includes(q))) return false;
      return true;
    });

    const total = rows.length;
    countEl.textContent = String(total);
    const totalPages = Math.max(1, Math.ceil(total / APP_CONFIG.PAGE_SIZE));
    state.page = clamp(state.page, 1, totalPages);
    const start = (state.page - 1) * APP_CONFIG.PAGE_SIZE;
    const pageRows = rows.slice(start, start + APP_CONFIG.PAGE_SIZE);

    if (!pageRows.length) {
      tableArea.innerHTML = emptyState(
        total === 0 ? 'Belum ada karyawan' : 'Tidak ada karyawan yang cocok',
        total === 0 ? 'Tambahkan karyawan untuk mulai mencatat absensi dan bon.' : 'Coba kata kunci atau filter status lain.',
        'users'
      );
      pagerArea.innerHTML = '';
      return;
    }

    tableArea.innerHTML = `<div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>Karyawan</th>
            <th class="num">Upah Harian</th>
            <th>No HP</th>
            <th>Alamat</th>
            <th>Status</th>
            <th class="text-right">Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${pageRows.map((k) => `
            <tr>
              <td>
                <div class="cell-name">
                  <span class="avatar">${escapeHtml(initials(k.nama))}</span>
                  <span>
                    <strong>${escapeHtml(k.nama)}</strong>
                    <small class="mono">${escapeHtml(k.uid)}</small>
                  </span>
                </div>
              </td>
              <td class="num">${formatRupiah(k.upahHarian)}</td>
              <td class="nowrap">${escapeHtml(k.noHp || '-')}</td>
              <td style="max-width:220px"><span class="small muted">${escapeHtml(k.alamat || '-')}</span></td>
              <td>${badge(k.status)}</td>
              <td>
                <div class="cell-actions">
                  <button type="button" class="btn btn--ghost btn--sm" data-edit="${escapeHtml(k.uid)}">${icon('edit', 15)}</button>
                  <a class="btn btn--secondary btn--sm" href="#/karyawan/${encodeURIComponent(k.uid)}">${icon('eye', 15)} Detail</a>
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
        const karyawan = all.find((k) => k.uid === btn.dataset.edit);
        if (karyawan) openKaryawanForm(karyawan, async () => {
          const data = await api('karyawan.list');
          all = data.items || [];
          draw();
        });
      });
    });
  }

  container.querySelector('#k-add').addEventListener('click', () => {
    openKaryawanForm(null, async () => {
      const data = await api('karyawan.list');
      all = data.items || [];
      draw();
    });
  });

  container.querySelector('#k-search').addEventListener('input', debounce((event) => {
    state.q = event.target.value.trim();
    state.page = 1;
    draw();
  }, 250));

  container.querySelector('#k-status').addEventListener('change', (event) => {
    state.status = event.target.value;
    state.page = 1;
    draw();
  });

  draw();
}

/* ============================ FORM ============================ */

function openKaryawanForm(karyawan, onSaved) {
  const isEdit = !!karyawan;
  const modal = openModal({
    title: isEdit ? 'Edit Karyawan' : 'Tambah Karyawan',
    subtitle: isEdit ? `${karyawan.uid} · ${karyawan.nama}` : 'UID dan folder Drive dibuat otomatis setelah disimpan.',
    size: 'lg',
    body: `<form id="k-form" class="form-grid" novalidate>
      <div class="form-alert" hidden></div>
      <label class="field span-2">
        <span>Nama lengkap <b class="req">*</b></span>
        <input name="nama" maxlength="100" required placeholder="Nama sesuai KTP" value="${escapeHtml(isEdit ? karyawan.nama : '')}">
      </label>
      <label class="field">
        <span>Upah harian (Rp)</span>
        <input name="upahHarian" type="number" min="0" step="1000" placeholder="Contoh: 175000 (boleh diisi nanti)" value="${isEdit ? Number(karyawan.upahHarian) || 0 : ''}">
        <span class="hint">Opsional. Dipakai untuk estimasi upah dan tarif lembur default (upah ÷ 10).</span>
      </label>
      <label class="field">
        <span>No HP</span>
        <input name="noHp" type="tel" maxlength="20" placeholder="081234567890 (boleh dikosongkan)" value="${escapeHtml(isEdit ? karyawan.noHp : '')}">
      </label>
      <label class="field">
        <span>NIK</span>
        <input name="nik" inputmode="numeric" maxlength="16" placeholder="16 digit (boleh dikosongkan)" value="${escapeHtml(isEdit ? karyawan.nik : '')}">
      </label>
      <label class="field">
        <span>Status</span>
        <input type="text" value="${escapeHtml(isEdit ? karyawan.status : 'Aktif')}" disabled>
        <span class="hint">Status diubah dari halaman detail.</span>
      </label>
      <label class="field span-2">
        <span>Alamat</span>
        <textarea name="alamat" maxlength="300" placeholder="Alamat domisili">${escapeHtml(isEdit ? karyawan.alamat : '')}</textarea>
      </label>
    </form>`,
    footer: `${isEdit ? '' : `<span class="small muted" style="margin-right:auto">${icon('folder', 14)} Folder Drive &amp; subfolder dibuat otomatis</span>`}
      <button type="button" class="btn btn--secondary" data-modal-close>Batal</button>
      <button type="submit" form="k-form" class="btn btn--primary" id="k-save">${icon('save', 16)} Simpan</button>`
  });

  const form = modal.root.querySelector('#k-form');
  const save = modal.root.querySelector('#k-save');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showFormAlert(modal.root, '');
    clearFieldErrors(modal.root);

    const nama = form.nama.value.trim();
    const upahRaw = form.upahHarian.value.trim();
    const noHp = normalizePhone(form.noHp.value);
    const nik = form.nik.value.replace(/\D/g, '');
    const alamat = form.alamat.value.trim();

    const fields = {};
    if (!nama) fields.nama = 'Nama wajib diisi.';
    if (upahRaw !== '' && Number(upahRaw) < 0) fields.upahHarian = 'Upah harian harus angka minimal 0.';
    if (nik && !/^\d{16}$/.test(nik)) fields.nik = 'NIK harus 16 digit angka.';
    if (noHp && !/^08[1-9][0-9]{7,10}$/.test(noHp)) fields.noHp = 'No HP format Indonesia, contoh 081234567890.';
    if (Object.keys(fields).length) {
      applyFieldErrors(modal.root, fields);
      return;
    }

    setBusy(save, true);
    try {
      if (isEdit) {
        await api('karyawan.update', {
          uid: karyawan.uid, nama, upahHarian: Number(upahRaw), alamat, nik, noHp
        });
        toast('Data karyawan berhasil diperbarui.', 'success');
      } else {
        const result = await api('karyawan.create', {
          nama, upahHarian: Number(upahRaw), alamat, nik, noHp
        });
        toast(`Karyawan ${result.karyawan.uid} berhasil ditambahkan.`, 'success');
      }
      modal.close();
      if (typeof onSaved === 'function') await onSaved();
    } catch (err) {
      showFormAlert(modal.root, err.message);
      if (err.fields) applyFieldErrors(modal.root, err.fields);
    } finally {
      setBusy(save, false);
    }
  });
}

/* ============================ DETAIL ============================ */

function shiftMonth(bulan, tahun, delta) {
  let m = bulan + delta;
  let y = tahun;
  if (m < 1) { m = 12; y -= 1; }
  if (m > 12) { m = 1; y += 1; }
  return { bulan: m, tahun: y };
}

async function renderDetail(container, uid, ctx) {
  const today = todayKey();
  const state = {
    bulan: Number(today.slice(5, 7)),
    tahun: Number(today.slice(0, 4)),
    data: null
  };

  if (ctx.setTitle) ctx.setTitle('Detail Karyawan');

  async function load() {
    setLoading(container, 'Memuat detail karyawan…');
    try {
      state.data = await api('karyawan.detail', { uid, bulan: state.bulan, tahun: state.tahun });
    } catch (err) {
      container.innerHTML = errorPanel(err.message);
      return;
    }
    draw();
  }

  function draw() {
    const { karyawan, dokumen, ringkasan, saldoBon, periode } = state.data;
    const saldoGantungan = state.data.saldoGantungan || { saldoHari: 0, saldoNominal: 0 };
    const proyekRows = (ringkasan.perProyek || []);
    const folderUrl = karyawan.folderId
      ? `https://drive.google.com/drive/folders/${encodeURIComponent(karyawan.folderId)}`
      : '';

    container.innerHTML = `
      <div class="stack">
        <div class="row row--between row--wrap">
          <div class="breadcrumb">
            <a href="#/karyawan">Karyawan</a> ${icon('chevron-right', 14)} <span>${escapeHtml(karyawan.uid)}</span>
          </div>
          <a class="btn btn--secondary btn--sm" href="#/karyawan">${icon('arrow-left', 15)} Kembali ke daftar</a>
        </div>

        <section class="card">
          <div class="profile-head">
            <span class="avatar avatar--lg">${escapeHtml(initials(karyawan.nama))}</span>
            <div class="profile-head__main">
              <div class="profile-head__name">
                <h2>${escapeHtml(karyawan.nama)}</h2>
                ${badge(karyawan.status)}
              </div>
              <span class="small muted mono">${escapeHtml(karyawan.uid)} · bergabung ${formatDateId(karyawan.dibuatPada)}</span>
              <div class="row row--wrap" style="margin-top:4px">
                <span class="chip">${icon('banknote', 14)} ${formatRupiah(karyawan.upahHarian)} / hari</span>
                ${folderUrl ? `<a class="chip" href="${folderUrl}" target="_blank" rel="noopener">${icon('folder', 14)} Folder Drive ${icon('external', 12)}</a>` : ''}
              </div>
            </div>
            <div class="profile-head__actions">
              <button type="button" class="btn btn--secondary btn--sm" id="d-edit">${icon('edit', 15)} Edit Data</button>
              <button type="button" class="btn ${karyawan.status === 'Aktif' ? 'btn--danger' : 'btn--primary'} btn--sm" id="d-status">
                ${karyawan.status === 'Aktif' ? `${icon('x', 15)} Nonaktifkan` : `${icon('check', 15)} Aktifkan`}
              </button>
            </div>
          </div>
          <div class="divider"></div>
          <div class="meta-grid">
            <div class="meta-item"><span>NIK</span><strong class="mono">${escapeHtml(karyawan.nik || '-')}</strong></div>
            <div class="meta-item"><span>No HP</span><strong>${escapeHtml(karyawan.noHp || '-')}</strong></div>
            <div class="meta-item"><span>Upah Harian</span><strong>${formatRupiah(karyawan.upahHarian)}</strong></div>
            <div class="meta-item"><span>Alamat</span><strong>${escapeHtml(karyawan.alamat || '-')}</strong></div>
          </div>
        </section>

        <div class="grid-2">
          <section class="card">
            <div class="card__head">
              <div>
                <h3>Ringkasan Absensi</h3>
                <p>${monthLabel(periode.bulan, periode.tahun)}</p>
              </div>
              <div class="month-nav">
                <button type="button" class="icon-btn" id="m-prev" aria-label="Bulan sebelumnya">${icon('chevron-left', 18)}</button>
                <strong>${monthLabel(periode.bulan, periode.tahun)}</strong>
                <button type="button" class="icon-btn" id="m-next" aria-label="Bulan berikutnya">${icon('chevron-right', 18)}</button>
              </div>
            </div>

            <div class="summary-strip">
              <div class="summary-box"><span>Hari Kerja</span><strong>${formatDesimal(ringkasan.hariKerja)} hari</strong></div>
              <div class="summary-box"><span>Penuh / 1/2</span><strong>${formatDesimal(ringkasan.hariPenuh)} / ${formatDesimal(ringkasan.hariSetengah)}</strong></div>
              <div class="summary-box"><span>Izin / Sakit</span><strong>${formatDesimal(ringkasan.izin)} / ${formatDesimal(ringkasan.sakit)}</strong></div>
              <div class="summary-box"><span>Total Lembur</span><strong>${formatDesimal(ringkasan.totalLembur)} jam</strong></div>
            </div>

            <div class="divider"></div>
            <h4 style="margin-bottom:10px">Hari kerja per proyek</h4>
            ${proyekRows.length ? `<div class="table-wrap">
              <table class="table table--compact">
                <thead><tr><th>Proyek</th><th class="num">Hari Hadir</th><th class="num">Lembur</th></tr></thead>
                <tbody>
                  ${proyekRows.map((p) => `<tr>
                    <td>${escapeHtml(p.nama)}</td>
                    <td class="num">${formatDesimal(p.hariHadir)}</td>
                    <td class="num">${formatDesimal(p.totalLembur)} jam</td>
                  </tr>`).join('')}
                </tbody>
              </table>
            </div>` : `<p class="small muted">Belum ada absensi pada periode ini.</p>`}
            <p class="small muted" style="margin-top:12px">
              Upah kotor periode ini: <strong>${formatRupiah(ringkasan.upahKotor != null ? ringkasan.upahKotor : ringkasan.estimasiUpah)}</strong>
              (${formatDesimal(ringkasan.hariKerja)} hari kerja × ${formatRupiah(karyawan.upahHarian)} + lembur ${formatDesimal(ringkasan.totalLembur)} jam × ${formatRupiah(ringkasan.tarifLembur)}).<br>
              Potongan bon (${ringkasan.potonganMode === 'manual' ? 'manual' : 'saldo outstanding'}): <strong>−${formatRupiah(ringkasan.potonganBon || 0)}</strong>.<br>
              Upah bersih: <strong>${formatRupiah(ringkasan.upahBersih != null ? ringkasan.upahBersih : ringkasan.estimasiUpah)}</strong>.
              Atur potongan per periode di menu <a href="#/absensi-rekap">Rekap &amp; Upah</a>.
            </p>
          </section>

          <section class="card">
            <div class="card__head">
              <div><h3>Saldo Bon</h3><p>Total bon dikurangi pelunasan &amp; pembatalan.</p></div>
              <a class="btn btn--ghost btn--sm" href="#/bon">${icon('wallet', 15)} Kelola Bon</a>
            </div>
            <div class="stat-card__value" style="margin-bottom:14px">${formatRupiah(saldoBon.saldo)}</div>
            <div class="summary-strip">
              <div class="summary-box"><span>Total Bon</span><strong>${formatRupiah(saldoBon.totalBon)}</strong></div>
              <div class="summary-box"><span>Pelunasan</span><strong>${formatRupiah(saldoBon.totalPelunasan)}</strong></div>
              <div class="summary-box"><span>Pembatalan</span><strong>${formatRupiah(saldoBon.totalPembatalan)}</strong></div>
            </div>
            <div class="inline-note inline-note--muted" style="margin-top:14px">
              ${icon('info', 16)}
              <div>Bon tidak dapat dihapus. Gunakan entri <strong>Pembatalan</strong> bila perlu koreksi.</div>
            </div>
            <div class="inline-note" style="margin-top:10px">
              ${icon('lock', 16)}
              <div>
                <strong>Gantungan:</strong> ${formatDesimal(saldoGantungan.saldoHari)} hari · ${formatRupiah(saldoGantungan.saldoNominal)}.
                Catatan terpisah, tidak mengurangi estimasi upah.
                <a href="#/gantungan?uid=${encodeURIComponent(karyawan.uid)}">Kelola gantungan</a>
              </div>
            </div>
          </section>
        </div>

        <section class="card">
          <div class="card__head">
            <div>
              <h3>Dokumen Karyawan</h3>
              <p>JPG, PNG, atau PDF · maksimal ${APP_CONFIG.MAX_UPLOAD_MB} MB per file.</p>
            </div>
          </div>
          <div class="doc-grid" id="d-docs">${renderDocCards(karyawan, dokumen)}</div>
        </section>
      </div>`;

    /* --- events: bulan --- */
    container.querySelector('#m-prev').addEventListener('click', () => {
      const next = shiftMonth(state.bulan, state.tahun, -1);
      state.bulan = next.bulan;
      state.tahun = next.tahun;
      load();
    });
    container.querySelector('#m-next').addEventListener('click', () => {
      const next = shiftMonth(state.bulan, state.tahun, 1);
      state.bulan = next.bulan;
      state.tahun = next.tahun;
      load();
    });

    /* --- events: edit & status --- */
    container.querySelector('#d-edit').addEventListener('click', () => {
      openKaryawanForm(karyawan, load);
    });

    container.querySelector('#d-status').addEventListener('click', async () => {
      const nextStatus = karyawan.status === 'Aktif' ? 'Nonaktif' : 'Aktif';
      const confirmed = await confirmDialog({
        title: nextStatus === 'Nonaktif' ? 'Nonaktifkan karyawan?' : 'Aktifkan karyawan?',
        message: nextStatus === 'Nonaktif'
          ? `${karyawan.nama} tidak akan muncul di daftar input absensi baru, tetapi seluruh riwayat tetap tersimpan.`
          : `${karyawan.nama} akan muncul kembali di daftar input absensi.`,
        confirmText: nextStatus === 'Nonaktif' ? 'Ya, nonaktifkan' : 'Ya, aktifkan',
        danger: nextStatus === 'Nonaktif'
      });
      if (!confirmed) return;
      try {
        await api('karyawan.setStatus', { uid, status: nextStatus });
        toast(`Status karyawan diubah menjadi ${nextStatus}.`, 'success');
        await load();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    /* --- events: dokumen --- */
    container.querySelectorAll('[data-upload]').forEach((input) => {
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        const jenis = input.dataset.upload;

        if (!APP_CONFIG.ALLOWED_UPLOAD_MIME.includes(file.type)) {
          toast('Tipe file harus JPG, PNG, atau PDF.', 'error');
          input.value = '';
          return;
        }
        if (file.size > APP_CONFIG.MAX_UPLOAD_MB * 1024 * 1024) {
          toast(`Ukuran file maksimal ${APP_CONFIG.MAX_UPLOAD_MB} MB.`, 'error');
          input.value = '';
          return;
        }

        toast(`Mengunggah ${DOC_META[jenis].label}…`, 'info', 2500);
        try {
          const fileData = await readFileAsBase64(file);
          await api('karyawan.uploadDokumen', {
            uid,
            jenis,
            namaFile: file.name,
            mime: fileData.mime || file.type,
            base64: fileData.base64
          }, { timeout: APP_CONFIG.UPLOAD_TIMEOUT_MS });
          toast(`${DOC_META[jenis].label} berhasil diunggah.`, 'success');
          await load();
        } catch (err) {
          toast(err.message, 'error', 6000);
        } finally {
          input.value = '';
        }
      });
    });

    container.querySelectorAll('[data-view-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const doc = (state.data.dokumen || []).find((d) => d.fileId === btn.dataset.viewDoc);
        if (doc) openDocPreview(doc);
      });
    });

    container.querySelectorAll('[data-del-doc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const doc = (state.data.dokumen || []).find((d) => d.fileId === btn.dataset.delDoc);
        if (!doc) return;
        const confirmed = await confirmDialog({
          title: 'Hapus dokumen?',
          message: `${doc.nama} akan dipindahkan ke trash Google Drive. Unggah ulang bila diperlukan.`,
          confirmText: 'Ya, hapus',
          danger: true
        });
        if (!confirmed) return;
        try {
          await api('karyawan.hapusDokumen', { uid, fileId: doc.fileId });
          toast('Dokumen dihapus.', 'success');
          await load();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    /* --- thumbnail fallback (mis. belum login Google di browser) --- */
    container.querySelectorAll('[data-doc-img]').forEach((img) => {
      img.addEventListener('error', () => {
        const holder = img.closest('.doc-card__preview');
        if (holder) {
          holder.innerHTML = `<div class="empty-state" style="padding:20px">${icon('image', 26)}<span class="small">Pratinjau tidak tersedia<br>Buka lewat Drive</span></div>`;
        }
      });
    });
  }

  function renderDocCards(karyawan, dokumen) {
    return Object.keys(DOC_META).map((jenis) => {
      const meta = DOC_META[jenis];
      const doc = (dokumen || []).find((d) => d.jenis === jenis);
      let preview = `<div class="empty-state" style="padding:16px">${icon(meta.icon, 28)}<span class="small">Belum ada file</span></div>`;
      if (doc) {
        if (doc.isImage) {
          preview = `<img src="${doc.thumbnailUrl}" alt="${escapeHtml(meta.label)} ${escapeHtml(karyawan.nama)}" loading="lazy" data-doc-img>`;
        } else {
          preview = `<div class="empty-state" style="padding:16px">${icon('file', 30)}<span class="small">Dokumen PDF</span></div>`;
        }
      }

      return `<article class="doc-card">
        <div class="doc-card__preview">${preview}</div>
        <div class="doc-card__body">
          <h4>${escapeHtml(meta.label)} ${doc ? badge('Tersedia') : ''}</h4>
          <p class="doc-card__name">${doc ? `${escapeHtml(doc.nama)} · ${formatFileSize(doc.size)}` : 'Belum diunggah'}</p>
          <div class="doc-card__actions">
            ${doc ? `
              <button type="button" class="btn btn--secondary btn--sm" data-view-doc="${escapeHtml(doc.fileId)}">${icon('eye', 14)} Lihat</button>
              <a class="btn btn--ghost btn--sm" href="${doc.openUrl}" target="_blank" rel="noopener">${icon('external', 14)} Drive</a>
              <button type="button" class="icon-btn icon-btn--danger" data-del-doc="${escapeHtml(doc.fileId)}" aria-label="Hapus ${escapeHtml(meta.label)}">${icon('trash', 16)}</button>
            ` : ''}
            <label class="btn btn--ghost btn--sm file-label" style="margin-left:auto">
              ${icon(doc ? 'refresh' : 'upload', 14)} ${doc ? 'Ganti' : 'Unggah'}
              <input type="file" accept="image/jpeg,image/png,application/pdf" data-upload="${jenis}" hidden>
            </label>
          </div>
        </div>
      </article>`;
    }).join('');
  }

  await load();
}

function openDocPreview(doc) {
  const isImage = doc.isImage;
  const modal = openModal({
    title: `Pratinjau ${DOC_META[doc.jenis] ? DOC_META[doc.jenis].label : 'Dokumen'}`,
    subtitle: doc.nama,
    size: 'lg',
    body: isImage
      ? `<img class="preview-img" src="${doc.thumbnailUrl}" alt="${escapeHtml(doc.nama)}">`
      : `<iframe class="preview-frame" src="${doc.previewUrl}" title="${escapeHtml(doc.nama)}"></iframe>`,
    footer: `<span class="small muted" style="margin-right:auto">Pratinjau memerlukan akses Google Drive pemilik file.</span>
      <a class="btn btn--secondary" href="${doc.openUrl}" target="_blank" rel="noopener">${icon('external', 15)} Buka di Drive</a>
      <button type="button" class="btn btn--primary" data-modal-close>Tutup</button>`
  });
  return modal;
}
