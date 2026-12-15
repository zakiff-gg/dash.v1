/**
 * modules/absensi-rekap.js — rekap upah berbentuk tabel grid tanggal + rekap proyek.
 *
 * Aturan tampilan:
 * - ✓  = hadir penuh (jam masuk & jam pulang terisi)
 * - 1/2 = setengah hari (hanya salah satu jam terisi)
 * - I / S / A = Izin / Sakit / Alpha
 * Gajian memakai periode 4 minggu (default 28 hari terakhir) yang bisa diubah.
 */
import { api } from '../api.js';
import { setLoading, errorPanel, emptyState, badge, setBusy, toast, showFormAlert, openModal } from '../ui.js';
import { icon } from '../icons.js';
import {
  escapeHtml, formatRupiah, formatDesimal, formatDateId, todayKey, csvDownload
} from '../utils.js';

const HARI_SINGKAT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function bulanPanjang(key) {
  const bulan = Number(key.slice(5, 7));
  return `${BULAN_PANJANG[bulan - 1] || ''} ${key.slice(0, 4)}`.trim();
}

function kelompokBulan(tanggalList) {
  const groups = [];
  tanggalList.forEach((d) => {
    const key = d.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.jumlah += 1;
    else groups.push({ key, label: bulanPanjang(d), jumlah: 1 });
  });
  return groups;
}

function addDays(key, delta) {
  const d = new Date(key + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(delta || 0));
  return d.toISOString().slice(0, 10);
}

