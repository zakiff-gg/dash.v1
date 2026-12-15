# Dashboard PT Sirla Sirli Puteri (SSP) — v1.0

Dashboard admin berbahasa Indonesia untuk **PT Sirla Sirli Puteri**, perusahaan kontraktor/supplier.
Frontend statis (HTML/CSS/JavaScript, tanpa build step) + backend Google Apps Script +
database Google Spreadsheet + penyimpanan dokumen Google Drive.

- **Perusahaan:** PT Sirla Sirli Puteri (SSP)
- **Versi aplikasi:** 1.0
- **Frontend:** GitHub Pages (atau hosting statis apa pun)
- **Backend:** Google Apps Script Web App (`doPost` + router `action`)
- **Database:** satu Spreadsheet, satu sheet per entitas
- **Dokumen:** Google Drive, folder per karyawan (`[Root]/Karyawan/[UID] - [Nama]`)

## Fitur v1.0

1. **Beranda** — jumlah karyawan aktif, hadir hari ini, proyek aktif, total lembur bulan ini,
   total saldo bon, total saldo gantungan (catatan terpisah).
2. **Karyawan** — pencarian, filter status, pagination, tambah/edit, nonaktifkan (soft delete).
   **Hanya nama yang wajib**; NIK, no HP, dan upah harian boleh dikosongkan dan diisi kemudian
   (NIK 16 digit unik & no HP Indonesia divalidasi bila diisi). Folder Drive otomatis + unggah/pratinjau/hapus dokumen
   (Pas Foto, KTP, MCU; JPG/PNG/PDF maks 5 MB). Halaman detail: data diri, ringkasan absensi bulan berjalan,
   saldo bon, saldo gantungan.
3. **Absensi**
   - **Absensi Harian** — per tanggal & proyek, status "Belum absen", input/koreksi manual, input massal (batch).
     Absen dua kali sehari: masuk pagi & pulang sore = **1 hari**, hanya salah satu = **1/2 hari**.
   - **Rekap & Upah** — tabel grid tanggal (✓ penuh / 1/2 setengah), periode gajian **4 minggu**
     (default 28 hari terakhir, rentang tanggal bisa diubah), total hari/lembur/upah, rekap per proyek,
     filter per pelaksana, export CSV. Upah bersih = (hari × upah harian) + (jam lembur × tarif lembur)
     − **potongan bon**. Potongan bon otomatis memakai saldo bon outstanding dan bisa diedit manual
     per karyawan/periode (tersimpan di sheet `Potongan`, kembali otomatis bila direset).
   - **Master Proyek** — tambah/edit/ubah status Aktif/Selesai (tanpa hapus permanen),
     dengan pelaksana **PT Sirla Sirli Puteri** atau **Mandor Khayat**.
4. **Gantungan** — ledger terpisah untuk absensi/upah yang **ditahan** (per karyawan, satuan hari upah).
   Nominal dihitung otomatis dari upah harian saat dicatat, pelepasan manual (FIFO), tanpa hapus permanen
   (koreksi lewat entri lawan), saldo per karyawan & total, filter, export CSV.
   Gantungan **tidak** mengurangi estimasi upah di Rekap & Upah.
5. **Bon** — bon, pelunasan, pembatalan (koreksi tanpa hapus), saldo per karyawan & total, riwayat + filter, export CSV.
6. **Keamanan** — login admin, password hash salted-SHA256, token sesi 8 jam, semua action sensitif wajib token,
   validasi ulang di backend, LockService untuk penulisan.
7. **Mode offline** — setelah login pertama, seluruh data diunduh ke browser (IndexedDB) dan
   app shell di-cache service worker, sehingga dashboard tetap bisa dibuka tanpa internet.
   Daftar/rekap tetap bisa dibuka; input absensi, bon, gantungan, dan edit data
   masuk antrean lalu disinkronkan otomatis saat online. Tombol **Sinkron** menampilkan status,
   jam sinkron terakhir, dan jumlah perubahan tertunda.

## Struktur folder

```
.
├─ index.html
├─ sw.js                 # service worker: cache app shell untuk mode offline
├─ css/
│  ├─ base.css
│  ├─ layout.css
│  └─ components.css
├─ js/
│  ├─ config.js          # API_URL + versi aplikasi
│  ├─ http.js            # transport POST text/plain + token
│  ├─ api.js             # API offline-first (server ↔ snapshot lokal)
│  ├─ offline.js         # snapshot IndexedDB + antrean tulis
│  ├─ sync-ui.js         # tombol & indikator sinkron di header
│  ├─ auth.js            # sesi login di browser
│  ├─ router.js          # hash router
│  ├─ menu.js            # REGISTRY MENU
│  ├─ ui.js              # toast, modal, pagination, dll.
│  ├─ utils.js           # format Indonesia, CSV, file
│  ├─ icons.js           # ikon SVG inline
│  ├─ main.js            # bootstrap
│  └─ modules/           # satu file per menu
│     ├─ dashboard.js
│     ├─ karyawan.js
│     ├─ proyek.js
│     ├─ absensi-harian.js
│     ├─ absensi-rekap.js
│     ├─ gantungan.js
│     └─ bon.js
├─ apps-script/
│  ├─ appsscript.json
│  ├─ config.gs
│  ├─ router.gs
│  ├─ setup.gs
│  ├─ lib/
│  │  ├─ util.gs
│  │  ├─ respond.gs
│  │  ├─ validate.gs
│  │  ├─ sheets.gs
│  │  ├─ ids.gs
│  │  ├─ cache.gs
│  │  ├─ auth.gs
│  │  └─ drive.gs
│  └─ modules/
│     ├─ karyawan.gs
│     ├─ proyek.gs
│     ├─ absensi.gs
│     ├─ rekap.gs
│     ├─ gantungan.gs
│     ├─ bon.gs
│     └─ sync.gs
└─ docs/
   ├─ SETUP.md
   ├─ API.md
   ├─ ADD-MODULE.md
   └─ LIMITATIONS.md
```

## Mulai cepat

1. Baca **`docs/SETUP.md`** dan ikuti langkah 1–10 (Spreadsheet, Drive, Apps Script, deploy, config).
2. Isi `API_URL` di `js/config.js` dengan URL Web App (`.../exec`).
3. Push folder ini ke GitHub dan aktifkan GitHub Pages, atau jalankan server statis lokal.
4. Login memakai `ADMIN_USERNAME`/`ADMIN_PASSWORD` yang diatur di Script Properties.

Panduan lain:

- **`docs/API.md`** — skema request/response & daftar action.
- **`docs/ADD-MODULE.md`** — cara menambah menu/action baru untuk v1.1+.
- **`docs/LIMITATIONS.md`** — batasan Apps Script, kuota, dan mitigasinya.

## Catatan

- File ini **tidak** menyimpan ID spreadsheet, folder Drive, password, atau token.
  Semua nilai rahasia berada di Script Properties Apps Script.
- Aplikasi dirancang modular: menambah menu cukup satu file modul frontend + satu entri registry,
  dan menambah action backend cukup satu handler + satu entri router.
