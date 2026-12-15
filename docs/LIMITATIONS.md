# Batasan Google Apps Script & Mitigasi

Dokumen ini merangkum batasan platform yang memengaruhi desain v1.0, beserta mitigasi yang
sudah diterapkan atau disarankan untuk versi berikutnya.

> Kuota Google dapat berubah. Angka di bawah adalah gambaran umum untuk akun Gmail pribadi;
> akun Google Workspace biasanya mendapat kuota lebih besar.

---

## 1. Waktu eksekusi & konkurensi

| Batasan | Dampak | Mitigasi di aplikasi |
|---|---|---|
| Satu request Web App maksimal **±6 menit** | Rekap/upload sangat besar bisa timeout | Batch read (`readTable_`), filter per bulan/rentang, upload maks 5 MB, input massal maks 200 baris |
| **30 eksekusi bersamaan** per akun | Request antre saat banyak admin | Satu admin; `LockService` 30 detik; frontend memberi pesan “server sibuk” (`LIMIT`) |
| Lock script tunggal | Operasi tulis bersamaan saling menunggu | Tulis singkat di dalam lock; operasi Drive (folder/upload) tidak menahan lock lama |
| Eksekusi manual/editor juga memakai kuota | Setup + pemakaian normal berbagi kuota | Setup dijalankan sekali; hindari trigger berlebihan |

Jika ke depan butuh proses >6 menit (mis. export tahunan seluruh karyawan), pecah menjadi
beberapa request/batch atau gunakan trigger terjadwal yang menyimpan progres per batch.

---

## 2. Kuota harian (akun konsumen)

| Kuota | Perkiraan | Implikasi |
|---|---|---|
| Waktu runtime skrip | ±90 menit/hari | Cukup untuk operasional harian; upload/rekap besar mengurangi kuota |
| Panggilan URL Fetch | ±20.000/hari | Tidak dipakai di v1.0 |
| Trigger | ±20 | Tidak dipakai di v1.0 |
| Email terkirim | ±100/hari | Tidak dipakai di v1.0 |

Mitigasi: cache daftar karyawan/proyek (5 menit), hindari polling otomatis, muat data sesuai
kebutuhan (pagination bon, rekap per rentang maksimal 62 hari).

---

## 3. Ukuran data & payload

| Batasan | Mitigasi |
|---|---|
| Request Web App / `postData` besar (puluhan MB) bisa gagal | Router menolak body > 8 MB; upload dibatasi 5 MB sebelum base64 |
| Base64 membengkak ±33% | Pengecekan ukuran dilakukan sebelum decode (`ceil(len*3/4)`) |
| CacheService: ±100 KB per key, maks 6 jam | Hanya daftar karyawan/proyek yang di-cache; data absensi/bon tidak |
| Script Properties: ±500 KB total, ±9 KB per nilai | Sesi disimpan per token (kecil) + auto-prune; cache memakai versi kecil |
| Snapshot offline di browser | Disimpan di IndexedDB; ribuan baris masih wajar, data sangat besar memperlambat sinkron awal |
| Spreadsheet maksimal 10 juta sel | Satu baris per absensi/proyek/hari; ribuan baris masih aman bertahun-tahun |
| Drive gratis 15 GB | 3 file per karyawan, maks 5 MB/file; ganti file lama (dipindah ke trash) |

**Mitigasi tambahan yang disarankan:** kompres foto sebelum upload, arsipkan spreadsheet per
tahun bila data absensi sudah sangat besar, dan bersihkan file Drive di trash secara berkala.

---

## 4. Karakteristik Web App & CORS

- Request harus **simple request** (POST `text/plain`, tanpa header kustom) agar tidak memicu
  preflight `OPTIONS` yang tidak didukung Apps Script.
- Respons JSON datang setelah redirect `script.googleusercontent.com`. Browser mengikuti
  redirect otomatis; jangan memakai mode `no-cors` (respons tidak bisa dibaca).
- Deployment harus **Anyone** dan URL **`/exec`**. URL `/dev` hanya untuk akun pengembang dan
  perilaku CORS-nya berbeda.
- Setiap perubahan kode backend butuh **versi deployment baru**.
- Apps Script tidak bisa mengatur header CORS sendiri; jangan menambahkan `Authorization` atau
  `Content-Type: application/json` dari frontend.

---

## 5. Drive & pratinjau file

- File diunggah oleh Web App, sehingga pemiliknya adalah akun pen-deploy. Pratinjau
  (`drive.google.com/thumbnail`, `/preview`) membutuhkan sesi Google yang berhak atas file.
  Jika admin memakai akun lain, bagikan folder root ke akun tersebut atau tetap gunakan tombol
  **Buka di Drive**.
- `DriveApp` tidak mendukung streaming; file dikirim sebagai base64 dari browser.
- Satu jenis dokumen = satu file aktif. Mengunggah ulang menghapus file lama di subfolder jenis
  tersebut (masuk trash). Tidak ada versi/history dokumen di v1.0.
- Penghapusan dokumen bersifat **trash**, bukan hapus permanen; pemilik Drive dapat memulihkan.

---

## 6. Sesi & keamanan

- Token disimpan di `localStorage` browser. Risiko XSS diminimalkan dengan tidak memuat skrip
  pihak ketiga dan selalu meng-escape teks dari server (`escapeHtml`), tetapi bukan jaminan
  absolut. Jangan menempelkan skrip eksternal ke `index.html`.
- Sesi berlaku 8 jam; tidak ada refresh token. Logout menghapus token di server dan browser.
- Hanya ada satu role (`admin`) di v1.0; belum ada UI manajemen user atau ganti password.
  Reset password lewat Script Properties + `setupAdmin()`.
