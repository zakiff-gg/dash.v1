# Skema API — Dashboard SSP (PT Sirla Sirli Puteri) v1.0

Semua request dikirim dengan **POST** ke URL Web App (`.../exec`) dan `Content-Type: text/plain`
(body JSON). Cara ini menghindari preflight CORS.

```javascript
fetch(API_URL, {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
  body: JSON.stringify({ action, token, payload })
});
```

`doGet` hanya tersedia untuk `?action=health`; data sensitif selalu lewat POST + token.

---

## Envelope

```json
// Sukses
{
  "ok": true,
  "data": { },
  "meta": { "ts": "2026-12-14T02:00:00.000Z", "version": "1.0" }
}

// Gagal
{
  "ok": false,
  "error": {
    "code": "VALIDASI",
    "message": "NIK harus 16 digit angka.",
    "fields": { "nik": "NIK harus 16 digit angka." }
  },
  "meta": { "ts": "2026-12-14T02:00:00.000Z", "version": "1.0" }
}
```

Kode error: `UNAUTHORIZED`, `FORBIDDEN`, `VALIDASI`, `NOT_FOUND`, `KONFLIK`, `LIMIT`, `SERVER`.

Token sesi wajib untuk semua action selain `health` dan `auth.login`.

---

## Autentikasi

| Action | Auth | Payload | Response |
|---|---|---|---|
| `auth.login` | – | `{username, password}` | `{token, expiresAt, user:{username,role}, lemburRate, lemburDivisor, appVersion}` |
| `auth.logout` | ✅ | – | `{loggedOut:true}` |
| `auth.me` | ✅ | – | `{user, expiresAt}` |

- Token: string acak, disimpan di Script Properties `SES_<token>`, berlaku **8 jam**.
- Password: salted SHA-256 iteratif (1.000 putaran), disimpan sebagai `salt$hash` di sheet Users.
- Rate limit: 10 percobaan login gagal per 15 menit per username.

---

## Beranda

### `dashboard.summary`
Response:

```json
{
  "tanggal": "2026-12-14",
  "karyawanAktif": 24,
  "karyawanTotal": 30,
  "hadirHariIni": 18,
  "proyekAktif": 3,
  "proyekTotal": 7,
  "proyekPerPelaksana": [
    { "pelaksana": "PT Sirla Sirli Puteri", "total": 4, "aktif": 2 },
    { "pelaksana": "Mandor Khayat", "total": 3, "aktif": 1 }
  ],
  "totalLemburBulanIni": 42.5,
  "totalSaldoBon": 750000,
  "jumlahKaryawanSaldoBon": 4,
  "totalSaldoGantungan": 875000,
  "totalHariGantungan": 5,
  "jumlahKaryawanGantungan": 2
}
```

`totalSaldoGantungan` adalah catatan terpisah dan **tidak** mengurangi `totalLemburBulanIni`
maupun estimasi upah mana pun.

---

## Karyawan

| Action | Payload | Response |
|---|---|---|
| `karyawan.list` | `{q?, status?}` | `{items:[...], total}` |
| `karyawan.get` | `{uid}` | `{karyawan}` |
| `karyawan.detail` | `{uid, bulan?, tahun?}` | `{karyawan, dokumen[], ringkasan, saldoBon, saldoGantungan, periode}` |
| `karyawan.create` | `{nama, upahHarian, alamat, nik, noHp}` | `{karyawan}` |
| `karyawan.update` | `{uid, nama, upahHarian, alamat, nik, noHp}` | `{karyawan}` |
| `karyawan.setStatus` | `{uid, status:'Aktif'\|'Nonaktif'}` | `{uid, status}` |
| `karyawan.uploadDokumen` | `{uid, jenis:'foto'\|'ktp'\|'mcu', namaFile, mime, base64}` | `{file, dokumen[]}` |
| `karyawan.hapusDokumen` | `{uid, fileId}` | `{dokumen[]}` |

