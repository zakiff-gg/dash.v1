# Panduan Setup — Dashboard PT Sirla Sirli Puteri (SSP) v1.0

Ikuti langkah berurutan. Total waktu ±15–25 menit.

> **Jangan commit** ID spreadsheet, ID folder Drive, password, atau token ke GitHub.
> Semua nilai sensitif disimpan di **Script Properties** Apps Script.

---

## 0. Prasyarat

- Akun Google (disarankan akun pemilik data, bukan akun bersama).
- Browser desktop untuk setup.
- (Opsional) Git + akun GitHub untuk hosting frontend.
- Server statis lokal untuk uji coba: ekstensi **Live Server** (VS Code) atau `python -m http.server`
  (file `index.html` tidak bisa dibuka langsung lewat `file://` karena memakai ES Modules).

---

## 1. Buat Spreadsheet database

1. Buka <https://sheets.new>.
2. Beri nama, misalnya **`DB Dashboard SSP`**.
3. Salin **ID spreadsheet** dari URL:

   ```
   https://docs.google.com/spreadsheets/d/  <SPREADSHEET_ID>  /edit
   ```

   Simpan ID ini untuk langkah 5. **Jangan** diubah menjadi "Anyone with the link" — cukup
   diakses oleh akun pemilik via Apps Script.

Sheet dan header dibuat otomatis oleh `setupSpreadsheet()` pada langkah 6:

| Sheet    | Kolom |
|----------|-------|
| Karyawan | UID, Nama, Upah Harian, Alamat, NIK, No HP, Status, ID Folder Drive, Dibuat Pada |
| Proyek   | ID Proyek, Nama Proyek, Lokasi, Pelaksana, Status, Dibuat Pada |
| Absensi  | ID, UID, Tanggal, ID Proyek, Jam Masuk, Jam Pulang, Status, Jam Lembur, Keterangan |
| Gantungan| ID, UID, Tanggal, Jenis, Jumlah Hari, Upah Harian, Nominal, Keterangan, Dibuat Pada |
| Bon      | ID, UID, Tanggal, Jumlah, Keterangan, Jenis, Dibuat Pada |
| Potongan | ID, UID, Dari, Sampai, Jumlah, Keterangan, Diperbarui Pada |
| Users    | username, password hash, role |

---

## 2. Buat folder root Google Drive

1. Buka <https://drive.new> → buat folder, misalnya **`Dokumen Karyawan`**.
2. Masuk ke folder tersebut, lalu salin **ID folder** dari URL:

   ```
   https://drive.google.com/drive/folders/  <DRIVE_ROOT_FOLDER_ID>
   ```

3. Struktur yang akan dibuat otomatis saat karyawan ditambahkan:

   ```
   Dokumen Karyawan/
   └─ Karyawan/
      └─ SSP-0001 - Budi Santoso/
         ├─ Pas Foto/
         ├─ KTP/
         └─ MCU/
   ```

File diunggah oleh Web App, sehingga pemiliknya adalah **akun yang men-deploy** Apps Script
(biasanya akun Anda). Untuk melihat pratinjau di dashboard, browser harus login ke akun tersebut
atau akun itu membagikan folder ke akun admin lain.

---

## 3. Buat project Apps Script

1. Buka <https://script.new> (project standalone).
2. Ganti nama project, misalnya **`API Dashboard SSP`**.
3. Buat file berikut di editor Apps Script. Nama file **tidak harus** sama dengan folder lokal,
   cukup nama unik tanpa folder:

   | Buat file di Apps Script | Isi dari file repo |
   |---|---|
   | `config.gs` | `apps-script/config.gs` |
   | `router.gs` | `apps-script/router.gs` |
   | `setup.gs` | `apps-script/setup.gs` |
   | `util.gs` | `apps-script/lib/util.gs` |
   | `respond.gs` | `apps-script/lib/respond.gs` |
   | `validate.gs` | `apps-script/lib/validate.gs` |
   | `sheets.gs` | `apps-script/lib/sheets.gs` |
   | `ids.gs` | `apps-script/lib/ids.gs` |
   | `cache.gs` | `apps-script/lib/cache.gs` |
   | `auth.gs` | `apps-script/lib/auth.gs` |
   | `drive.gs` | `apps-script/lib/drive.gs` |
   | `karyawan.gs` | `apps-script/modules/karyawan.gs` |
   | `proyek.gs` | `apps-script/modules/proyek.gs` |
   | `absensi.gs` | `apps-script/modules/absensi.gs` |
   | `rekap.gs` | `apps-script/modules/rekap.gs` |
   | `gantungan.gs` | `apps-script/modules/gantungan.gs` |
   | `bon.gs` | `apps-script/modules/bon.gs` |
   | `sync.gs` | `apps-script/modules/sync.gs` |