- Rate limit login 10 percobaan / 15 menit per username (CacheService). Cache bisa hilang
  kapan saja, sehingga rate limit bersifat best-effort.
- Data sensitif (NIK, dokumen) dikirim hanya lewat action bertoken. Spreadsheet tetap privat.
- Tidak ada audit log terpisah; jejak perubahan ada di sheet (mis. entri Pembatalan bon) dan
  riwayat versi Spreadsheet/Drive bila diaktifkan.

---

## 7. Integritas data

- Apps Script tidak mendukung transaksi database. Operasi tulis memakai `LockService`, tetapi
  kegagalan di tengah proses (mis. kuota habis) dapat meninggalkan data parsial.
  Mitigasi: tulis per batch kecil, verifikasi hasil, dan sediakan koreksi manual.
- Cache daftar karyawan/proyek bisa tertinggal maksimal 5 menit bila sheet diedit manual.
  Setelah edit manual, tunggu cache kedaluwarsa atau buka menu yang memicu invalidasi.
- Format tanggal disimpan sebagai teks `yyyy-MM-dd` dan kolom tanggal/jam diatur format teks.
  Jika sheet diedit manual, jangan mengubah header atau mengetik tanggal dengan format lain.
- Menghapus/mengganti nama sheet yang dipakai aplikasi akan menyebabkan error
  “Sheet … belum ada”. Jalankan `setupSpreadsheet()` untuk membuat ulang sheet kosong.
- Rekap mengandalkan data di sheet Absensi. Sinkronisasi dari sistem lain (`absensi.sync`)
  hanya memperbarui baris yang sudah ada dan **tidak menimpa Jam Lembur**.
- Rekap dibatasi **62 hari** per request agar aman dari batas waktu eksekusi. Untuk periode
  lebih panjang, tarik beberapa rentang lalu jumlahkan manual/CSV.
- Hari kerja dihitung dari jam: masuk **dan** pulang = 1 hari, hanya salah satu = 1/2 hari,
  tanpa jam tetapi status Hadir = 1 hari. Bila ada beberapa baris proyek pada tanggal yang sama,
  hanya kredit terbesar yang dihitung agar hari tidak dobel.
- Gantungan adalah ledger terpisah: tidak mengubah rekap upah/lembur. Nominal pelepasan
  dihitung FIFO dari upah yang tercatat saat gantungan dibuat, sehingga koreksi upah harian
  karyawan tidak mengubah saldo gantungan lama.

---

## 7a. Mode offline

- Snapshot seluruh data disimpan di **IndexedDB** perangkat (fallback `localStorage` bila
  IndexedDB tidak tersedia). Ukuran data yang sangat besar dapat memperlambat unduhan awal;
  bersihkan data situs bila snapshot rusak, lalu login dan tekan **Sinkron**.
- App shell (HTML/CSS/JS) di-cache **service worker**, sehingga dashboard tetap bisa dibuka
  tanpa internet setelah dikunjungi sekali saat online. Service worker hanya aktif di HTTPS
  atau `localhost`; mode incognito/private tertentu dapat membatasi cache.
- Setelah mengubah file statis, naikkan `CACHE_VERSION` di `sw.js` agar cache lama dibuang.
  Bila tampilan terasa “nyangkut” di versi lama, hapus data situs lalu muat ulang saat online.
- Saat offline, data ditampilkan dari snapshot terakhir — bisa tertinggal dari server sampai
  sinkron berikutnya. Sinkron berjalan otomatis saat online, setelah perubahan, dan lewat
  tombol **Sinkron** — selama dashboard masih terbuka. Browser tidak melanjutkan antrean
  setelah tab ditutup; buka kembali dashboard saat online agar antrean terkirim.
- Penulisan offline masuk **antrean berurutan** dan dikirim saat online. Bila server menolak
  satu perubahan (mis. validasi/NIK duplikat), perubahan itu dibuang dari antrean dan
  dilaporkan lewat toast; perubahan lain tetap dikirim.
- Konflik antar-perangkat diselesaikan dengan **data terakhir yang tiba di server** (tidak ada
  merge otomatis). Hindari mengedit baris yang sama dari dua perangkat saat offline.
- Tambah karyawan/proyek baru dan unggah/hapus dokumen **tidak** bisa offline karena memerlukan
  folder/ID dari server.
- Snapshot berisi data sensitif (termasuk NIK). Gunakan perangkat tepercaya dan logout dari
  perangkat bersama. Logout tidak otomatis menghapus snapshot offline.

---

## 8. Tampilan & browser

- Frontend memakai ES Modules. Tidak bisa dibuka lewat `file://`; gunakan server statis
  (GitHub Pages, Live Server, `python -m http.server`).
- Format tanggal/angka memakai `Intl` dengan locale `id-ID`; browser modern didukung.
- Tabel lebar memakai scroll horizontal di layar kecil; sidebar menjadi off-canvas < 1024 px.
- Pratinjau PDF memakai `<iframe>` Drive; beberapa browser memblokir iframe pihak ketiga
  berdasarkan kebijakan cookie. Gunakan tombol **Buka di Drive** sebagai fallback.

---

## 9. Rekomendasi jangka panjang

1. **Arsip tahunan:** salin spreadsheet per tahun, kosongkan Absensi/Bon setelah backup.
2. **Backup otomatis:** trigger harian menyalin spreadsheet ke folder Drive arsip.
3. **Audit log:** tambah sheet `Log` untuk mencatat action tulis penting.
4. **Multi-user & role:** perluas sheet Users (role admin/operator) dan UI manajemen user.
5. **Ganti password mandiri:** action `auth.changePassword` + halaman pengaturan.
6. **Kompresi gambar di browser** sebelum upload untuk menghemat kuota Drive.
7. **Pecah proses berat** (export tahunan, sinkronisasi massal) menjadi batch + trigger.