Objek karyawan:

```json
{
  "uid": "SSP-0001",
  "nama": "Budi Santoso",
  "upahHarian": 175000,
  "alamat": "Jl. Merdeka No. 1",
  "nik": "3171234567890001",
  "noHp": "081234567890",
  "status": "Aktif",
  "folderId": "1AbCdEf...",
  "dibuatPada": "2026-12-01"
}
```

`karyawan.detail` menambahkan:

```json
{
  "dokumen": [
    {
      "fileId": "1XyZ...",
      "jenis": "ktp",
      "nama": "KTP - ktp-budi.jpg",
      "mime": "image/jpeg",
      "size": 245120,
      "updatedAt": "2026-12-01T08:00:00.000Z",
      "isImage": true,
      "isPdf": false,
      "thumbnailUrl": "https://drive.google.com/thumbnail?id=...&sz=w800",
      "previewUrl": "https://drive.google.com/file/d/.../preview",
      "openUrl": "https://drive.google.com/file/d/.../view",
      "downloadUrl": "https://drive.google.com/uc?export=download&id=..."
    }
  ],
  "ringkasan": {
    "hadir": 20, "izin": 1, "sakit": 0, "alpha": 0,
    "hariKerja": 20, "totalLembur": 12.5,
    "upahHarian": 175000, "tarifLembur": 25000,
    "estimasiUpah": 3812500,
    "perProyek": [{ "proyekId": "PRJ-0001", "nama": "Renovasi Gedung A", "hariHadir": 12, "totalLembur": 8 }]
  },
  "saldoBon": { "totalBon": 1000000, "totalPelunasan": 400000, "totalPembatalan": 0, "saldo": 600000 },
  "saldoGantungan": {
    "uid": "SSP-0001", "nama": "Budi Santoso", "statusKaryawan": "Aktif",
    "totalHariDitahan": 3, "totalHariDilepas": 1, "saldoHari": 2,
    "totalNominalDitahan": 525000, "totalNominalDilepas": 175000, "saldoNominal": 350000
  },
  "periode": { "bulan": 12, "tahun": 2026 }
}
```

Validasi karyawan: NIK 16 digit unik, no HP `08…` (9–13 digit), upah ≥ 0, nama wajib.
Folder Drive & subfolder `Pas Foto`, `KTP`, `MCU` dibuat otomatis. Upload: JPG/PNG/PDF, maks 5 MB.

---

## Proyek

| Action | Payload | Response |
|---|---|---|
| `proyek.list` | `{status?, pelaksana?}` | `{items, total, pelaksanaList}` |
| `proyek.create` | `{nama, lokasi, pelaksana}` | `{idProyek, nama, lokasi, pelaksana, status, dibuatPada}` |
| `proyek.update` | `{idProyek, nama, lokasi, pelaksana}` | `{idProyek, nama, lokasi, pelaksana, status}` |
| `proyek.setStatus` | `{idProyek, status:'Aktif'\|'Selesai'}` | `{idProyek, status}` |

Tidak ada action hapus. Nama proyek unik (case-insensitive). Hanya status `Aktif` yang
ditawarkan untuk input absensi baru.

Setiap proyek wajib punya **pelaksana**:

- `PT Sirla Sirli Puteri`
- `Mandor Khayat`

Keduanya masih dalam satu manajemen SSP. Nilai pelaksana divalidasi di backend; bila kosong
saat create, sistem memakai default `PT Sirla Sirli Puteri`. `pelaksanaList` pada response
dipakai frontend untuk mengisi dropdown & filter.

Contoh objek proyek:

```json
{
  "idProyek": "PRJ-0001",
  "nama": "Renovasi Gedung A",
  "lokasi": "Jl. Sudirman No. 12, Jakarta",
  "pelaksana": "PT Sirla Sirli Puteri",
  "status": "Aktif",
  "dibuatPada": "2026-12-01"
}
```

---

## Absensi

