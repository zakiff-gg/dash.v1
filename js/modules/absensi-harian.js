/**
 * modules/absensi-harian.js — absensi per tanggal, input massal, koreksi manual.
 */
import { api } from '../api.js';
import {
  setLoading, errorPanel, emptyState, badge, openModal, setBusy, toast, showFormAlert
} from '../ui.js';
import { icon } from '../icons.js';
import { escapeHtml, initials, formatDesimal, formatDateLongId, todayKey, sum, clamp } from '../utils.js';

const STATUS_OPTIONS = ['Hadir', 'Izin', 'Sakit', 'Alpha'];

function statusOptions(selected) {
  return STATUS_OPTIONS.map((s) => `<option value="${s}"${s === selected ? ' selected' : ''}>${s}</option>`).join('');
}

function proyekOptions(proyekList, selected, placeholder) {
  const groups = new Map();
  proyekList.forEach((p) => {
    const key = p.pelaksana || 'Lainnya';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  });
  let html = placeholder ? `<option value="">${escapeHtml(placeholder)}</option>` : '';
  groups.forEach((list, pelaksana) => {
    html += `<optgroup label="${escapeHtml(pelaksana)}">`;
    html += list.map((p) => `<option value="${p.idProyek}"${p.idProyek === selected ? ' selected' : ''}>${escapeHtml(p.idProyek + ' · ' + p.nama)}${p.status === 'Selesai' ? ' (Selesai)' : ''}</option>`).join('');
    html += '</optgroup>';
  });
  return html;
}

