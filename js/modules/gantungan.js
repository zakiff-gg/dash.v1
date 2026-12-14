/**
 * modules/gantungan.js — ledger gantungan (upah/absensi yang ditahan).
 *
 * Gantungan dicatat per karyawan dalam satuan hari upah, nominal dihitung
 * otomatis dari upah harian saat entri dibuat. Pelepasan dilakukan manual.
 * Ledger ini terpisah dan TIDAK mengurangi estimasi upah di rekap.
 */
import { api } from '../api.js';
import {
  setLoading, errorPanel, emptyState, badge, openModal, setBusy, toast, showFormAlert,
  renderPager, applyFieldErrors, clearFieldErrors
} from '../ui.js';
import { icon } from '../icons.js';
import {
  escapeHtml, formatRupiah, formatDesimal, formatDateId, todayKey, csvDownload, sum
} from '../utils.js';
import { APP_CONFIG } from '../config.js';

const JENIS = ['Gantungan', 'Pelepasan'];

export async function render(container, ctx = {}) {
  setLoading(container, 'Memuat data gantungan…');

  let karyawan = [];
  let saldo = { items: [], total: 0, totalHari: 0, jumlahKaryawan: 0 };
  try {
    const [kRes, saldoRes] = await Promise.all([api('karyawan.list'), api('gantungan.saldo')]);
    karyawan = kRes.items || [];
    saldo = saldoRes;
  } catch (err) {
    container.innerHTML = errorPanel(err.message);
    return;
  }

  const state = {
    uid: String((ctx.query && ctx.query.uid) || '').toUpperCase(),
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
          <h2>Gantungan</h2>
          <p>Catatan absensi/upah yang <strong>ditahan</strong> dan belum boleh dibayarkan.
          Dicatat terpisah, tidak mengurangi estimasi upah di Rekap &amp; Upah.</p>
        </div>
        <div class="row gap-8">
          <button type="button" class="btn btn--secondary" id="g-export">${icon('download', 16)} Export CSV</button>
          <button type="button" class="btn btn--primary" id="g-add">${icon('plus', 16)} Tambah Transaksi</button>
        </div>
      </div>

      <section class="stat-grid">
        <div class="stat-card">
          <div class="stat-card__top">
            <span class="stat-card__label">Saldo Gantungan</span>
            <span class="stat-card__icon">${icon('lock', 17)}</span>
          </div>
          <span class="stat-card__value" id="g-total">${formatRupiah(0)}</span>
          <span class="stat-card__meta" id="g-total-meta">0 karyawan memiliki gantungan</span>
        </div>
        <div class="stat-card">
          <div class="stat-card__top">
            <span class="stat-card__label">Saldo Hari</span>
            <span class="stat-card__icon">${icon('clock', 17)}</span>
          </div>
          <span class="stat-card__value" id="g-hari">0 hari</span>
          <span class="stat-card__meta">Total hari upah yang masih ditahan</span>
        </div>
        <div class="stat-card">
          <div class="stat-card__top">
            <span class="stat-card__label">Transaksi Tampil</span>
            <span class="stat-card__icon">${icon('clipboard', 17)}</span>
          </div>
          <span class="stat-card__value" id="g-count">—</span>
          <span class="stat-card__meta">Sesuai filter yang aktif</span>
        </div>
      </section>

      <div class="toolbar">
        <div class="toolbar__left">
          <select id="g-uid" aria-label="Filter karyawan" style="min-width:200px">
            <option value="">Semua karyawan</option>
            ${karyawan.map((k) => `<option value="${k.uid}"${k.uid === state.uid ? ' selected' : ''}>${escapeHtml(k.nama)}${k.status === 'Nonaktif' ? ' (nonaktif)' : ''}</option>`).join('')}
          </select>
          <label class="field" style="flex-direction:row;align-items:center;gap:8px">
            <span>Dari</span>
            <input type="date" id="g-dari" style="width:auto">
          </label>
          <label class="field" style="flex-direction:row;align-items:center;gap:8px">
            <span>Sampai</span>
            <input type="date" id="g-sampai" style="width:auto">
          </label>
          <button type="button" class="btn btn--ghost btn--sm" id="g-reset">${icon('x', 14)} Reset</button>
        </div>
      </div>

      <section class="card">
        <details id="g-saldo-wrap" open>
          <summary style="cursor:pointer;font-weight:700;font-size:0.95rem">Saldo per Karyawan</summary>
          <div id="g-saldo" style="margin-top:14px"></div>
        </details>
      </section>

      <section class="card card--flush">
        <div id="g-table"></div>
        <div id="g-pager"></div>
        <div class="table-note">
          ${icon('shield', 14)} Gantungan tidak dapat dihapus permanen. Koreksi dilakukan dengan entri lawan:
          tambah <strong>Pelepasan</strong> untuk membatalkan gantungan yang salah, atau <strong>Gantungan</strong>
          untuk mengoreksi pelepasan yang salah. Pelepasan memakai urutan FIFO (entri tertua lebih dulu).
        </div>
      </section>
    </div>`;

  const tableArea = container.querySelector('#g-table');
  const pagerArea = container.querySelector('#g-pager');
  const saldoArea = container.querySelector('#g-saldo');
  const totalEl = container.querySelector('#g-total');
  const totalMetaEl = container.querySelector('#g-total-meta');
  const hariEl = container.querySelector('#g-hari');
  const countEl = container.querySelector('#g-count');

  function saldoUntuk(uid) {
    return (state.saldo.items || []).find((it) => it.uid === uid) || {
      uid, saldoHari: 0, saldoNominal: 0
    };
  }

  function drawSaldo() {
    const all = (state.saldo && state.saldo.items) || [];
    const items = state.uid ? all.filter((it) => it.uid === state.uid) : all;
    const totalNominal = sum(items, (it) => it.saldoNominal);
    const totalHari = sum(items, (it) => it.saldoHari);
    const aktif = items.filter((it) => it.saldoNominal !== 0 || it.saldoHari !== 0).length;

    totalEl.textContent = formatRupiah(totalNominal);
    totalMetaEl.textContent = `${aktif} karyawan memiliki gantungan`;
    hariEl.textContent = `${formatDesimal(totalHari)} hari`;

    if (!items.length) {
      saldoArea.innerHTML = `<p class="small muted">Belum ada transaksi gantungan${state.uid ? ' untuk karyawan ini' : ''}.</p>`;
      return;
    }

    saldoArea.innerHTML = `<div class="table-wrap">
      <table class="table table--compact">
        <thead>
          <tr>
            <th>Karyawan</th>
            <th class="num">Ditahan</th>
            <th class="num">Dilepas</th>
            <th class="num">Saldo</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((it) => `<tr>
            <td>
              <strong>${escapeHtml(it.nama)}</strong>
              <div class="small muted mono">${escapeHtml(it.uid)}</div>
            </td>
            <td class="num">
              ${formatDesimal(it.totalHariDitahan)} hari
              <div class="small muted">${formatRupiah(it.totalNominalDitahan)}</div>
            </td>
            <td class="num">
              ${formatDesimal(it.totalHariDilepas)} hari
              <div class="small muted">${formatRupiah(it.totalNominalDilepas)}</div>
            </td>
            <td class="num strong ${it.saldoNominal > 0 ? 'text-warning' : 'text-success'}">
              ${formatDesimal(it.saldoHari)} hari
              <div class="small">${formatRupiah(it.saldoNominal)}</div>
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  }

  async function load(page) {
    state.page = page || state.page;
    setLoading(tableArea, 'Memuat riwayat gantungan…');
    try {
      const [listRes, saldoRes] = await Promise.all([
        api('gantungan.list', {
          uid: state.uid,
          dari: state.dari,
          sampai: state.sampai,
          page: state.page,
          pageSize: APP_CONFIG.BON_PAGE_SIZE
        }),
        api('gantungan.saldo')
      ]);
      state.data = listRes;
      state.saldo = saldoRes;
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
      tableArea.innerHTML = emptyState(
        'Belum ada transaksi gantungan',
        'Catat gantungan pertama lewat tombol Tambah Transaksi.',
        'lock'
      );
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
            <th class="num">Hari</th>
            <th class="num">Upah / Hari</th>
            <th class="num">Nominal</th>
            <th>Keterangan</th>
            <th>Dibuat</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((g) => `<tr>
            <td class="nowrap">${formatDateId(g.tanggal)}</td>
            <td>
              <a href="#/karyawan/${encodeURIComponent(g.uid)}"><strong>${escapeHtml(g.nama)}</strong></a>
              <div class="small muted mono">${escapeHtml(g.id)}</div>
            </td>
            <td>${badge(g.jenis)}</td>
            <td class="num">${formatDesimal(g.jumlahHari)}</td>
            <td class="num">${formatRupiah(g.upahHarian)}</td>
            <td class="num strong">${formatRupiah(g.nominal)}</td>
            <td><span class="small">${escapeHtml(g.keterangan || '-')}</span></td>
            <td class="nowrap small muted">${formatDateId(g.dibuatPada)}</td>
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
      title: 'Tambah Transaksi Gantungan',
      subtitle: 'Gantungan menahan upah; pelepasan membayarkan kembali secara manual.',
      size: 'lg',
      body: `<form id="g-form" class="form-grid" novalidate>
        <div class="form-alert" hidden></div>
        <label class="field span-2">
          <span>Karyawan <b class="req">*</b></span>
          <select name="uid" required>
            <option value="">Pilih karyawan…</option>
            ${karyawan.map((k) => `<option value="${k.uid}"${k.uid === state.uid ? ' selected' : ''}>${escapeHtml(k.nama + ' · ' + k.uid)}${k.status === 'Nonaktif' ? ' (nonaktif)' : ''}</option>`).join('')}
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
        <label class="field span-2">
          <span id="g-days-label">Jumlah hari ditahan <b class="req">*</b></span>
          <input type="number" name="jumlahHari" min="0.5" max="100" step="0.5" value="1" required>
          <span class="hint">Desimal diperbolehkan, contoh 1.5 hari. Maksimal 100 hari per transaksi.</span>
        </label>
        <label class="field span-2">
          <span>Keterangan <b class="req">*</b></span>
          <input type="text" name="keterangan" maxlength="250" required placeholder="Contoh: Ditahan sampai proyek selesai">
        </label>
        <div class="inline-note inline-note--muted span-2" id="g-preview">Pilih karyawan untuk melihat perkiraan nominal.</div>
      </form>`,
      footer: `<button type="button" class="btn btn--secondary" data-modal-close>Batal</button>
        <button type="submit" form="g-form" class="btn btn--primary" id="g-save">${icon('save', 16)} Simpan</button>`
    });

    const form = modal.root.querySelector('#g-form');
    const save = modal.root.querySelector('#g-save');
    const preview = modal.root.querySelector('#g-preview');
    const daysLabel = modal.root.querySelector('#g-days-label');

    function syncPreview() {
      const uid = form.uid.value;
      const jenis = form.jenis.value;
      const hari = Number(form.jumlahHari.value || 0);
      const k = karyawan.find((item) => item.uid === uid);
      const s = saldoUntuk(uid);
      daysLabel.innerHTML = jenis === 'Gantungan'
        ? 'Jumlah hari ditahan <b class="req">*</b>'
        : 'Jumlah hari dilepas <b class="req">*</b>';

      if (!uid || !k) {
        preview.innerHTML = 'Pilih karyawan untuk melihat perkiraan nominal.';
        return;
      }
      if (jenis === 'Gantungan') {
        const nominal = Math.round(hari * (Number(k.upahHarian) || 0));
        preview.innerHTML = `Perkiraan nominal: <strong>${formatRupiah(nominal)}</strong>
          (${formatDesimal(hari)} hari × ${formatRupiah(k.upahHarian)}).`;
      } else {
        const rata = s.saldoHari > 0 ? s.saldoNominal / s.saldoHari : 0;
        const nominal = Math.round(hari * rata);
        preview.innerHTML = `Saldo tersedia: <strong>${formatDesimal(s.saldoHari)} hari</strong> `
          + `(${formatRupiah(s.saldoNominal)}). Perkiraan nominal dilepas: <strong>${formatRupiah(nominal)}</strong>. `
          + 'Nominal final dihitung backend dari upah saat gantungan dicatat.';
      }
    }

    form.uid.addEventListener('change', syncPreview);
    form.jenis.addEventListener('change', syncPreview);
    form.jumlahHari.addEventListener('input', syncPreview);
    syncPreview();

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      showFormAlert(modal.root, '');
      clearFieldErrors(modal.root);

      const uid = form.uid.value;
      const tanggal = form.tanggal.value;
      const jenis = form.jenis.value;
      const jumlahHari = Number(form.jumlahHari.value || 0);
      const keterangan = form.keterangan.value.trim();
      const s = saldoUntuk(uid);

      const fields = {};
      if (!uid) fields.uid = 'Karyawan wajib dipilih.';
      if (!tanggal) fields.tanggal = 'Tanggal wajib diisi.';
      if (!(jumlahHari > 0)) fields.jumlahHari = 'Jumlah hari minimal 0.5.';
      if (jumlahHari > 100) fields.jumlahHari = 'Maksimal 100 hari per transaksi.';
      if (jenis === 'Pelepasan' && uid && jumlahHari > s.saldoHari) {
        fields.jumlahHari = `Melebihi saldo gantungan (${formatDesimal(s.saldoHari)} hari).`;
      }
      if (!keterangan) fields.keterangan = 'Keterangan wajib diisi.';
      if (Object.keys(fields).length) {
        applyFieldErrors(modal.root, fields);
        return;
      }

      setBusy(save, true);
      try {
        const result = await api('gantungan.create', {
          uid, tanggal, jenis, jumlahHari, keterangan
        });
        modal.close();
        toast(
          `Transaksi ${result.gantungan.id} tersimpan. Saldo gantungan: ${formatDesimal(result.saldo.saldoHari)} hari (${formatRupiah(result.saldo.saldoNominal)}).`,
          'success',
          6000
        );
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
    const btn = container.querySelector('#g-export');
    setBusy(btn, true, 'Menyiapkan…');
    try {
      const pageSize = 500;
      let page = 1;
      let all = [];
      let totalPages = 1;
      do {
        const result = await api('gantungan.list', {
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

      const saldoItem = state.uid ? saldoUntuk(state.uid) : null;
      const rows = [
        ['Riwayat Gantungan'],
        ['Filter karyawan', state.uid || 'Semua'],
        ['Periode', `${state.dari || 'awal'} s.d. ${state.sampai || 'akhir'}`]
      ];
      if (saldoItem) {
        rows.push(['Saldo gantungan', `${saldoItem.saldoHari} hari`, saldoItem.saldoNominal]);
      }
      rows.push(
        [],
        ['Tanggal', 'ID', 'UID', 'Nama', 'Jenis', 'Jumlah Hari', 'Upah Harian', 'Nominal', 'Keterangan', 'Dibuat Pada']
      );
      all.forEach((g) => {
        rows.push([
          g.tanggal, g.id, g.uid, g.nama, g.jenis, g.jumlahHari,
          g.upahHarian, g.nominal, g.keterangan, g.dibuatPada
        ]);
      });
      const nama = state.uid ? state.uid : 'semua';
      csvDownload(`riwayat-gantungan-${nama}.csv`, rows);
      toast(`${all.length} transaksi diexport ke CSV.`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  container.querySelector('#g-add').addEventListener('click', openForm);
  container.querySelector('#g-export').addEventListener('click', exportCsv);
  container.querySelector('#g-uid').addEventListener('change', (event) => {
    state.uid = event.target.value;
    load(1);
  });
  container.querySelector('#g-dari').addEventListener('change', (event) => {
    state.dari = event.target.value;
    load(1);
  });
  container.querySelector('#g-sampai').addEventListener('change', (event) => {
    state.sampai = event.target.value;
    load(1);
  });
  container.querySelector('#g-reset').addEventListener('click', () => {
    state.uid = '';
    state.dari = '';
    state.sampai = '';
    container.querySelector('#g-uid').value = '';
    container.querySelector('#g-dari').value = '';
    container.querySelector('#g-sampai').value = '';
    load(1);
  });

  drawSaldo();
  await load(1);
}
