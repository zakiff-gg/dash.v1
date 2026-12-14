/**
 * modules/bon.js — pencatatan bon, pelunasan, pembatalan, saldo, export CSV.
 */
import { api } from '../api.js';
import {
  setLoading, errorPanel, emptyState, badge, openModal, setBusy, toast, showFormAlert,
  renderPager, applyFieldErrors, clearFieldErrors
} from '../ui.js';
import { icon } from '../icons.js';
import {
  escapeHtml, formatRupiah, formatDateId, formatDateTimeId, todayKey, csvDownload
} from '../utils.js';
import { APP_CONFIG } from '../config.js';

const JENIS = ['Bon', 'Pelunasan', 'Pembatalan'];

export async function render(container) {
  setLoading(container, 'Memuat data bon…');

  let karyawan = [];
  let saldo = null;
  try {
    const [kRes, saldoRes] = await Promise.all([api('karyawan.list'), api('bon.saldo')]);
    karyawan = kRes.items || [];
    saldo = saldoRes;
  } catch (err) {
    container.innerHTML = errorPanel(err.message);
    return;
  }

  const state = {
    uid: '',
    dari: '',
    sampai: '',
    page: 1,
    data: null,
    saldo
  };

  container.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div>
          <h2>Pencatatan Bon</h2>
          <p>Catat bon dan pelunasan karyawan. Saldo dihitung otomatis dan transaksi tidak dapat dihapus.</p>
        </div>
        <div class="row gap-8">
          <button type="button" class="btn btn--secondary" id="bon-export">${icon('download', 16)} Export CSV</button>
          <button type="button" class="btn btn--primary" id="bon-add">${icon('plus', 16)} Tambah Transaksi</button>
        </div>
      </div>

      <section class="stat-grid">
        <div class="stat-card">
          <div class="stat-card__top">
            <span class="stat-card__label">Total Saldo Bon</span>
            <span class="stat-card__icon">${icon('wallet', 17)}</span>
          </div>
          <span class="stat-card__value" id="bon-total">${formatRupiah(saldo.total || 0)}</span>
          <span class="stat-card__meta" id="bon-total-meta">${saldo.jumlahKaryawan || 0} karyawan memiliki saldo</span>
        </div>
        <div class="stat-card">
          <div class="stat-card__top">
            <span class="stat-card__label">Transaksi Tampil</span>
            <span class="stat-card__icon">${icon('clipboard', 17)}</span>
          </div>
          <span class="stat-card__value" id="bon-count">—</span>
          <span class="stat-card__meta">Sesuai filter yang aktif</span>
        </div>
      </section>

      <div class="toolbar">
        <div class="toolbar__left">
          <select id="bon-uid" aria-label="Filter karyawan" style="min-width:200px">
            <option value="">Semua karyawan</option>
            ${karyawan.map((k) => `<option value="${k.uid}">${escapeHtml(k.nama)}${k.status === 'Nonaktif' ? ' (nonaktif)' : ''}</option>`).join('')}
          </select>
          <label class="field" style="flex-direction:row;align-items:center;gap:8px">
            <span>Dari</span>
            <input type="date" id="bon-dari" style="width:auto">
          </label>
          <label class="field" style="flex-direction:row;align-items:center;gap:8px">
            <span>Sampai</span>
            <input type="date" id="bon-sampai" style="width:auto">
          </label>
          <button type="button" class="btn btn--ghost btn--sm" id="bon-reset">${icon('x', 14)} Reset</button>
        </div>
      </div>

      <section class="card">
        <details id="bon-saldo-wrap" open>
          <summary style="cursor:pointer;font-weight:700;font-size:0.95rem">Saldo per Karyawan</summary>
          <div id="bon-saldo" style="margin-top:14px"></div>
        </details>
      </section>

      <section class="card card--flush">
        <div id="bon-table"></div>
        <div id="bon-pager"></div>
        <div class="table-note">
          ${icon('shield', 14)} Bon tidak dapat dihapus permanen. Untuk koreksi, catat entri <strong>Pembatalan</strong>
          (opsional dengan ID bon asal) agar jejak transaksi tetap tercatat.
        </div>
      </section>
    </div>`;

  const tableArea = container.querySelector('#bon-table');
  const pagerArea = container.querySelector('#bon-pager');
  const saldoArea = container.querySelector('#bon-saldo');
  const totalEl = container.querySelector('#bon-total');
  const totalMetaEl = container.querySelector('#bon-total-meta');
  const countEl = container.querySelector('#bon-count');

  function drawSaldo() {
    const items = (state.saldo && state.saldo.items) || [];
    totalEl.textContent = formatRupiah(state.saldo ? state.saldo.total : 0);
    totalMetaEl.textContent = `${items.filter((it) => it.saldo !== 0).length} karyawan memiliki saldo`;

    if (!items.length) {
      saldoArea.innerHTML = `<p class="small muted">Belum ada transaksi bon.</p>`;
      return;
    }

    saldoArea.innerHTML = `<div class="table-wrap">
      <table class="table table--compact">
        <thead>
          <tr>
            <th>Karyawan</th>
            <th class="num">Total Bon</th>
            <th class="num">Pelunasan</th>
            <th class="num">Pembatalan</th>
            <th class="num">Saldo</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((it) => `<tr>
            <td>
              <strong>${escapeHtml(it.nama)}</strong>
              <div class="small muted mono">${escapeHtml(it.uid)}</div>
            </td>
            <td class="num">${formatRupiah(it.totalBon)}</td>
            <td class="num">${formatRupiah(it.totalPelunasan)}</td>
            <td class="num">${formatRupiah(it.totalPembatalan)}</td>
            <td class="num strong ${it.saldo > 0 ? 'text-warning' : 'text-success'}">${formatRupiah(it.saldo)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  }

  async function load(page) {
    state.page = page || state.page;
    setLoading(tableArea, 'Memuat riwayat transaksi…');
    try {
      state.data = await api('bon.list', {
        uid: state.uid,
        dari: state.dari,
        sampai: state.sampai,
        page: state.page,
        pageSize: APP_CONFIG.BON_PAGE_SIZE
      });
      state.saldo = await api('bon.saldo');
      drawTable();
      drawSaldo();
    } catch (err) {
      tableArea.innerHTML = errorPanel(err.message);
    }
  }

  function drawTable() {
    const data = state.data;
    if (!data) return;
    const items = data.items || [];
    countEl.textContent = String(data.total || 0);

    if (!items.length) {
      tableArea.innerHTML = emptyState('Belum ada transaksi', 'Catat bon atau pelunasan pertama lewat tombol Tambah Transaksi.', 'wallet');
      pagerArea.innerHTML = '';
      return;
    }

    tableArea.innerHTML = `<div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Karyawan</th>
            <th>Jenis</th>
            <th class="num">Jumlah</th>
            <th>Keterangan</th>
            <th>Dibuat</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((b) => `<tr>
            <td class="nowrap">${formatDateId(b.tanggal)}</td>
            <td>
              <a href="#/karyawan/${encodeURIComponent(b.uid)}"><strong>${escapeHtml(b.nama)}</strong></a>
              <div class="small muted mono">${escapeHtml(b.id)}</div>
            </td>
            <td>${badge(b.jenis)}</td>
            <td class="num strong">${formatRupiah(b.jumlah)}</td>
            <td><span class="small">${escapeHtml(b.keterangan || '-')}</span></td>
            <td class="nowrap small muted">${formatDateId(b.dibuatPada)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;

    renderPager(pagerArea, {
      total: data.total,
      page: data.page,
      pageSize: data.pageSize,
      onChange(page) { load(page); }
    });
  }

  function openForm() {
    const modal = openModal({
      title: 'Tambah Transaksi Bon',
      subtitle: 'Bon, pelunasan, atau pembatalan tercatat sebagai riwayat.',
      size: 'lg',
      body: `<form id="bon-form" class="form-grid" novalidate>
        <div class="form-alert" hidden></div>
        <label class="field span-2">
          <span>Karyawan <b class="req">*</b></span>
          <select name="uid" required>
            <option value="">Pilih karyawan…</option>
            ${karyawan.map((k) => `<option value="${k.uid}"${k.status === 'Nonaktif' ? ' data-nonaktif="1"' : ''}>${escapeHtml(k.nama + ' · ' + k.uid)}${k.status === 'Nonaktif' ? ' (nonaktif)' : ''}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>Tanggal <b class="req">*</b></span>
          <input type="date" name="tanggal" value="${todayKey()}" required>
        </label>
        <label class="field">
          <span>Jenis <b class="req">*</b></span>
          <select name="jenis" required>
            ${JENIS.map((j) => `<option value="${j}">${j}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>Jumlah (Rp) <b class="req">*</b></span>
          <input type="number" name="jumlah" min="1" step="1000" required placeholder="Contoh: 500000">
        </label>
        <label class="field span-2" id="bon-ref-wrap" hidden>
          <span>ID bon yang dibatalkan (opsional)</span>
          <input type="text" name="refId" placeholder="Contoh: BON-00012" autocomplete="off">
          <span class="hint">Jika diisi, jumlah pembatalan otomatis mengikuti nilai bon asal dan tidak bisa dibatalkan dua kali.</span>
        </label>
        <label class="field span-2">
          <span>Keterangan <b class="req">*</b></span>
          <input type="text" name="keterangan" maxlength="250" required placeholder="Contoh: Bon kebutuhan material proyek A">
        </label>
      </form>`,
      footer: `<button type="button" class="btn btn--secondary" data-modal-close>Batal</button>
        <button type="submit" form="bon-form" class="btn btn--primary" id="bon-save">${icon('save', 16)} Simpan</button>`
    });

    const form = modal.root.querySelector('#bon-form');
    const save = modal.root.querySelector('#bon-save');
    const refWrap = modal.root.querySelector('#bon-ref-wrap');

    form.jenis.addEventListener('change', () => {
      const isCancel = form.jenis.value === 'Pembatalan';
      refWrap.hidden = !isCancel;
      if (!isCancel) form.refId.value = '';
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      showFormAlert(modal.root, '');
      clearFieldErrors(modal.root);

      const uid = form.uid.value;
      const tanggal = form.tanggal.value;
      const jenis = form.jenis.value;
      const jumlahRaw = form.jumlah.value.trim();
      const keterangan = form.keterangan.value.trim();
      const refId = form.refId.value.trim();

      const fields = {};
      if (!uid) fields.uid = 'Karyawan wajib dipilih.';
      if (!tanggal) fields.tanggal = 'Tanggal wajib diisi.';
      if (!jumlahRaw || Number(jumlahRaw) < 1) fields.jumlah = 'Jumlah minimal Rp 1.';
      if (!keterangan) fields.keterangan = 'Keterangan wajib diisi.';
      if (Object.keys(fields).length) {
        applyFieldErrors(modal.root, fields);
        return;
      }

      setBusy(save, true);
      try {
        const result = await api('bon.create', {
          uid, tanggal, jenis, jumlah: Number(jumlahRaw), keterangan, refId
        });
        modal.close();
        toast(`Transaksi ${result.bon.id} tersimpan. Saldo karyawan: ${formatRupiah(result.saldo.saldo)}`, 'success', 5000);
        state.page = 1;
        await load(1);
      } catch (err) {
        showFormAlert(modal.root, err.message);
        if (err.fields) applyFieldErrors(modal.root, err.fields);
      } finally {
        setBusy(save, false);
      }
    });
  }

  async function exportCsv() {
    const btn = container.querySelector('#bon-export');
    setBusy(btn, true, 'Menyiapkan…');
    try {
      const pageSize = 500;
      let page = 1;
      let all = [];
      let totalPages = 1;
      do {
        const result = await api('bon.list', {
          uid: state.uid, dari: state.dari, sampai: state.sampai, page, pageSize
        });
        all = all.concat(result.items || []);
        totalPages = result.totalPages || 1;
        page++;
      } while (page <= totalPages && page <= 40);

      if (!all.length) {
        toast('Tidak ada data untuk diexport.', 'warning');
        return;
      }

      const rows = [
        ['Riwayat Bon'],
        ['Filter karyawan', state.uid || 'Semua'],
        ['Periode', `${state.dari || 'awal'} s.d. ${state.sampai || 'akhir'}`],
        [],
        ['Tanggal', 'ID Bon', 'UID', 'Nama', 'Jenis', 'Jumlah', 'Keterangan', 'Dibuat Pada']
      ];
      all.forEach((b) => {
        rows.push([b.tanggal, b.id, b.uid, b.nama, b.jenis, b.jumlah, b.keterangan, b.dibuatPada]);
      });
      const nama = state.uid ? state.uid : 'semua';
      csvDownload(`riwayat-bon-${nama}.csv`, rows);
      toast(`${all.length} transaksi diexport ke CSV.`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  container.querySelector('#bon-add').addEventListener('click', openForm);
  container.querySelector('#bon-export').addEventListener('click', exportCsv);
  container.querySelector('#bon-uid').addEventListener('change', (event) => {
    state.uid = event.target.value;
    load(1);
  });
  container.querySelector('#bon-dari').addEventListener('change', (event) => {
    state.dari = event.target.value;
    load(1);
  });
  container.querySelector('#bon-sampai').addEventListener('change', (event) => {
    state.sampai = event.target.value;
    load(1);
  });
  container.querySelector('#bon-reset').addEventListener('click', () => {
    state.uid = '';
    state.dari = '';
    state.sampai = '';
    container.querySelector('#bon-uid').value = '';
    container.querySelector('#bon-dari').value = '';
    container.querySelector('#bon-sampai').value = '';
    load(1);
  });

  drawSaldo();
  await load(1);
}