function hariSingkat(key) {
  const d = new Date(key + 'T00:00:00Z');
  return HARI_SINGKAT[d.getUTCDay()] || '';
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

function cellHarian(tipe) {
  switch (tipe) {
    case 'penuh': return '<td class="cell-day" title="Hadir penuh">✓</td>';
    case 'setengah': return '<td class="cell-day cell-day--half" title="Setengah hari">1/2</td>';
    case 'izin': return '<td class="cell-day cell-day--off" title="Izin">I</td>';
    case 'sakit': return '<td class="cell-day cell-day--off" title="Sakit">S</td>';
    case 'alpha': return '<td class="cell-day cell-day--off" title="Alpha">A</td>';
    default: return '<td class="cell-day cell-day--off"></td>';
  }
}

function cellCsv(tipe) {
  if (tipe === 'penuh') return '✓';
  if (tipe === 'setengah') return '1/2';
  if (tipe === 'izin') return 'I';
  if (tipe === 'sakit') return 'S';
  if (tipe === 'alpha') return 'A';
  return '';
}

function selisihHari(dari, sampai) {
  const a = new Date(dari + 'T00:00:00Z').getTime();
  const b = new Date(sampai + 'T00:00:00Z').getTime();
  return Math.round((b - a) / 86400000) + 1;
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

  const today = todayKey();
  const state = {
    tab: 'upah',
    upah: {
      dari: addDays(today, -27),
      sampai: today,
      uid: '',
      proyekId: '',
      pelaksana: '',
      data: null
    },
    proyek: {
      proyekId: (proyek.find((p) => p.status === 'Aktif') || proyek[0] || {}).idProyek || '',
      dari: addDays(today, -27),
      sampai: today,
      data: null
    }
  };

  container.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div>
          <h2>Rekap &amp; Upah</h2>
          <p>Tabel kehadiran per tanggal dan perhitungan upah: (hari × upah) + lembur − potongan bon. Satu periode gajian default 4 minggu (28 hari terakhir).</p>
        </div>
        <div class="tab-bar" id="r-tabs">
          <button type="button" class="tab-btn active" data-tab="upah">Rekap &amp; Upah</button>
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
    if (state.tab === 'upah') renderUpahPanel();
    else renderProyekPanel();
  }

  /* ============================ REKAP & UPAH ============================ */

  function renderUpahPanel() {
    const s = state.upah;
    panel.innerHTML = `
      <div class="stack">
        <div class="toolbar">
          <div class="toolbar__left">
            <label class="field" style="flex-direction:row;align-items:center;gap:8px">
              <span style="white-space:nowrap">Dari</span>
              <input type="date" id="r-dari" value="${s.dari}" style="width:auto">
            </label>
            <label class="field" style="flex-direction:row;align-items:center;gap:8px">
              <span style="white-space:nowrap">Sampai</span>
              <input type="date" id="r-sampai" value="${s.sampai}" style="width:auto">
            </label>
            <select id="r-uid" aria-label="Filter karyawan" style="min-width:170px">
              <option value="">Semua karyawan</option>
              ${karyawan.map((k) => `<option value="${k.uid}"${k.uid === s.uid ? ' selected' : ''}>${escapeHtml(k.nama)}${k.status === 'Nonaktif' ? ' (nonaktif)' : ''}</option>`).join('')}
            </select>
            <select id="r-proyek" aria-label="Filter proyek" style="min-width:170px">
              ${proyekOptions(proyek, s.proyekId, 'Semua proyek', ' (selesai)')}
            </select>
            <select id="r-pelaksana" aria-label="Filter pelaksana" style="min-width:160px">
              <option value="">Semua pelaksana</option>
              ${pelaksanaList.map((pl) => `<option value="${escapeHtml(pl)}"${pl === s.pelaksana ? ' selected' : ''}>${escapeHtml(pl)}</option>`).join('')}
            </select>
            <button type="button" class="btn btn--primary btn--sm" id="r-load">${icon('refresh', 15)} Tampilkan</button>
          </div>
          <div class="toolbar__right">
            <button type="button" class="btn btn--secondary btn--sm" id="r-export">${icon('download', 15)} Export CSV</button>
          </div>
        </div>
        <div id="r-upah-content"></div>
      </div>`;

    panel.querySelector('#r-load').addEventListener('click', loadUpah);
    panel.querySelector('#r-export').addEventListener('click', exportUpah);
    panel.querySelector('#r-dari').addEventListener('change', loadUpah);
    panel.querySelector('#r-sampai').addEventListener('change', loadUpah);
    panel.querySelector('#r-uid').addEventListener('change', loadUpah);
    panel.querySelector('#r-proyek').addEventListener('change', loadUpah);
    panel.querySelector('#r-pelaksana').addEventListener('change', loadUpah);

    if (s.data) drawUpah();
    else {
      panel.querySelector('#r-upah-content').innerHTML = emptyState(
        'Memuat rekap upah',
        'Periode default 28 hari terakhir. Ubah tanggal bila perlu lalu tekan Tampilkan.',
        'chart'
      );
      loadUpah();
    }
  }

  async function loadUpah() {
    const content = panel.querySelector('#r-upah-content');
    if (!content) return;
    const s = state.upah;
    s.dari = panel.querySelector('#r-dari').value;
    s.sampai = panel.querySelector('#r-sampai').value;
    s.uid = panel.querySelector('#r-uid').value;
    s.proyekId = panel.querySelector('#r-proyek').value;
    s.pelaksana = panel.querySelector('#r-pelaksana').value;

    if (!s.dari || !s.sampai) { toast('Lengkapi periode tanggal.', 'warning'); return; }
    if (s.dari > s.sampai) { toast('Tanggal awal harus sebelum tanggal akhir.', 'warning'); return; }
    if (selisihHari(s.dari, s.sampai) > 62) { toast('Periode maksimal 62 hari.', 'warning'); return; }

    setLoading(content, 'Menghitung rekap…');
    try {
      s.data = await api('absensi.rekap', {
        dari: s.dari, sampai: s.sampai, uid: s.uid, proyekId: s.proyekId, pelaksana: s.pelaksana
      });
      drawUpah();
    } catch (err) {
      content.innerHTML = errorPanel(err.message);
    }
  }

  function drawUpah() {
    const content = panel.querySelector('#r-upah-content');
    const s = state.upah;
    if (!content || !s.data) return;
    const data = s.data;
    const items = data.items || [];
    const totals = data.totals || {};
    const tanggalList = data.tanggalList || [];

    if (!items.length) {
      content.innerHTML = emptyState('Belum ada data', 'Tidak ada karyawan yang cocok dengan filter pada periode ini.', 'chart');
      return;
    }

    content.innerHTML = `
      <section class="card card--flush">
        <div class="card__head" style="padding:16px 16px 0;margin-bottom:10px">
          <div>
            <h3>${formatDateId(data.periode.dari)} – ${formatDateId(data.periode.sampai)}</h3>
            <p>${escapeHtml((data.tarifInfo && data.tarifInfo.keterangan) || '')} · ${data.periode.jumlahHari || tanggalList.length} hari</p>
          </div>
          <span class="row row--wrap gap-8">
            ${data.filter && data.filter.pelaksana ? `<span class="chip">${icon('briefcase', 14)} ${escapeHtml(data.filter.pelaksana)}</span>` : ''}
            <span class="chip">${icon('users', 14)} ${items.length} karyawan</span>
          </span>
        </div>
        <div class="table-wrap">
          <table class="table table--compact grid-table">
            <thead>
              <tr>
                <th class="grid-sticky" rowspan="2">Karyawan</th>
                ${kelompokBulan(tanggalList).map((g) => `<th class="day-col month-col" colspan="${g.jumlah}">${escapeHtml(g.label)}</th>`).join('')}
                <th class="num" rowspan="2">Penuh</th>
                <th class="num" rowspan="2">1/2</th>
                <th class="num" rowspan="2">Hari</th>
                <th class="num" rowspan="2">Lembur</th>
                <th class="num" rowspan="2">Upah Kotor</th>
                <th class="num" rowspan="2">Potongan Bon</th>
                <th class="num" rowspan="2">Upah Bersih</th>
              </tr>
              <tr>
                ${tanggalList.map((d) => `<th class="day-col">${Number(d.slice(8, 10))}<small>${hariSingkat(d)}</small></th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${items.map((it) => {
                const harian = it.harian || {};
                return `<tr>
                  <td class="grid-sticky">
                    <strong>${escapeHtml(it.nama)}</strong>
                    <div class="small muted mono">${escapeHtml(it.uid)}${it.statusKaryawan === 'Nonaktif' ? ' · nonaktif' : ''}</div>
                    <div class="small muted">${formatRupiah(it.upahHarian)} / hari</div>
                  </td>
                  ${tanggalList.map((d) => cellHarian(harian[d])).join('')}
                  <td class="num">${formatDesimal(it.hariPenuh)}</td>
                  <td class="num">${formatDesimal(it.hariSetengah)}</td>
                  <td class="num strong">${formatDesimal(it.hariKerja)}</td>
                  <td class="num">${formatDesimal(it.totalLembur)} j</td>
                  <td class="num">${formatRupiah(it.upahKotor)}</td>
                  <td class="num potongan-cell">
                    <button type="button" class="potongan-edit" data-potongan="${escapeHtml(it.uid)}" title="Atur potongan bon">
                      <span>${formatRupiah(it.potonganBon)}</span>
                      <span class="mode ${it.potonganMode === 'manual' ? 'mode--manual' : 'mode--auto'}">${it.potonganMode === 'manual' ? 'manual · ubah' : 'otomatis · ubah'}</span>
                    </button>
                  </td>
                  <td class="num strong">${formatRupiah(it.upahBersih)}</td>
                </tr>`;
              }).join('')}
            </tbody>
            <tfoot>
              <tr>
                <td class="grid-sticky">Total</td>
                ${tanggalList.map(() => '<td class="cell-day"></td>').join('')}
                <td class="num">${formatDesimal(totals.hariPenuh)}</td>
                <td class="num">${formatDesimal(totals.hariSetengah)}</td>
                <td class="num">${formatDesimal(totals.hariKerja)}</td>
                <td class="num">${formatDesimal(totals.totalLembur)} j</td>
                <td class="num">${formatRupiah(totals.upahKotor)}</td>
                <td class="num">${formatRupiah(totals.potonganBon)}</td>
                <td class="num">${formatRupiah(totals.upahBersih)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div class="table-note">
          ${icon('info', 14)}
          <span class="legend-dot" style="color:var(--success)">✓</span> hadir penuh (masuk &amp; pulang) ·
          <span class="legend-dot" style="color:var(--warning)">1/2</span> setengah hari (hanya absen pagi/sore) ·
          <strong>I</strong>/<strong>S</strong>/<strong>A</strong> izin/sakit/alpha.
          Upah bersih = (hari kerja × upah harian) + (jam lembur × tarif lembur) − potongan bon.
          Potongan bon otomatis memakai saldo bon outstanding (Bon − Pelunasan − Pembatalan) dan dapat
          diubah manual per karyawan/periode dengan menekan angka potongan.
          Gantungan dicatat terpisah dan tidak mengurangi angka ini.
        </div>
      </section>`;

    content.querySelectorAll('[data-potongan]').forEach((btn) => {
      btn.addEventListener('click', () => openPotonganModal(btn.dataset.potongan));
    });
  }

  function openPotonganModal(uid) {
    const s = state.upah;
    const data = s.data;
    if (!data) return;
    const it = (data.items || []).find((x) => x.uid === uid);
    if (!it) return;
    const manual = it.potonganMode === 'manual';

    const modal = openModal({
      title: 'Atur Potongan Bon',
      subtitle: `${it.nama} · ${it.uid}`,
      size: 'sm',
      body: `<form id="potongan-form" class="stack" style="gap:12px" novalidate>
        <div class="form-alert" hidden></div>
        <div class="summary-box">
          <span>Saldo bon otomatis</span>
          <strong>${formatRupiah(it.saldoBon)}</strong>
        </div>
        <label class="field">
          <span>Potongan bon (Rp) <b class="req">*</b></span>
          <input type="number" name="jumlah" min="0" step="100" required value="${Number(it.potonganBon) || 0}">
          <span class="hint">Periode ${formatDateId(data.periode.dari)} – ${formatDateId(data.periode.sampai)}. Isi 0 bila bon tidak dipotong pada periode ini.</span>
        </label>
        <label class="field">
          <span>Keterangan (opsional)</span>
          <input type="text" name="keterangan" maxlength="250" value="${escapeHtml(it.potonganKeterangan || '')}" placeholder="Contoh: potongan sesuai kebijakan perusahaan">
        </label>
        <p class="small muted" style="margin:0">
          Upah kotor ${formatRupiah(it.upahKotor)} − potongan = <strong id="potongan-preview">${formatRupiah(it.upahKotor - (Number(it.potonganBon) || 0))}</strong>.
        </p>
      </form>`,
      footer: `${manual ? `<button type="button" class="btn btn--secondary btn--sm" id="potongan-reset">Kembalikan otomatis</button>` : ''}
        <span style="flex:1"></span>
        <button type="button" class="btn btn--secondary" data-modal-close>Batal</button>
        <button type="submit" form="potongan-form" class="btn btn--primary" id="potongan-save">${icon('save', 16)} Simpan</button>`
    });

    const form = modal.root.querySelector('#potongan-form');
    const save = modal.root.querySelector('#potongan-save');
    const reset = modal.root.querySelector('#potongan-reset');

    form.jumlah.addEventListener('input', () => {
      const preview = modal.root.querySelector('#potongan-preview');
      if (preview) preview.textContent = formatRupiah(it.upahKotor - (Number(form.jumlah.value) || 0));
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      showFormAlert(modal.root, '');
      const raw = form.jumlah.value.trim();
      if (raw === '' || !Number.isFinite(Number(raw)) || Number(raw) < 0) {
        showFormAlert(modal.root, 'Jumlah potongan harus berupa angka 0 atau lebih.');
        form.jumlah.focus();
        return;
      }
      setBusy(save, true);
      try {
        await api('absensi.potonganSet', {
          uid: it.uid,
          dari: data.periode.dari,
          sampai: data.periode.sampai,
          jumlah: Math.round(Number(raw)),
          keterangan: form.keterangan.value.trim()
        });
        modal.close();
        toast(`Potongan bon ${it.nama} disimpan.`, 'success');
        await loadUpah();
      } catch (err) {
        showFormAlert(modal.root, err.message);
      } finally {
        setBusy(save, false);
      }
    });

    if (reset) {
      reset.addEventListener('click', async () => {
        setBusy(reset, true);
        try {
          await api('absensi.potonganReset', {
            uid: it.uid,
            dari: data.periode.dari,
            sampai: data.periode.sampai
          });
          modal.close();
          toast(`Potongan bon ${it.nama} kembali otomatis.`, 'success');
          await loadUpah();
        } catch (err) {
          showFormAlert(modal.root, err.message);
          setBusy(reset, false);
        }
      });
    }
  }

  function exportUpah() {
    const s = state.upah;
    if (!s.data) { toast('Tampilkan rekap terlebih dahulu.', 'warning'); return; }
    const data = s.data;
    const tanggalList = data.tanggalList || [];
    const rows = [
      ['Rekap Upah'],
      ['Periode', `${data.periode.dari} s.d. ${data.periode.sampai}`],
      ['Pelaksana', data.filter && data.filter.pelaksana ? data.filter.pelaksana : 'Semua'],
      ['Tarif lembur', (data.tarifInfo && data.tarifInfo.keterangan) || ''],
      [],
      ['Nama', 'UID', ...tanggalList, 'Hari Penuh', 'Setengah', 'Hari Kerja', 'Total Lembur (jam)', 'Upah Harian', 'Tarif Lembur', 'Upah Kotor', 'Saldo Bon', 'Potongan Bon', 'Mode Potongan', 'Keterangan Potongan', 'Upah Bersih']
    ];
    (data.items || []).forEach((it) => {
      const harian = it.harian || {};
      rows.push([
        it.nama, it.uid,
        ...tanggalList.map((d) => cellCsv(harian[d])),
        it.hariPenuh, it.hariSetengah, it.hariKerja,
        it.totalLembur, it.upahHarian, it.tarifLembur, it.upahKotor, it.saldoBon, it.potonganBon,
        it.potonganMode === 'manual' ? 'Manual' : 'Otomatis', it.potonganKeterangan || '', it.upahBersih
      ]);
    });
    rows.push([
      'TOTAL', '',
      ...tanggalList.map(() => ''),
      data.totals.hariPenuh, data.totals.hariSetengah, data.totals.hariKerja,
      data.totals.totalLembur, '', '', data.totals.upahKotor, data.totals.saldoBon,
      data.totals.potonganBon, '', '', data.totals.upahBersih
    ]);
    csvDownload(`rekap-upah-${s.dari}-${s.sampai}.csv`, rows);
    toast('Rekap upah diexport ke CSV.', 'success');
  }

  /* ============================ REKAP PROYEK ============================ */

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
    panel.querySelector('#rp-dari').addEventListener('change', loadProyek);
    panel.querySelector('#rp-sampai').addEventListener('change', loadProyek);
    panel.querySelector('#rp-proyek').addEventListener('change', loadProyek);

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
    if (selisihHari(s.dari, s.sampai) > 62) { toast('Periode maksimal 62 hari.', 'warning'); return; }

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
                <th class="num">Hari Penuh</th>
                <th class="num">1/2</th>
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
                <td class="num">${formatDesimal(it.hariPenuh)}</td>
                <td class="num">${formatDesimal(it.hariSetengah)}</td>
                <td class="num strong">${formatDesimal(it.hariHadir)}</td>
                <td class="num">${formatDesimal(it.totalLembur)} jam</td>
                <td class="num strong">${formatRupiah(it.estimasiUpah)}</td>
              </tr>`).join('')}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td class="num">${formatDesimal(data.totals.hariPenuh)}</td>
                <td class="num">${formatDesimal(data.totals.hariSetengah)}</td>
                <td class="num">${formatDesimal(data.totals.hariHadir)}</td>
                <td class="num">${formatDesimal(data.totals.totalLembur)} jam</td>
                <td class="num">${formatRupiah(data.totals.estimasiUpah)}</td>
              </tr>
            </tfoot>
          </table>
        </div>` : emptyState('Belum ada absensi proyek ini', 'Tidak ada data pada rentang tanggal yang dipilih.', 'calendar')}
        <div class="table-note">${icon('info', 14)} ${escapeHtml((data.tarifInfo && data.tarifInfo.keterangan) || '')} Estimasi = hari kerja × upah harian + jam lembur × tarif lembur (belum dikurangi potongan bon; lihat tab Rekap &amp; Upah).</div>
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
      ['Tarif lembur', (data.tarifInfo && data.tarifInfo.keterangan) || ''],
      [],
      ['Nama', 'UID', 'Hari Penuh', 'Setengah', 'Hari Hadir', 'Total Lembur (jam)', 'Upah Harian', 'Tarif Lembur', 'Estimasi Upah']
    ];
    (data.items || []).forEach((it) => {
      rows.push([
        it.nama, it.uid, it.hariPenuh, it.hariSetengah, it.hariHadir,
        it.totalLembur, it.upahHarian, it.tarifLembur, it.estimasiUpah
      ]);
    });
    rows.push([
      'TOTAL', '', data.totals.hariPenuh, data.totals.hariSetengah,
      data.totals.hariHadir, data.totals.totalLembur, '', '', data.totals.estimasiUpah
    ]);
    csvDownload(`rekap-proyek-${data.proyek.idProyek}-${s.dari}-${s.sampai}.csv`, rows);
    toast('Rekap proyek diexport ke CSV.', 'success');
  }

  renderTab();
}
