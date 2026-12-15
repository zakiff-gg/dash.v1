# Cara Menambah Menu / Modul Baru (v1.1+)

Arsitektur dirancang agar penambahan fitur tidak menyentuh inti aplikasi.
Ada dua sisi: **frontend** (file modul + registry menu) dan **backend** (file modul + registry route).

---

## A. Menambah menu frontend

### 1. Buat file modul

Contoh `js/modules/laporan.js`:

```js
import { api } from '../api.js';
import { setLoading, errorPanel, emptyState, toast } from '../ui.js';
import { escapeHtml, formatRupiah } from '../utils.js';
import { icon } from '../icons.js';

export async function render(container, ctx) {
  setLoading(container, 'Memuat laporan…');
  let data;
  try {
    data = await api('laporan.list', { bulan: 12, tahun: 2026 });
  } catch (err) {
    container.innerHTML = errorPanel(err.message);
    return;
  }

  container.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div><h2>Laporan Baru</h2><p>Deskripsi singkat menu.</p></div>
        <button class="btn btn--primary" id="l-refresh">${icon('refresh', 16)} Muat ulang</button>
      </div>
      <section class="card">
        ${data.items.length
          ? `<p>Total: ${formatRupiah(data.total)}</p>`
          : emptyState('Belum ada data')}
      </section>
    </div>`;

  container.querySelector('#l-refresh').addEventListener('click', () => render(container, ctx));

  // Opsional: kembalikan fungsi cleanup jika memakai interval/listener global.
  // return () => clearInterval(timer);
}
```

Konvensi:

- `render(container, ctx)` — `ctx.param` berisi segmen kedua hash (`#/karyawan/SSP-0001`),
  `ctx.query` berisi query string, `ctx.setTitle('…')` untuk mengubah judul header.
- Modul **tidak perlu** menangani menu/sidebar; router yang mengurus.
- Gunakan komponen dari `ui.js` (`openModal`, `confirmDialog`, `toast`, `renderPager`, `badge`,
  `emptyState`, `applyFieldErrors`) dan format dari `utils.js`.

### 2. Daftarkan di registry menu

Edit `js/menu.js` — satu-satunya tempat daftar menu:

```js
{
  id: 'laporan',
  label: 'Laporan',
  icon: 'chart',
  module: 'laporan'
}
```

Untuk sub-menu:

```js
{
  id: 'absensi',
  label: 'Absensi',
  icon: 'clock',
  children: [
    // ...
    { id: 'laporan', label: 'Laporan Baru', icon: 'chart', module: 'laporan' }
  ]
}
```

- `id` = route (`#/laporan`).
- `module` = nama file di `js/modules/` tanpa `.js`.
- `icon` = nama ikon di `js/icons.js` (tambahkan path SVG baru bila perlu).

Selesai. Tidak perlu mengubah `router.js`, `main.js`, atau CSS bila memakai komponen yang ada.

> **Mode offline:** tambahkan file modul baru ke daftar `PRECACHE` di `sw.js`, lalu naikkan
> `CACHE_VERSION` agar modul ikut tersedia saat offline dan cache lama dibuang.

---

## B. Menambah action backend

### 1. Buat file modul `.gs`

Contoh `apps-script/modules/laporan.gs`:

```js
var LAPORAN_CACHE_ = 'laporan_list';

function laporanList_(payload) {
  var bulan = parseInt(payload.bulan, 10);
  var tahun = parseInt(payload.tahun, 10);
  if (!(bulan >= 1 && bulan <= 12)) throw appError_('VALIDASI', 'Bulan tidak valid.');

  var range = monthRange_(bulan, tahun);
  var absensi = readAbsensiRows_().filter(function (r) {
    return r.tanggal >= range.dari && r.tanggal <= range.sampai;
  });

  // Gunakan helper batch read (readTable_) — jangan getValue per sel.
  var items = absensi.map(function (r) {
    return { uid: r.uid, tanggal: r.tanggal, lembur: r.jamLembur };
  });

  return { items: items, total: items.length, periode: range };
}

function laporanReset_() {
  return withLock_(function () {
    invalidateCache_(LAPORAN_CACHE_);
    return { ok: true };
  });
}
```

Aturan backend:

- **Sanitasi & validasi semua input** dengan helper di `lib/validate.gs`
  (`requireText_`, `requireNumber_`, `requireDateKey_`, `requireEnum_`, `requireUid_`, dll).
  Frontend hanya membantu UX, bukan pengaman.
- **Tulis** selalu di dalam `withLock_()`. Baca massal dengan `readTable_()`, tulis massal dengan
  `appendRows_()` / `writeRow_()` — hindari `getValue()`/`setValue()` per sel.
- ID berurutan memakai `generate*_()` / `nextSequence_()` di dalam lock.
- Cache daftar yang jarang berubah dengan `cachedJson_(entity, producer)`, dan panggil
  `invalidateCache_(entity)` setelah ada perubahan.
- Lembar waktu: request Web App maksimal ±6 menit. Untuk proses besar, pecah per batch.

### 2. Daftarkan di router

Edit `apps-script/router.gs`:

```js
'laporan.list': { auth: true, handler: laporanList_ },
'laporan.reset': { auth: true, handler: laporanReset_ }
```

`auth: true` wajib untuk data sensitif. Handler menerima `(payload, session)`.

### 3. Update dokumentasi & versi

- Tambahkan action ke `docs/API.md`.
- Naikkan versi di:
  - `js/config.js` → `APP_VERSION`
  - `sw.js` → `CACHE_VERSION`
  - `README.md` / judul versi
  - (opsional) Script Property `APP_VERSION`
- Deploy ulang: Apps Script → **Deploy → Manage deployments → Edit → New version**.
- Frontend: commit & push; GitHub Pages otomatis memperbarui.

---

## C. Menambah sheet / entitas baru

1. Tambahkan nama sheet & header di `apps-script/config.gs` (`SHEET_NAMES_`, `HEADERS_`).
2. Tambahkan format kolom teks di `apps-script/setup.gs` (`TEXT_COLUMNS_`) bila perlu.
3. Jalankan `setupSpreadsheet()` lagi — sheet baru dibuat; sheet lama tidak ditimpa
   (hanya diberi peringatan bila header berbeda).
4. Tambahkan validasi, modul, route, menu, dan dokumentasi.

> Setup bersifat idempotent: header hanya ditulis bila sheet masih kosong. Jangan mengubah
> urutan/nama header yang sudah berisi data tanpa migrasi manual.

---

## D. Checklist modul baru

- [ ] File frontend `js/modules/xxx.js` mengekspor `render`.
- [ ] Entri menu di `js/menu.js` (label, ikon, module).
- [ ] File modul baru ditambahkan ke `PRECACHE` di `sw.js`; `CACHE_VERSION` dinaikkan.
- [ ] File backend `apps-script/modules/xxx.gs` + route di `router.gs`.
- [ ] Validasi backend lengkap & sanitasi teks.
- [ ] Lock untuk operasi tulis; batch read/write.
- [ ] Cache + invalidasi bila mengembalikan daftar.
- [ ] Respons mengikuti envelope (`ok_` / `appError_`).
- [ ] Aksi destruktif memakai soft delete / entri pembalik + konfirmasi UI.
- [ ] Format angka/tanggal Indonesia di frontend.
- [ ] Dokumentasi API & panduan diperbarui; versi dinaikkan.
- [ ] Deploy versi baru Apps Script + push frontend.
