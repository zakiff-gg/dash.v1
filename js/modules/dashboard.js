/**
 * modules/dashboard.js — beranda ringkasan.
 */
import { api } from '../api.js';
import { setLoading, errorPanel } from '../ui.js';
import { icon } from '../icons.js';
import { formatDesimal, formatRupiah, formatDateLongId, todayKey } from '../utils.js';

function statCard({ label, value, meta, iconName, href }) {
  return `<a class="stat-card" href="${href}">
    <div class="stat-card__top">
      <span class="stat-card__label">${label}</span>
      <span class="stat-card__icon">${icon(iconName, 17)}</span>
    </div>
    <span class="stat-card__value">${value}</span>
    <span class="stat-card__meta">${meta}</span>
  </a>`;
}

export async function render(container) {
  setLoading(container, 'Memuat ringkasan…');

  let data;
  try {
    data = await api('dashboard.summary');
  } catch (err) {
    container.innerHTML = errorPanel(err.message);
    return;
  }

  container.innerHTML = `
    <div class="stack">
      <section class="hero-card">
        <div>
          <h2>Selamat datang kembali 👋</h2>
          <p>${formatDateLongId(data.tanggal || todayKey())} · semua data operasional ada di satu dashboard.</p>
        </div>
        <div class="hero-actions">
          <a class="btn btn--primary" href="#/absensi-harian">${icon('calendar', 16)} Input Absensi</a>
          <a class="btn btn--secondary" href="#/karyawan">${icon('users', 16)} Data Karyawan</a>
        </div>
      </section>

      <section class="stat-grid">
        ${statCard({
          label: 'Karyawan Aktif',
          value: formatDesimal(data.karyawanAktif),
          meta: `Dari ${formatDesimal(data.karyawanTotal)} karyawan terdaftar`,
          iconName: 'users',
          href: '#/karyawan'
        })}
        ${statCard({
          label: 'Hadir Hari Ini',
          value: formatDesimal(data.hadirHariIni),
          meta: 'Karyawan dengan status Hadir',
          iconName: 'user-check',
          href: '#/absensi-harian'
        })}
        ${statCard({
          label: 'Proyek Aktif',
          value: formatDesimal(data.proyekAktif),
          meta: [
            `Dari ${formatDesimal(data.proyekTotal)} proyek terdaftar`,
            ...(data.proyekPerPelaksana || []).map((p) => `${p.pelaksana === 'Mandor Khayat' ? 'Mandor' : 'PT SSP'}: ${formatDesimal(p.aktif)} aktif`)
          ].join(' · '),
          iconName: 'briefcase',
          href: '#/proyek'
        })}
        ${statCard({
          label: 'Lembur Bulan Ini',
          value: `${formatDesimal(data.totalLemburBulanIni)} jam`,
          meta: 'Akumulasi seluruh proyek',
          iconName: 'clock',
          href: '#/absensi-rekap'
        })}
        ${statCard({
          label: 'Saldo Bon',
          value: formatRupiah(data.totalSaldoBon),
          meta: data.jumlahKaryawanSaldoBon
            ? `Belum lunas pada ${formatDesimal(data.jumlahKaryawanSaldoBon)} karyawan`
            : 'Tidak ada bon berjalan',
          iconName: 'wallet',
          href: '#/bon'
        })}
        ${statCard({
          label: 'Saldo Gantungan',
          value: formatRupiah(data.totalSaldoGantungan || 0),
          meta: data.jumlahKaryawanGantungan
            ? `${formatDesimal(data.jumlahKaryawanGantungan)} karyawan · ${formatDesimal(data.totalHariGantungan || 0)} hari (catatan terpisah)`
            : 'Tidak ada gantungan aktif',
          iconName: 'lock',
          href: '#/gantungan'
        })}
      </section>

      <div class="grid-2">
        <section class="card">
          <div class="card__head">
            <div>
              <h3>Alur kerja harian</h3>
              <p>Urutan singkat agar data absensi &amp; upah tetap rapi.</p>
            </div>
          </div>
          <div class="stack" style="gap:12px">
            <div class="inline-note">
              ${icon('info', 18)}
              <div>
                <strong>1. Pastikan master proyek sudah benar.</strong><br>
                Hanya proyek berstatus <em>Aktif</em> yang muncul di form absensi.
                <a href="#/proyek">Kelola proyek</a>
              </div>
            </div>
            <div class="inline-note">
              ${icon('calendar', 18)}
              <div>
                <strong>2. Isi absensi harian per tanggal &amp; proyek.</strong><br>
                Gunakan input massal untuk mengisi banyak karyawan sekaligus, lalu isi jam lembur manual.
                <a href="#/absensi-harian">Buka absensi</a>
              </div>
            </div>
            <div class="inline-note">
              ${icon('chart', 18)}
              <div>
                <strong>3. Periksa rekap sebelum bayar upah.</strong><br>
                Rekap bulanan menampilkan hari hadir, total lembur, dan estimasi upah.
                <a href="#/absensi-rekap">Lihat rekap</a>
              </div>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card__head">
            <div>
              <h3>Catatan operasional</h3>
              <p>Pengingat singkat untuk admin.</p>
            </div>
          </div>
          <div class="stack" style="gap:12px">
            <div class="inline-note inline-note--warning">
              ${icon('alert-triangle', 18)}
              <div>
                <strong>Koreksi tanpa hapus data.</strong><br>
                Karyawan cukup dinonaktifkan, proyek diubah statusnya, dan kesalahan bon dikoreksi lewat entri Pembatalan.
              </div>
            </div>
            <div class="inline-note inline-note--muted">
              ${icon('wallet', 18)}
              <div>
                <strong>Bon &amp; pelunasan tercatat terpisah.</strong><br>
                Saldo dihitung otomatis: total bon dikurangi pelunasan dan pembatalan.
                <a href="#/bon">Lihat bon</a>
              </div>
            </div>
            <div class="inline-note inline-note--muted">
              ${icon('shield', 18)}
              <div>
                <strong>Data sensitif hanya untuk admin.</strong><br>
                NIK dan dokumen karyawan hanya dapat diakses setelah login.
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>`;
}
