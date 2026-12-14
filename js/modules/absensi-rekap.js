/**
 * modules/absensi-rekap.js — rekap bulanan & rekap per proyek + export CSV.
 */
import { api } from '../api.js';
import { setLoading, errorPanel, emptyState, badge, setBusy, toast } from '../ui.js';
import { icon } from '../icons.js';
import {
  escapeHtml, formatRupiah, formatDesimal, formatDateId, formatDateLongId,
  monthLabel, currentMonthValue, parseMonth, todayKey, csvDownload, sum
} from '../utils.js';

function monthStart(value) {
  return `${value}-01`;
}

function proyekOptions(list, selected, placeholder, finalSuffix) {
  const groups = new Map();
  list.forEach((p) => {
    const key = p.pelaksana || 'Lainnya';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  });
  let html = placeholder ? `<option value="">${escapeHtml(placeholder)}</option>` : '';
  groups.forEach((items, pelaksana) => {
    html += `<optgroup label="${escapeHtml(pelaksana)}">`;
    html += items.map((p) => `<option value="${p.idProyek}"${p.idProyek === selected ? ' selected' : ''}>${escapeHtml(p.idProyek + ' · ' + p.nama)}${finalSuffix && p.status === 'Selesai' ? finalSuffix : ''}</option>`).join('');
    html += '</optgroup>';
  });
  return html;
}