4. Hapus file default `Code.gs` / `myFunction` bila ada.
5. Tampilkan manifest: **Project Settings** (ikon gerigi) → centang **“Show appsscript.json
   manifest file in editor”**, lalu buka `appsscript.json` dan ganti isinya dengan
   `apps-script/appsscript.json`:

   ```json
   {
     "timeZone": "Asia/Jakarta",
     "dependencies": {},
     "exceptionLogging": "STACKDRIVER",
     "runtimeVersion": "V8",
     "oauthScopes": [
       "https://www.googleapis.com/auth/spreadsheets",
       "https://www.googleapis.com/auth/drive"
     ],
     "webapp": {
       "executeAs": "USER_DEPLOYING",
       "access": "ANYONE_ANONYMOUS"
     }
   }
   ```

   > Zona waktu wajib Asia/Jakarta agar tanggal & jam konsisten.
   > `ANYONE_ANONYMOUS` diperlukan karena frontend statis memanggil tanpa login Google.
   > Data tetap aman karena setiap action sensitif wajib token sesi.

---

## 4. Siapkan file frontend

Tidak ada langkah build. Cukup pastikan folder `css/`, `js/` (termasuk `js/modules/`) berada
di sebelah `index.html`.

---

## 5. Isi Script Properties

Di Apps Script: **Project Settings** → **Script Properties** → **Add script property**.

| Property | Wajib | Contoh / keterangan |
|---|---|---|
| `SPREADSHEET_ID` | ✅ | ID spreadsheet langkah 1 |
| `DRIVE_ROOT_FOLDER_ID` | ✅ | ID folder root langkah 2 |
| `ADMIN_USERNAME` | ✅ saat setup | `admin` (huruf kecil) |
| `ADMIN_PASSWORD` | ✅ saat setup | minimal 8 karakter |
| `LEMBUR_RATE` | opsional | Tarif lembur Rp/jam untuk **semua** karyawan. Kosong = upah harian ÷ 10 per karyawan. |
| `APP_VERSION` | opsional | default `1.0` |

Konfigurasi alternatif: `SPREADSHEET_ID` dan `DRIVE_ROOT_FOLDER_ID` juga bisa diisi langsung
di `config.gs`, tetapi Script Properties lebih aman dan tidak ikut ter-commit.

---

## 6. Jalankan setup

1. Buka file `setup.gs`, pilih fungsi **`setupSpreadsheet`**, klik **Run**.
2. Setujui OAuth:
   - pilih akun Google,
   - jika muncul “Google hasn’t verified this app” → **Advanced** → **Go to … (unsafe)** (aman untuk
     project pribadi),
   - izinkan akses **Google Sheets** dan **Google Drive**.
3. Cek **Execution log**. Output yang benar kurang lebih:

   ```text
   Setup selesai.
   - Sheet dibuat: Karyawan, Proyek, Absensi, Gantungan, Bon, Potongan, Users
   - Admin: dibuat
   - Versi aplikasi: 1.0
   ```

4. Jalankan **`selfTest`** untuk memeriksa sheet, header, folder Drive, dan akun admin.
5. Setelah berhasil login (langkah 11), **hapus Script Property `ADMIN_PASSWORD`**.
   Untuk reset password di kemudian hari: isi lagi `ADMIN_PASSWORD`, jalankan `setupAdmin()`,
   lalu hapus lagi.

### Memperbarui database versi lama (menambah kolom Pelaksana)

Jika spreadsheet sudah dibuat sebelum ada kolom **Pelaksana**, cukup jalankan ulang
**`setupSpreadsheet`**. Fungsi `migrateProyekPelaksana_` akan:

1. mendeteksi header Proyek lama (`ID Proyek, Nama Proyek, Lokasi, Status, Dibuat Pada`),
2. menyisipkan kolom **Pelaksana** di posisi D,
3. mengisi semua proyek lama dengan `PT Sirla Sirli Puteri`,
4. memasang validasi dropdown `PT Sirla Sirli Puteri` / `Mandor Khayat`.

Setelah migrasi, buka **Master Proyek** dan ubah pelaksana proyek yang sebenarnya dikerjakan
Mandor Khayat. Migrasi aman dijalankan berulang; header yang sudah baru tidak diubah.