export async function render(container) {
  setLoading(container, 'Memuat data absensi…');

  let proyekAll = [];
  let karyawanAktif = [];
  try {
    const [proyekRes, karyawanRes] = await Promise.all([
      api('proyek.list'),
      api('karyawan.list', { status: 'Aktif' })
    ]);
    proyekAll = proyekRes.items || [];
    karyawanAktif = karyawanRes.items || [];
  } catch (err) {
    container.innerHTML = errorPanel(err.message);
    return;
  }

  const state = {
    tanggal: todayKey(),
    proyekId: '',
    data: null
  };
  const proyekAktif = proyekAll.filter((p) => p.status === 'Aktif');

  container.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div>
          <h2>Absensi Harian</h2>
          <p>Catat kehadiran per tanggal dan per proyek. Jam lembur diisi manual oleh admin.</p>
        </div>
        <div class="row gap-8">
          <button type="button" class="btn btn--secondary" id="a-manual">${icon('plus', 16)} Input Manual</button>
          <button type="button" class="btn btn--primary" id="a-bulk">${icon('clipboard', 16)} Input Massal</button>
        </div>
      </div>

      <div class="toolbar">
        <div class="toolbar__left">
          <label class="field" style="flex-direction:row;align-items:center;gap:8px">
            <span style="white-space:nowrap">Tanggal</span>
            <input type="date" id="a-date" value="${state.tanggal}" style="width:auto">
          </label>
          <select id="a-proyek" aria-label="Filter proyek" style="min-width:220px">
            ${proyekOptions(proyekAktif, '', 'Semua proyek')}
          </select>
        </div>
        <div class="toolbar__right">
          <button type="button" class="btn btn--ghost btn--sm" id="a-refresh">${icon('refresh', 15)} Muat ulang</button>
        </div>
      </div>

      <div id="a-summary"></div>
      <section class="card card--flush">
        <div id="a-table"></div>
        <div class="table-note">
          ${icon('info', 14)} Satu karyawan boleh dicatat di beberapa proyek pada tanggal yang sama.
          Isi <strong>jam masuk dan jam pulang</strong> untuk 1 hari penuh; hanya salah satu = <strong>1/2 hari</strong>.
          Lembur dijumlahkan per hari pada rekap. Baris <strong>Belum absen</strong> berarti belum ada data untuk proyek tersebut.
        </div>
      </section>
    </div>`;

  const tableArea = container.querySelector('#a-table');
  const summaryArea = container.querySelector('#a-summary');
  const dateInput = container.querySelector('#a-date');
  const proyekSelect = container.querySelector('#a-proyek');

  async function load() {
    setLoading(tableArea, 'Memuat absensi…');
    summaryArea.innerHTML = '';
    try {
      state.data = await api('absensi.harian', { tanggal: state.tanggal, proyekId: state.proyekId });
      draw();
    } catch (err) {
      tableArea.innerHTML = errorPanel(err.message);
    }
  }

  function draw() {
    const data = state.data;
    if (!data) return;
    const rows = data.rows || [];
    const ringkasan = data.ringkasan || {};

    summaryArea.innerHTML = `<div class="row row--wrap gap-8">
      <span class="chip">${icon('calendar', 14)} <strong>${formatDateLongId(data.tanggal)}</strong></span>
      <span class="chip">Karyawan: <strong>${formatDesimal(ringkasan.totalKaryawan || 0)}</strong></span>
      <span class="chip">Sudah absen: <strong>${formatDesimal(ringkasan.sudahAbsen || 0)}</strong></span>
      <span class="chip">Belum absen: <strong>${formatDesimal(ringkasan.belumAbsen || 0)}</strong></span>
      <span class="chip">Total lembur: <strong>${formatDesimal(ringkasan.totalLembur || 0)} jam</strong></span>
    </div>`;

    if (!rows.length) {
      tableArea.innerHTML = emptyState(
        'Belum ada karyawan aktif',
        'Tambahkan atau aktifkan karyawan terlebih dahulu, lalu isi absensi.',
        'users'
      );
      return;
    }

    const groups = [];
    let current = null;
    rows.forEach((row, idx) => {
      if (!current || current.uid !== row.uid) {
        current = { uid: row.uid, rows: [] };
        groups.push(current);
      }
      current.rows.push({ ...row, idx });
    });

    tableArea.innerHTML = `<div class="table-wrap">
      <table class="table table--compact">
        <thead>
          <tr>
            <th>Karyawan</th>
            <th>Proyek</th>
            <th>Status</th>
            <th class="num">Hari</th>
            <th>Masuk</th>
            <th>Pulang</th>
            <th class="num">Lembur</th>
            <th>Keterangan</th>
            <th class="text-right">Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${groups.map((group) => {
            const totalLembur = sum(group.rows, (r) => r.jamLembur);
            const first = group.rows[0];
            return group.rows.map((row, i) => `
              <tr>
                ${i === 0 ? `<td rowspan="${group.rows.length}" style="vertical-align:top">
                  <div class="cell-name">
                    <span class="avatar">${escapeHtml(initials(row.nama))}</span>
                    <span>
                      <strong>${escapeHtml(row.nama)}</strong>
                      <small class="mono">${escapeHtml(row.uid)}</small>
                      <small>${badge(row.statusKaryawan)}${group.rows.length > 1 ? ` <span class="badge badge--primary">${group.rows.length} proyek</span>` : ''}</small>
                      <small>Lembur hari ini: <strong>${formatDesimal(totalLembur)} jam</strong></small>
                    </span>
                  </div>
                </td>` : ''}
                <td>${row.proyekId ? `<span class="mono small">${escapeHtml(row.proyekId)}</span><br><span class="small">${escapeHtml(row.proyekNama || '-')}</span>${row.proyekPelaksana ? `<br><span class="small muted">${escapeHtml(row.proyekPelaksana)}</span>` : ''}` : '<span class="small muted">Belum dipilih</span>'}</td>
                <td>${row.belumAbsen ? badge('Belum absen') : badge(row.status)}</td>
                <td class="num">${row.belumAbsen || !row.hariKredit ? '—' : (row.hariKredit === 0.5 ? '1/2' : formatDesimal(row.hariKredit))}</td>
                <td class="nowrap">${escapeHtml(row.jamMasuk || '—')}</td>
                <td class="nowrap">${escapeHtml(row.jamPulang || '—')}</td>
                <td class="num">${row.jamLembur ? `${formatDesimal(row.jamLembur)} j` : '—'}</td>
                <td style="max-width:200px"><span class="small muted">${escapeHtml(row.keterangan || '-')}</span></td>
                <td>
                  <div class="cell-actions">
                    <button type="button" class="btn ${row.belumAbsen ? 'btn--secondary' : 'btn--ghost'} btn--sm" data-row-idx="${row.idx}">
                      ${row.belumAbsen ? `${icon('plus', 14)} Isi` : `${icon('edit', 14)} Edit`}
                    </button>
                  </div>
                </td>
              </tr>`).join('');
          }).join('')}
        </tbody>
      </table>
    </div>`;

    tableArea.querySelectorAll('[data-row-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = state.data.rows[Number(btn.dataset.rowIdx)];
        if (row) openAbsensiForm(row);
      });
    });
  }

  function openAbsensiForm(row) {
    const isEdit = !!row && !row.belumAbsen;
    const currentProyek = row ? row.proyekId : (state.proyekId || '');
    const pilihanProyek = proyekAll.filter((p) => p.status === 'Aktif' || p.idProyek === currentProyek);
    const karyawanPilihan = karyawanAktif.slice();
    if (row && row.uid && !karyawanPilihan.some((k) => k.uid === row.uid)) {
      karyawanPilihan.push({ uid: row.uid, nama: row.nama });
    }

    const modal = openModal({
      title: isEdit ? 'Koreksi Absensi' : 'Input Absensi',
      subtitle: row && row.uid ? `${row.uid} · ${row.nama}` : 'Pilih karyawan dan proyek.',
      body: `<form id="a-form" class="form-grid" novalidate>
        <div class="form-alert" hidden></div>
        <label class="field">
          <span>Karyawan <b class="req">*</b></span>
          <select name="uid" required ${isEdit ? 'disabled' : ''}>
            ${karyawanPilihan.map((k) => `<option value="${k.uid}"${row && row.uid === k.uid ? ' selected' : ''}>${escapeHtml(k.nama + ' · ' + k.uid)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>Tanggal <b class="req">*</b></span>
          <input type="date" name="tanggal" value="${escapeHtml(row ? row.tanggal : state.tanggal)}" required>
        </label>
        <label class="field">
          <span>Proyek <b class="req">*</b></span>
          <select name="proyekId" required>
            ${proyekOptions(pilihanProyek, currentProyek, 'Pilih proyek…')}
          </select>
        </label>
        <label class="field">
          <span>Status <b class="req">*</b></span>
          <select name="status" required>${statusOptions(row && !row.belumAbsen ? row.status : 'Hadir')}</select>
        </label>
        <label class="field">
          <span>Jam masuk</span>
          <input type="time" name="jamMasuk" value="${escapeHtml(row ? row.jamMasuk : '')}">
        </label>
        <label class="field">
          <span>Jam pulang</span>
          <input type="time" name="jamPulang" value="${escapeHtml(row ? row.jamPulang : '')}">
          <span class="hint">Isi masuk &amp; pulang = 1 hari. Hanya salah satu = 1/2 hari.</span>
        </label>
        <label class="field">
          <span>Jam lembur</span>
          <input type="number" name="jamLembur" min="0" max="12" step="0.5" value="${row ? Number(row.jamLembur) || 0 : 0}">
          <span class="hint">Desimal, contoh 1.5. Maksimal 12 jam. Hanya untuk status Hadir.</span>
        </label>
        <label class="field span-2">
          <span>Keterangan</span>
          <input type="text" name="keterangan" maxlength="250" value="${escapeHtml(row ? row.keterangan : '')}" placeholder="Opsional">
        </label>
      </form>`,
      footer: `<button type="button" class="btn btn--secondary" data-modal-close>Batal</button>
        <button type="submit" form="a-form" class="btn btn--primary" id="a-save">${icon('save', 16)} Simpan</button>`
    });

    const form = modal.root.querySelector('#a-form');
    const save = modal.root.querySelector('#a-save');
    const statusField = form.status;
    const lemburField = form.jamLembur;

    function syncLembur() {
      const hadir = statusField.value === 'Hadir';
      lemburField.disabled = !hadir;
      if (!hadir) lemburField.value = '0';
    }
    statusField.addEventListener('change', syncLembur);
    syncLembur();

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      showFormAlert(modal.root, '');

      const uid = isEdit ? row.uid : form.uid.value;
      const tanggal = form.tanggal.value;
      const proyekId = form.proyekId.value;
      const status = form.status.value;
      const jamMasuk = form.jamMasuk.value;
      const jamPulang = form.jamPulang.value;
      const jamLembur = Number(form.jamLembur.value || 0);
      const keterangan = form.keterangan.value.trim();

      if (!uid) { showFormAlert(modal.root, 'Pilih karyawan terlebih dahulu.'); return; }
      if (!tanggal) { showFormAlert(modal.root, 'Tanggal wajib diisi.'); return; }
      if (!proyekId) { showFormAlert(modal.root, 'Proyek wajib dipilih.'); return; }
      if (jamLembur < 0 || jamLembur > 12) { showFormAlert(modal.root, 'Jam lembur harus antara 0 dan 12.'); return; }

      setBusy(save, true);
      try {
        await api('absensi.upsert', {
          uid, tanggal, proyekId, status, jamMasuk, jamPulang, jamLembur, keterangan
        });
        toast('Absensi berhasil disimpan.', 'success');
        modal.close();
        await load();
      } catch (err) {
        showFormAlert(modal.root, err.message);
      } finally {
        setBusy(save, false);
      }
    });
  }

  function openBulkModal() {
    const pilihan = proyekAktif.slice();
    if (!pilihan.length) {
      toast('Belum ada proyek aktif. Tambahkan proyek terlebih dahulu.', 'warning');
      return;
    }

    let bulkRows = [];

    const modal = openModal({
      title: 'Input Massal Absensi',
      subtitle: 'Pilih proyek, centang karyawan, lalu simpan sekaligus.',
      size: 'xl',
      body: `<div class="form-grid" style="margin-bottom:14px">
          <label class="field">
            <span>Tanggal</span>
            <input type="date" id="b-date" value="${state.tanggal}">
          </label>
          <label class="field">
            <span>Proyek <b class="req">*</b></span>
            <select id="b-proyek">
              ${proyekOptions(pilihan, state.proyekId, 'Pilih proyek…')}
            </select>
          </label>
        </div>
        <div id="b-alert" class="form-alert" hidden></div>
        <div id="b-rows"><div class="loading-block"><span class="spinner"></span><p>Pilih proyek untuk memuat karyawan…</p></div></div>`,
      footer: `<button type="button" class="btn btn--ghost btn--sm" id="b-check-all">${icon('check', 14)} Centang yang belum absen</button>
        <span style="flex:1"></span>
        <button type="button" class="btn btn--secondary" data-modal-close>Batal</button>
        <button type="button" class="btn btn--primary" id="b-save">${icon('save', 16)} Simpan Terpilih</button>`
    });

    const rowsArea = modal.root.querySelector('#b-rows');
    const alertEl = modal.root.querySelector('#b-alert');
    const saveBtn = modal.root.querySelector('#b-save');
    const proyekSelectEl = modal.root.querySelector('#b-proyek');
    const dateEl = modal.root.querySelector('#b-date');

    function bindRowToggles() {
      rowsArea.querySelectorAll('tr[data-b-row]').forEach((tr) => {
        const status = tr.querySelector('[data-b-status]');
        const lembur = tr.querySelector('[data-b-lembur]');
        if (!status || !lembur) return;
        const sync = () => {
          const hadir = status.value === 'Hadir';
          lembur.disabled = !hadir;
          if (!hadir) lembur.value = '0';
        };
        status.addEventListener('change', sync);
        sync();
      });
    }

    function renderBulkRows(rows, tanggal, proyekNama) {
      bulkRows = rows;
      if (!rows.length) {
        rowsArea.innerHTML = emptyState('Tidak ada karyawan aktif', 'Tambahkan karyawan terlebih dahulu.', 'users');
        return;
      }

      const belum = rows.filter((r) => r.belumAbsen).length;
      rowsArea.innerHTML = `<div class="row row--between row--wrap" style="margin-bottom:8px">
        <span class="small muted">${escapeHtml(formatDateLongId(tanggal))} · ${escapeHtml(proyekNama)}</span>
        <span class="small muted">${belum} karyawan belum absen di proyek ini</span>
      </div>
      <div class="table-wrap" style="max-height:52vh;overflow:auto;border:1px solid var(--border);border-radius:10px">
        <table class="table table--compact bulk-table">
          <thead>
            <tr>
              <th class="cell-check"><input type="checkbox" id="b-head-check" aria-label="Pilih semua"></th>
              <th>Karyawan</th>
              <th>Status</th>
              <th>Masuk</th>
              <th>Pulang</th>
              <th>Lembur</th>
              <th>Keterangan</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r, idx) => `
              <tr data-b-row="${idx}" data-recorded="${r.belumAbsen ? '0' : '1'}">
                <td class="cell-check">
                  <input type="checkbox" ${r.belumAbsen ? 'checked' : ''} aria-label="Pilih ${escapeHtml(r.nama)}">
                  ${r.belumAbsen ? '' : '<span class="sr-only">sudah tercatat</span>'}
                </td>
                <td>
                  <strong>${escapeHtml(r.nama)}</strong>
                  <div class="small muted mono">${escapeHtml(r.uid)}${r.belumAbsen ? '' : ' · sudah tercatat'}</div>
                </td>
                <td><select data-b-status>${statusOptions(r.belumAbsen ? 'Hadir' : r.status)}</select></td>
                <td><input type="time" data-b-masuk value="${escapeHtml(r.jamMasuk || '')}"></td>
                <td><input type="time" data-b-pulang value="${escapeHtml(r.jamPulang || '')}"></td>
                <td><input type="number" min="0" max="12" step="0.5" data-b-lembur value="${r.belumAbsen ? 0 : Number(r.jamLembur) || 0}" style="width:80px"></td>
                <td><input type="text" maxlength="250" data-b-ket value="${escapeHtml(r.keterangan || '')}" placeholder="Opsional" style="min-width:140px"></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;

      const headCheck = rowsArea.querySelector('#b-head-check');
      if (headCheck) {
        headCheck.addEventListener('change', () => {
          rowsArea.querySelectorAll('tr[data-b-row] input[type="checkbox"]').forEach((chk) => {
            chk.checked = headCheck.checked;
          });
        });
      }
      bindRowToggles();
    }

    async function loadBulk() {
      const proyekId = proyekSelectEl.value;
      const tanggal = dateEl.value;
      alertEl.hidden = true;
      if (!proyekId) {
        rowsArea.innerHTML = `<div class="empty-state">${icon('briefcase', 26)}<strong>Pilih proyek</strong><p>Data karyawan akan dimuat setelah proyek dipilih.</p></div>`;
        return;
      }
      rowsArea.innerHTML = `<div class="loading-block"><span class="spinner"></span><p>Memuat karyawan…</p></div>`;
      try {
        const data = await api('absensi.harian', { tanggal, proyekId });
        const proyek = (data.proyekAktif || proyekAll).find((p) => p.idProyek === proyekId);
        renderBulkRows(data.rows || [], tanggal, proyek ? `${proyek.nama} · ${proyek.pelaksana}` : proyekId);
      } catch (err) {
        rowsArea.innerHTML = `<div class="form-alert">${escapeHtml(err.message)}</div>`;
      }
    }

    proyekSelectEl.addEventListener('change', loadBulk);
    dateEl.addEventListener('change', () => { if (proyekSelectEl.value) loadBulk(); });

    modal.root.querySelector('#b-check-all').addEventListener('click', () => {
      rowsArea.querySelectorAll('tr[data-b-row]').forEach((tr) => {
        const chk = tr.querySelector('input[type="checkbox"]');
        if (chk && tr.dataset.recorded === '0') chk.checked = true;
      });
    });

    saveBtn.addEventListener('click', async () => {
      const proyekId = proyekSelectEl.value;
      const tanggal = dateEl.value;
      alertEl.hidden = true;
      if (!proyekId) { alertEl.textContent = 'Pilih proyek terlebih dahulu.'; alertEl.hidden = false; return; }
      if (!tanggal) { alertEl.textContent = 'Tanggal wajib diisi.'; alertEl.hidden = false; return; }

      const selected = [];
      let invalid = '';
      rowsArea.querySelectorAll('tr[data-b-row]').forEach((tr) => {
        const idx = Number(tr.dataset.bRow);
        const chk = tr.querySelector('input[type="checkbox"]');
        if (!chk || !chk.checked) return;
        const row = bulkRows[idx];
        const jamLembur = Number(tr.querySelector('[data-b-lembur]').value || 0);
        if (jamLembur < 0 || jamLembur > 12) invalid = `Jam lembur ${row.nama} harus antara 0 dan 12.`;
        selected.push({
          uid: row.uid,
          status: tr.querySelector('[data-b-status]').value,
          jamMasuk: tr.querySelector('[data-b-masuk]').value,
          jamPulang: tr.querySelector('[data-b-pulang]').value,
          jamLembur,
          keterangan: tr.querySelector('[data-b-ket]').value
        });
      });

      if (invalid) { alertEl.textContent = invalid; alertEl.hidden = false; return; }
      if (!selected.length) { alertEl.textContent = 'Centang minimal satu karyawan.'; alertEl.hidden = false; return; }

      setBusy(saveBtn, true, 'Menyimpan…');
      try {
        const result = await api('absensi.bulk', { tanggal, proyekId, rows: selected });
        modal.close();
        if (result.errors && result.errors.length) {
          toast(`Tersimpan ${result.tersimpan} baris, ${result.errors.length} baris gagal: ${result.errors[0].message}`, 'warning', 7000);
        } else {
          toast(`${result.tersimpan} baris absensi berhasil disimpan.`, 'success');
        }
        state.tanggal = tanggal;
        dateInput.value = tanggal;
        await load();
      } catch (err) {
        alertEl.textContent = err.message;
        alertEl.hidden = false;
      } finally {
        setBusy(saveBtn, false);
      }
    });

    if (state.proyekId) loadBulk();
  }

  dateInput.addEventListener('change', () => {
    state.tanggal = dateInput.value || todayKey();
    load();
  });
  proyekSelect.addEventListener('change', () => {
    state.proyekId = proyekSelect.value;
    load();
  });
  container.querySelector('#a-refresh').addEventListener('click', load);
  container.querySelector('#a-bulk').addEventListener('click', openBulkModal);
  container.querySelector('#a-manual').addEventListener('click', () => openAbsensiForm(null));

  await load();
}