| Action | Payload | Response |
|---|---|---|
| `absensi.harian` | `{tanggal, proyekId?}` | `{tanggal, proyekId, rows[], proyekAktif[], ringkasan}` |
| `absensi.upsert` | `{uid, tanggal, proyekId, status, jamMasuk, jamPulang, jamLembur, keterangan}` | `{row}` |
| `absensi.bulk` | `{tanggal, proyekId, rows:[{uid,status,jamMasuk,jamPulang,jamLembur,keterangan}]}` | `{tersimpan, dilewati, errors[]}` |
| `absensi.sync` | `{rows:[{uid,tanggal,proyekId,status,jamMasuk,jamPulang}]}` | `{diperbarui, dilewati, lemburDipertahankan, errors[]}` |
| `absensi.rekap` | `{bulan, tahun, uid?, proyekId?, pelaksana?}` | `{items[], totals, periode, filter, tarifInfo, pelaksanaList, proyekList}` |
| `absensi.rekapProyek` | `{proyekId, dari, sampai}` | `{proyek, items[], totals, periode, tarifInfo}` |

Status absensi: `Hadir`, `Izin`, `Sakit`, `Alpha`. Jam `HH:mm`, lembur 0–12 (desimal).
Kunci unik **UID + Tanggal + ID Proyek**. Satu karyawan boleh punya beberapa baris pada tanggal
yang sama untuk proyek berbeda.

Contoh baris `absensi.harian`:

```json
{
  "id": "ABS-00012",
  "uid": "SSP-0001",
  "nama": "Budi Santoso",
  "statusKaryawan": "Aktif",
  "tanggal": "2026-12-14",
  "proyekId": "PRJ-0001",
  "proyekNama": "Renovasi Gedung A",
  "proyekPelaksana": "PT Sirla Sirli Puteri",
  "status": "Hadir",
  "jamMasuk": "08:00",
  "jamPulang": "17:00",
  "jamLembur": 1.5,
  "keterangan": "",
  "belumAbsen": false
}
```

Baris tanpa data ditandai `belumAbsen: true` dan `status: "Belum absen"`.

`absensi.rekap` mengembalikan per karyawan:

```json
{
  "uid": "SSP-0001", "nama": "Budi Santoso",
  "hadir": 20, "izin": 1, "sakit": 0, "alpha": 0,
  "hariKerja": 20, "totalLembur": 12.5,
  "upahHarian": 175000, "tarifLembur": 25000,
  "estimasiUpah": 3812500,
  "perProyek": [{ "nama": "Renovasi Gedung A", "pelaksana": "PT Sirla Sirli Puteri", "hariHadir": 12, "totalLembur": 8 }]
}
```

Hadir/Izin/Sakit/Alpha dihitung per **tanggal unik**, bukan per baris proyek.
`estimasiUpah = hari hadir × upah harian + total lembur × tarif lembur`.
`tarifInfo.mode` bernilai `global` (Script Property `LEMBUR_RATE`) atau `per_karyawan`
(`upah harian ÷ 7`). Filter opsional `pelaksana` membatasi rekap pada proyek milik
pelaksana tersebut; nilai lain ditolak dengan `VALIDASI`.

`absensi.sync` disiapkan untuk integrasi NFC/aplikasi absensi lain:

- hanya memperbarui baris yang sudah ada (tidak membuat baris baru),
- **tidak menyentuh kolom Jam Lembur**,
- baris yang memiliki lembur dilaporkan di `lemburDipertahankan`.

---

## Bon

| Action | Payload | Response |
|---|---|---|
| `bon.list` | `{uid?, dari?, sampai?, page?, pageSize?}` | `{items[], total, page, pageSize, totalPages, filter}` |
| `bon.create` | `{uid, tanggal, jumlah, keterangan, jenis, refId?}` | `{bon, saldo}` |
| `bon.saldo` | `{uid?}` | `{items[], total, jumlahKaryawan}` |