### Memperbarui database versi lama (menambah sheet Gantungan)

Sheet **Gantungan** juga dibuat otomatis saat `setupSpreadsheet()` dijalankan ulang pada
spreadsheet lama. Data Karyawan, Proyek, Absensi, dan Bon **tidak disentuh**. Setelah sheet
tersedia, menu **Gantungan** di dashboard langsung bisa dipakai.

### Memperbarui dari versi sebelumnya (offline, rekap 28 hari, potongan bon)

1. Tambahkan file baru `sync.gs` (`apps-script/modules/sync.gs`) di editor Apps Script bila belum ada.
2. Ganti isi `config.gs`, `setup.gs`, `rekap.gs`, `absensi.gs`, `karyawan.gs`, `sync.gs`, dan
   `router.gs` dengan versi terbaru dari repo.
3. Jalankan ulang **`setupSpreadsheet`** (aman, tidak menghapus data; membuat sheet **Potongan** bila belum ada).
4. Deploy versi baru: **Deploy → Manage deployments → Edit → New version → Deploy**.
5. Muat ulang dashboard, login, lalu tekan tombol **Sinkron** di header sekali untuk mengunduh
   snapshot offline terbaru.

### Potongan bon pada Rekap & Upah

Rumus upah bersih = `(hari kerja × upah harian) + (jam lembur × tarif lembur) − potongan bon`.
Secara default potongan bon diambil otomatis dari **saldo bon outstanding** karyawan
(`Bon − Pelunasan − Pembatalan`). Pada menu **Rekap & Upah**, klik angka di kolom **Potongan Bon**
untuk mengganti nilai potongan sesuai kebijakan perusahaan; nilai itu disimpan di sheet **Potongan**
per kombinasi karyawan + rentang tanggal rekap dan dipakai lagi saat rekap periode yang sama dibuka.
Tombol **Kembalikan otomatis** menghapus override tersebut. Bila rentang tanggal diubah, potongan
manual untuk rentang lama tidak berlaku dan nilai kembali otomatis sampai diatur lagi.

---

## 7. Deploy Apps Script sebagai Web App

1. Klik **Deploy** → **New deployment**.
2. Pilih tipe **Web app**.
3. Isi:
   - **Description:** `v1.0`
   - **Execute as:** `Me` (akun pemilik)
   - **Who has access:** `Anyone`
4. Klik **Deploy**, lalu salin **Web app URL**:

   ```
   https://script.google.com/macros/s/XXXXXXXXXXXX/exec
   ```

   Pastikan berakhiran **`/exec`**, bukan `/dev`.

> Setiap kali kode Apps Script diubah, buat **versi baru**: Deploy → Manage deployments →
> Edit (pensil) → Version: **New version** → Deploy. URL tetap sama.

---

## 8. Hubungkan frontend ke backend

Edit `js/config.js`:

```js
API_URL: 'https://script.google.com/macros/s/XXXXXXXXXXXX/exec',
```

Jangan mengubah `APP_VERSION` kecuali sedang merilis versi baru.

---

## 9. Uji lokal

Jalankan server statis dari folder proyek, contoh:

```bash
# jika ada Python
python -m http.server 8080
```

atau klik kanan `index.html` → **Open with Live Server** di VS Code.

Buka `http://localhost:8080`, login dengan username/password dari Script Properties.
Login pertama bisa terasa beberapa detik karena proses hash password.

Jika muncul error:

- **“API_URL belum diatur”** → isi `js/config.js`.
- **“Respons server tidak valid (HTTP …)”** → cek deployment (langkah 7), pastikan URL `/exec`,
  akses `Anyone`, dan kode terbaru sudah di-deploy.
- **“Tidak dapat menghubungi server”** → cek koneksi, URL, dan apakah deployment masih aktif.

### Mode offline

Setelah login pertama, dashboard mengunduh snapshot seluruh data ke browser (IndexedDB) dan
mendaftarkan **service worker** yang menyimpan app shell (HTML, CSS, JS). Dengan begitu
dashboard tetap bisa dibuka dan dipakai tanpa internet, termasuk setelah tab/browser ditutup.
Tombol **Sinkron** di header menampilkan status (online/offline), jam sinkron terakhir, dan
jumlah perubahan yang masih menunggu. Saat offline:

- daftar karyawan, proyek, absensi, rekap, bon, dan gantungan tetap bisa dibuka,
- input absensi, bon, gantungan, serta edit data yang sudah ada disimpan di antrean browser,
- perubahan dikirim otomatis ketika kembali online atau saat tombol **Sinkron** ditekan
  (selama dashboard masih terbuka),