export async function render(container) {
  setLoading(container, 'Memuat data referensi…');

  let karyawan = [];
  let proyek = [];
  let pelaksanaList = [];
  try {
    const [kRes, pRes] = await Promise.all([api('karyawan.list'), api('proyek.list')]);
    karyawan = kRes.items || [];
    proyek = pRes.items || [];
    pelaksanaList = pRes.pelaksanaList || [];
  } catch (err) {
    container.innerHTML = errorPanel(err.message);
    return;
  }

  const monthValue = currentMonthValue();
  const state = {
    tab: 'bulanan',
    bulanan: { bulanValue: monthValue, uid: '', proyekId: '', pelaksana: '', data: null },
    proyek: {
      proyekId: (proyek.find((p) => p.status === 'Aktif') || proyek[0] || {}).idProyek || '',
      dari: monthStart(monthValue),
      sampai: todayKey(),
      data: null
    }
  };

  container.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div>
          <h2>Rekap &amp; Upah</h2>
          <p>Rekap kehadiran, lembur, dan estimasi upah. Tarif lembur mengikuti konfigurasi backend.</p>
        </div>
        <div class="tab-bar" id="r-tabs">
          <button type="button" class="tab-btn active" data-tab="bulanan">Rekap Bulanan</button>
          <button type="button" class="tab-btn" data-tab="proyek">Rekap Proyek</button>
        </div>
      </div>
      <div id="r-panel"></div>
    </div>`;

  const panel = container.querySelector('#r-panel');

  container.querySelector('#r-tabs').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-tab]');
    if (!btn || btn.dataset.tab === state.tab) return;
    state.tab = btn.dataset.tab;
    container.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
    renderTab();
  });

  function renderTab() {
    if (state.tab === 'bulanan') renderBulananPanel();
    else renderProyekPanel();
  }

  /* ============================ BULANAN ============================ */

  function renderBulananPanel() {
    const s = state.bulanan;
    panel.innerHTML = `
      <div class="stack">
        <div class="toolbar">
          <div class="toolbar__left">
            <label class="field" style="flex-direction:row;align-items:center;gap:8px">
              <span style="white-space:nowrap">Bulan</span>
              <input type="month" id="r-bulan" value="${s.bulanValue}" style="width:auto">
            </label>
            <select id="r-uid" aria-label="Filter karyawan" style="min-width:180px">
              <option value="">Semua karyawan</option>
              ${karyawan.map((k) => `<option value="${k.uid}"${k.uid === s.uid ? ' selected' : ''}>${escapeHtml(k.nama)}${k.status === 'Nonaktif' ? ' (nonaktif)' : ''}</option>`).join('')}
            </select>
            <select id="r-proyek" aria-label="Filter proyek" style="min-width:180px">
              ${proyekOptions(proyek, s.proyekId, 'Semua proyek', ' (selesai)')}
            </select>
            <select id="r-pelaksana" aria-label="Filter pelaksana" style="min-width:170px">
              <option value="">Semua pelaksana</option>
              ${pelaksanaList.map((pl) => `<option value="${escapeHtml(pl)}"${pl === s.pelaksana ? ' selected' : ''}>${escapeHtml(pl)}</option>`).join('')}
            </select>
            <button type="button" class="btn btn--primary btn--sm" id="r-load">${icon('refresh', 15)} Tampilkan</button>
          </div>
          <div class="toolbar__right">
            <button type="button" class="btn btn--secondary btn--sm" id="r-export">${icon('download', 15)} Export CSV</button>
          </div>
        </div>
        <div id="r-bulanan-content"></div>
      </div>`;

    panel.querySelector('#r-load').addEventListener('click', loadBulanan);
    panel.querySelector('#r-export').addEventListener('click', exportBulanan);
    panel.querySelector('#r-bulan').addEventListener('change', loadBulanan);
    panel.querySelector('#r-uid').addEventListener('change', loadBulanan);
    panel.querySelector('#r-proyek').addEventListener('change', loadBulanan);
    panel.querySelector('#r-pelaksana').addEventListener('change', loadBulanan);

    if (s.data) drawBulanan();
    else {
      panel.querySelector('#r-bulanan-content').innerHTML = emptyState(
        'Tampilkan rekap bulanan',
        'Pilih bulan lalu tekan Tampilkan. Data rekap akan dihitung dari sheet Absensi.',
        'chart'
      );
      loadBulanan();
    }
  }

  async function loadBulanan() {
    const content = panel.querySelector('#r-bulanan-content');
    if (!content) return;
    const s = state.bulanan;
    s.bulanValue = panel.querySelector('#r-bulan').value || currentMonthValue();
    s.uid = panel.querySelector('#r-uid').value;
    s.proyekId = panel.querySelector('#r-proyek').value;
    s.pelaksana = panel.querySelector('#r-pelaksana').value;

    const { bulan, tahun } = parseMonth(s.bulanValue);
    setLoading(content, 'Menghitung rekap…');
    try {
      s.data = await api('absensi.rekap', { bulan, tahun, uid: s.uid, proyekId: s.proyekId, pelaksana: s.pelaksana });
      drawBulanan();
    } catch (err) {
      content.innerHTML = errorPanel(err.message);
    }
  }

  function drawBulanan() {
    const content = panel.querySelector('#r-bulanan-content');
    const s = state.bulanan;
    if (!content || !s.data) return;
    const data = s.data;
    const items = data.items || [];
    const totals = data.totals || {};

    if (!items.length) {
      content.innerHTML = emptyState('Belum ada data', 'Tidak ada karyawan yang cocok dengan filter pada periode ini.', 'chart');
      return;
    }

    content.innerHTML = `
      <section class="card card--flush">
        <div class="card__head" style="padding:16px 16px 0;margin-bottom:10px">
          <div>
            <h3>${monthLabel(data.periode.bulan, data.periode.tahun)}</h3>
            <p>${escapeHtml(data.tarifInfo.keterangan)}</p>
          </div>
          <span class="row row--wrap gap-8">
            ${data.filter && data.filter.pelaksana ? `<span class="chip">${icon('briefcase', 14)} ${escapeHtml(data.filter.pelaksana)}</span>` : ''}
            <span class="chip">${icon('users', 14)} ${items.length} karyawan</span>
          </span>
        </div>
        <div class="table-wrap">
          <table class="table table--compact">
            <thead>
              <tr>
                <th>Karyawan</th>
                <th class="num">Hadir</th>
                <th class="num">Izin</th>
                <th class="num">Sakit</th>
                <th class="num">Alpha</th>
                <th class="num">Hari Kerja</th>
                <th class="num">Total Lembur</th>
                <th class="num">Estimasi Upah</th>
                <th class="text-right">Rincian</th>
              </tr>
            </thead>
            <tbody>
              ${items.map((it) => `
                <tr>
                  <td>
                    <div class="cell-name">
                      <span class="avatar">${escapeHtml((it.nama || '?').charAt(0).toUpperCase())}</span>
                      <span>
                        <strong>${escapeHtml(it.nama)}</strong>
                        <small class="mono">${escapeHtml(it.uid)} ${it.statusKaryawan === 'Nonaktif' ? '· nonaktif' : ''}</small>
                      </span>
                    </div>
                  </td>
                  <td class="num">${formatDesimal(it.hadir)}</td>
                  <td class="num">${formatDesimal(it.izin)}</td>
                  <td class="num">${formatDesimal(it.sakit)}</td>
                  <td class="num">${formatDesimal(it.alpha)}</td>
                  <td class="num">${formatDesimal(it.hariKerja)}</td>
                  <td class="num">${formatDesimal(it.totalLembur)} jam</td>
                  <td class="num strong">${formatRupiah(it.estimasiUpah)}</td>
                  <td class="text-right">
                    <button type="button" class="btn btn--ghost btn--sm" data-expand="${escapeHtml(it.uid)}">${icon('chevron-down', 14)}</button>
                  </td>
                </tr>
                <tr class="row-sub" data-sub="${escapeHtml(it.uid)}" hidden>
                  <td colspan="9">
                    <div class="row row--wrap" style="align-items:flex-start;gap:24px">
                      <div>
                        <strong>Perhitungan:</strong>
                        ${formatDesimal(it.hadir)} hari × ${formatRupiah(it.upahHarian)}
                        + ${formatDesimal(it.totalLembur)} jam × ${formatRupiah(it.tarifLembur)}
                        = <strong>${formatRupiah(it.estimasiUpah)}</strong>
                      </div>
                      <div>
                        <strong>Rincian proyek:</strong>
                        ${it.perProyek && it.perProyek.length
                          ? it.perProyek.map((p) => `<span class="chip" style="margin:2px">${escapeHtml(p.nama)}${p.pelaksana ? ` · ${escapeHtml(p.pelaksana)}` : ''}: ${formatDesimal(p.hariHadir)} hari / ${formatDesimal(p.totalLembur)} jam</span>`).join('')
                          : '<span class="muted">tidak ada absensi</span>'}
                      </div>
                    </div>
                  </td>
                </tr>`).join('')}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td class="num">${formatDesimal(totals.hadir)}</td>
                <td class="num">${formatDesimal(totals.izin)}</td>
                <td class="num">${formatDesimal(totals.sakit)}</td>
                <td class="num">${formatDesimal(totals.alpha)}</td>
                <td class="num">${formatDesimal(totals.hariKerja)}</td>
                <td class="num">${formatDesimal(totals.totalLembur)} jam</td>
                <td class="num">${formatRupiah(totals.estimasiUpah)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div class="table-note">
          ${icon('info', 14)} Hadir/Izin/Sakit/Alpha dihitung berdasarkan jumlah <strong>tanggal</strong> unik, bukan jumlah baris proyek.
          Lembur dijumlahkan dari semua proyek pada hari tersebut. Alpha hanya dihitung bila baris berstatus Alpha diisi manual.
        </div>
      </section>`;

    content.querySelectorAll('[data-expand]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = content.querySelector(`[data-sub="${btn.dataset.expand}"]`);
        if (!row) return;
        row.hidden = !row.hidden;
        btn.innerHTML = row.hidden ? icon('chevron-down', 14) : icon('chevron-up', 14);
      });
    });
  }

  function exportBulanan() {
    const s = state.bulanan;
    if (!s.data) { toast('Tampilkan rekap terlebih dahulu.', 'warning'); return; }
    const data = s.data;
    const rows = [
      ['Rekap Absensi Bulanan'],
      ['Periode', monthLabel(data.periode.bulan, data.periode.tahun)],
      ['Pelaksana', data.filter && data.filter.pelaksana ? data.filter.pelaksana : 'Semua'],
      ['Tarif lembur', data.tarifInfo.keterangan],
      [],
      ['Nama', 'UID', 'Hadir', 'Izin', 'Sakit', 'Alpha', 'Hari Kerja', 'Total Lembur (jam)', 'Upah Harian', 'Tarif Lembur', 'Estimasi Upah', 'Rincian Proyek']
    ];
    (data.items || []).forEach((it) => {
      rows.push([
        it.nama, it.uid, it.hadir, it.izin, it.sakit, it.alpha, it.hariKerja,
        it.totalLembur, it.upahHarian, it.tarifLembur, it.estimasiUpah,
        (it.perProyek || []).map((p) => `${p.nama}: ${p.hariHadir} hari, ${p.totalLembur} jam`).join(' | ')
      ]);
    });
    rows.push([
      'TOTAL', '', data.totals.hadir, data.totals.izin, data.totals.sakit, data.totals.alpha,
      data.totals.hariKerja, data.totals.totalLembur, '', '', data.totals.estimasiUpah, ''
    ]);
    csvDownload(`rekap-bulanan-${s.bulanValue}.csv`, rows);
    toast('Rekap bulanan diexport ke CSV.', 'success');
  }

  /* ============================ PROYEK ============================ */

  function renderProyekPanel() {
    const s = state.proyek;
    panel.innerHTML = `
      <div class="stack">
        <div class="toolbar">
          <div class="toolbar__left">
            <select id="rp-proyek" aria-label="Pilih proyek" style="min-width:230px">
              ${proyekOptions(proyek, s.proyekId, 'Pilih proyek…', ' (selesai)')}
            </select>
            <label class="field" style="flex-direction:row;align-items:center;gap:8px">
              <span>Dari</span>
              <input type="date" id="rp-dari" value="${s.dari}" style="width:auto">
            </label>
            <label class="field" style="flex-direction:row;align-items:center;gap:8px">
              <span>Sampai</span>
              <input type="date" id="rp-sampai" value="${s.sampai}" style="width:auto">
            </label>
            <button type="button" class="btn btn--primary btn--sm" id="rp-load">${icon('refresh', 15)} Tampilkan</button>
          </div>
          <div class="toolbar__right">
            <button type="button" class="btn btn--secondary btn--sm" id="rp-export">${icon('download', 15)} Export CSV</button>
          </div>
        </div>
        <div id="rp-content"></div>
      </div>`;

    panel.querySelector('#rp-load').addEventListener('click', loadProyek);
    panel.querySelector('#rp-export').addEventListener('click', exportProyek);

    if (s.data) drawProyek();
    else {
      panel.querySelector('#rp-content').innerHTML = emptyState(
        'Pilih proyek & rentang tanggal',
        'Rekap per proyek menampilkan hari hadir, total lembur, dan estimasi upah pada proyek tersebut.',
        'briefcase'
      );
    }
  }

  async function loadProyek() {
    const content = panel.querySelector('#rp-content');
    if (!content) return;
    const s = state.proyek;
    s.proyekId = panel.querySelector('#rp-proyek').value;
    s.dari = panel.querySelector('#rp-dari').value;
    s.sampai = panel.querySelector('#rp-sampai').value;

    if (!s.proyekId) { toast('Pilih proyek terlebih dahulu.', 'warning'); return; }
    if (!s.dari || !s.sampai) { toast('Lengkapi rentang tanggal.', 'warning'); return; }
    if (s.dari > s.sampai) { toast('Tanggal awal harus sebelum tanggal akhir.', 'warning'); return; }

    setLoading(content, 'Menghitung rekap proyek…');
    try {
      s.data = await api('absensi.rekapProyek', { proyekId: s.proyekId, dari: s.dari, sampai: s.sampai });
      drawProyek();
    } catch (err) {
      content.innerHTML = errorPanel(err.message);
    }
  }

  function drawProyek() {
    const content = panel.querySelector('#rp-content');
    const s = state.proyek;
    if (!content || !s.data) return;
    const data = s.data;
    const items = data.items || [];

    content.innerHTML = `
      <section class="card card--flush">
        <div class="card__head" style="padding:16px 16px 0;margin-bottom:10px">
          <div>
            <h3>${escapeHtml(data.proyek.nama)} ${badge(data.proyek.status)}</h3>
            <p>${escapeHtml(data.proyek.idProyek)} · ${escapeHtml(data.proyek.pelaksana || '-')} · ${escapeHtml(data.proyek.lokasi || '-')} · ${formatDateId(data.periode.dari)} – ${formatDateId(data.periode.sampai)}</p>
          </div>
          <span class="chip">${icon('users', 14)} ${items.length} karyawan</span>
        </div>
        ${items.length ? `<div class="table-wrap">
          <table class="table table--compact">
            <thead>
              <tr>
                <th>Karyawan</th>
                <th class="num">Hari Hadir</th>
                <th class="num">Total Lembur</th>
                <th class="num">Estimasi Upah</th>
              </tr>
            </thead>
            <tbody>
              ${items.map((it) => `<tr>
                <td>
                  <strong>${escapeHtml(it.nama)}</strong>
                  <div class="small muted mono">${escapeHtml(it.uid)}</div>
                </td>
                <td class="num">${formatDesimal(it.hariHadir)}</td>
                <td class="num">${formatDesimal(it.totalLembur)} jam</td>
                <td class="num strong">${formatRupiah(it.estimasiUpah)}</td>
              </tr>`).join('')}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td class="num">${formatDesimal(data.totals.hariHadir)}</td>
                <td class="num">${formatDesimal(data.totals.totalLembur)} jam</td>
                <td class="num">${formatRupiah(data.totals.estimasiUpah)}</td>
              </tr>
            </tfoot>
          </table>
        </div>` : emptyState('Belum ada absensi proyek ini', 'Tidak ada data pada rentang tanggal yang dipilih.', 'calendar')}
        <div class="table-note">${icon('info', 14)} ${escapeHtml(data.tarifInfo.keterangan)} Estimasi = hari hadir × upah harian + jam lembur × tarif lembur.</div>
      </section>`;
  }

  function exportProyek() {
    const s = state.proyek;
    if (!s.data) { toast('Tampilkan rekap proyek terlebih dahulu.', 'warning'); return; }
    const data = s.data;
    const rows = [
      ['Rekap Proyek'],
      ['Proyek', data.proyek.nama, data.proyek.idProyek],
      ['Pelaksana', data.proyek.pelaksana || '-'],
      ['Lokasi', data.proyek.lokasi || '-'],
      ['Periode', `${data.periode.dari} s.d. ${data.periode.sampai}`],
      ['Tarif lembur', data.tarifInfo.keterangan],
      [],
      ['Nama', 'UID', 'Hari Hadir', 'Total Lembur (jam)', 'Upah Harian', 'Tarif Lembur', 'Estimasi Upah']
    ];
    (data.items || []).forEach((it) => {
      rows.push([it.nama, it.uid, it.hariHadir, it.totalLembur, it.upahHarian, it.tarifLembur, it.estimasiUpah]);
    });
    rows.push(['TOTAL', '', data.totals.hariHadir, data.totals.totalLembur, '', '', data.totals.estimasiUpah]);
    csvDownload(`rekap-proyek-${data.proyek.idProyek}-${s.dari}-${s.sampai}.csv`, rows);
    toast('Rekap proyek diexport ke CSV.', 'success');
  }

  renderTab();
}