Jenis: `Bon`, `Pelunasan`, `Pembatalan`.

- `saldo = total Bon − total Pelunasan − total Pembatalan`.
- Pembatalan dengan `refId` (ID bon asal) otomatis memakai jumlah bon asal dan mencegah
  pembatalan ganda. Tanpa `refId`, berfungsi sebagai koreksi manual sebesar `jumlah`.
- Tidak ada action hapus. Semua koreksi meninggalkan jejak.

Contoh item `bon.list`:

```json
{
  "id": "BON-00003", "uid": "SSP-0001", "nama": "Budi Santoso",
  "tanggal": "2026-12-10", "jumlah": 500000,
  "keterangan": "Bon material", "jenis": "Bon", "dibuatPada": "2026-12-10"
}
```

---

## Gantungan

Ledger **terpisah** untuk mencatat absensi/upah karyawan yang **ditahan** dan belum boleh
dibayarkan. Gantungan **tidak** mengurangi estimasi upah di Rekap & Upah maupun total lembur
di Beranda.

| Action | Payload | Response |
|---|---|---|
| `gantungan.list` | `{uid?, dari?, sampai?, page?, pageSize?}` | `{items[], total, page, pageSize, totalPages, filter}` |
| `gantungan.create` | `{uid, tanggal, jenis, jumlahHari, keterangan}` | `{gantungan, saldo}` |
| `gantungan.saldo` | `{uid?}` | `{items[], total, totalHari, jumlahKaryawan}` |

Aturan:

- Dicatat **per karyawan** dalam satuan **hari upah** (0,5–100 hari per transaksi).
- Jenis: `Gantungan` (menahan) dan `Pelepasan` (membayarkan kembali).
- Saat `Gantungan` dibuat, nominal dihitung otomatis `jumlahHari × upahHarian karyawan`
  dan upah harian saat itu **disimpan** di baris ledger, sehingga perubahan upah di kemudian
  hari tidak mengubah nominal gantungan lama.
- `Pelepasan` dilakukan **manual oleh admin** (tidak otomatis berdasarkan tanggal/proyek).
  Backend menghitung nominal pelepasan dengan urutan **FIFO** berdasarkan ID entri
  (gantungan tertua dilepas lebih dulu) dan memakai upah yang tercatat saat gantungan dibuat.
  Jumlah hari yang dilepas tidak boleh melebihi saldo hari karyawan.
- Tidak ada action hapus. Koreksi memakai entri lawan.
- `saldoHari = total hari Gantungan − total hari Pelepasan`;
  `saldoNominal = total nominal Gantungan − total nominal Pelepasan`.

Contoh item `gantungan.list`:

```json
{
  "id": "GNT-0001", "uid": "SSP-0001", "nama": "Budi Santoso",
  "tanggal": "2026-11-01", "jenis": "Gantungan",
  "jumlahHari": 3, "upahHarian": 175000, "nominal": 525000,
  "keterangan": "Ditahan sampai proyek selesai", "dibuatPada": "2026-11-01"
}
```

Contoh item `gantungan.saldo`:

```json
{
  "uid": "SSP-0001", "nama": "Budi Santoso", "statusKaryawan": "Aktif",
  "totalHariDitahan": 3, "totalHariDilepas": 1, "saldoHari": 2,
  "totalNominalDitahan": 525000, "totalNominalDilepas": 175000, "saldoNominal": 350000
}
```

---

## Catatan implementasi

- Semua tanggal adalah string `yyyy-MM-dd`; jam `HH:mm`. Format Indonesia hanya di frontend.
- ID berurutan: `SSP-0001`, `PRJ-0001`, `ABS-00001`, `GNT-0001`, `BON-00001`.
- Penulisan memakai `LockService`; daftar karyawan/proyek di-cache 5 menit dan diinvalidasi saat berubah.
- `karyawan.list` mengembalikan seluruh data (di-cache) dan filter dilakukan di browser;
  `bon.list` memakai pagination server-side.