- tambah karyawan/proyek baru dan unggah dokumen tetap memerlukan koneksi internet.

Service worker hanya aktif di **HTTPS** (GitHub Pages) atau `localhost`. Kunjungi dashboard
sekali saat online agar app shell tersimpan. Setelah mengubah file statis dan men-deploy ulang,
naikkan `CACHE_VERSION` di `sw.js` agar browser membuang cache lama. Data offline hanya
tersimpan di perangkat tersebut; logout tidak menghapus snapshot. Gunakan **Sinkron** setelah
login agar data terbaru tersedia.

---

## 10. Publikasikan lewat GitHub Pages

```bash
git init
git add .
git commit -m "Dashboard SSP v1.0"
git branch -M main
git remote add origin https://github.com/<username>/<repo>.git
git push -u origin main
```

Di GitHub:

1. **Settings → Pages**
2. **Source:** Deploy from a branch
3. **Branch:** `main` · folder **`/ (root)`**
4. **Save**, tunggu ±1 menit.
5. Buka `https://<username>.github.io/<repo>/`.

File `.nojekyll` sudah disertakan agar folder `js/` dan `css/` tersaji apa adanya.
Jangan commit nilai rahasia apa pun ke repo.

---

## 11. Login pertama & reset password

- Username: nilai `ADMIN_USERNAME` (default `admin`).
- Password: nilai `ADMIN_PASSWORD`.
- Segera setelah berhasil login, hapus Script Property `ADMIN_PASSWORD`.

Reset/ganti password (belum ada UI ganti password di v1.0):

1. Isi Script Property `ADMIN_PASSWORD` dengan password baru (min. 8 karakter).
2. Jalankan fungsi **`setupAdmin()`** di editor Apps Script.
3. Hapus kembali Script Property `ADMIN_PASSWORD`.
4. Login ulang di dashboard.

---

## 12. Mengubah tarif lembur

- **Global:** isi `LEMBUR_RATE` (contoh `25000`) di Script Properties. Semua karyawan memakai tarif ini.
- **Per karyawan (default):** kosongkan `LEMBUR_RATE`. Tarif = upah harian ÷ 10.
- Setelah diubah, login ulang atau muat ulang rekap agar nilai terbaru dipakai.

---

## 13. Troubleshooting singkat

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| Login selalu “Username atau password salah” | `ADMIN_PASSWORD` belum dijalankan, salah ketik, atau hash belum dibuat | Jalankan `setupAdmin()` lalu coba lagi |
| `UNAUTHORIZED` setelah beberapa jam | Token sesi 8 jam kedaluwarsa | Login ulang (dashboard otomatis mengarahkan) |
| Error CORS / Failed to fetch | Deployment bukan `Anyone`, URL `/dev`, atau Web App dinonaktifkan | Periksa langkah 7, gunakan `/exec` |
| Pratinjau foto/KTP kosong | Browser tidak login ke akun pemilik file Drive | Login Google di browser, atau klik **Buka di Drive** |
| “Sheet … belum ada” | `setupSpreadsheet()` belum dijalankan atau ID spreadsheet salah | Jalankan setup / cek `SPREADSHEET_ID` |
| “Folder Drive root tidak ditemukan” | ID folder salah atau bukan milik akun | Cek `DRIVE_ROOT_FOLDER_ID`, jalankan `selfTest` |
| Perubahan kode backend tidak muncul | Belum membuat versi deployment baru | Deploy → Manage deployments → New version |
| Upload gagal > 5 MB | Batas aplikasi | Kompres/foto ulang file, maksimal 5 MB |

---

## 14. Checklist keamanan

- [ ] Spreadsheet tetap privat (hanya akun pemilik).
- [ ] `ADMIN_PASSWORD` sudah dihapus dari Script Properties setelah setup.
- [ ] Password minimal 8 karakter dan tidak dipakai ulang di layanan lain.
- [ ] Repo GitHub tidak memuat ID spreadsheet/folder, password, atau token.
- [ ] URL `/exec` boleh diketahui publik; **token sesi** yang melindungi data.
- [ ] Logout dari perangkat bersama; sesi berlaku maksimal 8 jam.
- [ ] Pada perangkat bersama, hapus data situs setelah logout karena snapshot offline berisi NIK dan data sensitif lain.
- [ ] Frontend diakses lewat HTTPS (GitHub Pages) agar token dan data tidak melewati koneksi tak terenkripsi.
