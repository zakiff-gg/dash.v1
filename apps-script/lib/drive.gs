/**
 * drive.gs — folder & dokumen karyawan.
 * Struktur: [Root]/Karyawan/[UID] - [Nama]/{Pas Foto|KTP|MCU}
 */

function driveRoot_() {
  try {
    return DriveApp.getFolderById(getDriveRootId_());
  } catch (e) {
    throw appError_('SERVER', 'Folder Drive root tidak ditemukan atau tidak dapat diakses. Periksa DRIVE_ROOT_FOLDER_ID.');
  }
}

function safeFolderName_(value) {
  var s = trim_(value).replace(/[\\\/:*?"<>|#]/g, '').replace(/\s+/g, ' ');
  return s.slice(0, 80) || 'Tanpa Nama';
}

function safeFileName_(value) {
  var s = trim_(value).replace(/[\\\/:*?"<>|#]/g, '').replace(/\s+/g, ' ');
  return s.slice(0, 80) || 'dokumen';
}

function findChildFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : null;
}

function getOrCreateSubfolder_(parent, name) {
  return findChildFolder_(parent, name) || parent.createFolder(name);
}

function karyawanFolderName_(uid, nama) {
  return uid + ' - ' + safeFolderName_(nama);
}

/** Buat folder karyawan + 3 subfolder dokumen. Return ID folder. */
function createKaryawanFolder_(uid, nama) {
  var karyawanRoot = getOrCreateSubfolder_(driveRoot_(), 'Karyawan');
  var folderName = karyawanFolderName_(uid, nama);
  var folder = getOrCreateSubfolder_(karyawanRoot, folderName);
  Object.keys(DOC_FOLDERS_).forEach(function (jenis) {
    getOrCreateSubfolder_(folder, DOC_FOLDERS_[jenis]);
  });
  return folder.getId();
}

function ensureKaryawanFolder_(folderId, uid, nama) {
  var folder = null;
  if (folderId) {
    try { folder = DriveApp.getFolderById(folderId); } catch (e) { folder = null; }
  }
  if (!folder) return createKaryawanFolder_(uid, nama);
  Object.keys(DOC_FOLDERS_).forEach(function (jenis) {
    getOrCreateSubfolder_(folder, DOC_FOLDERS_[jenis]);
  });
  return folder.getId();
}

function renameKaryawanFolder_(folderId, uid, nama) {
  if (!folderId) return;
  try {
    DriveApp.getFolderById(folderId).setName(karyawanFolderName_(uid, nama));
  } catch (e) {
    console.warn('Gagal mengganti nama folder karyawan: ' + e.message);
  }
}

function fileInfo_(file, jenis) {
  var id = file.getId();
  var mime = file.getMimeType();
  return {
    fileId: id,
    jenis: jenis,
    nama: file.getName(),
    mime: mime,
    size: file.getSize(),
    updatedAt: file.getLastUpdated().toISOString(),
    isImage: /^image\//.test(mime),
    isPdf: mime === 'application/pdf',
    thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w800',
    previewUrl: 'https://drive.google.com/file/d/' + id + '/preview',
    openUrl: 'https://drive.google.com/file/d/' + id + '/view',
    downloadUrl: 'https://drive.google.com/uc?export=download&id=' + id
  };
}

/** Daftar dokumen 3 jenis untuk satu folder karyawan. */
function listDokumen_(folderId) {
  if (!folderId) return [];
  var folder;
  try { folder = DriveApp.getFolderById(folderId); } catch (e) { return []; }
  var out = [];
  Object.keys(DOC_FOLDERS_).forEach(function (jenis) {
    var sub = findChildFolder_(folder, DOC_FOLDERS_[jenis]);
    if (!sub) return;
    var files = sub.getFiles();
    var count = 0;
    while (files.hasNext() && count < 5) {
      out.push(fileInfo_(files.next(), jenis));
      count++;
    }
  });
  return out;
}

function uploadDokumen_(folderId, jenis, namaFile, mime, base64) {
  if (!DOC_FOLDERS_[jenis]) throw appError_('VALIDASI', 'Jenis dokumen tidak dikenal.');
  mime = trim_(mime).toLowerCase();
  if (mime === 'image/jpg') mime = 'image/jpeg';
  if (CONFIG.ALLOWED_UPLOAD_MIME.indexOf(mime) === -1) {
    throw appError_('VALIDASI', 'Tipe file tidak diizinkan. Gunakan JPG, PNG, atau PDF.');
  }

  var clean = str_(base64).replace(/^data:[^;]+;base64,/, '').replace(/\s/g, '');
  if (!clean) throw appError_('VALIDASI', 'Isi file kosong.');
  // Perkiraan ukuran sebelum decode (base64 membengkak ±33%).
  if (Math.ceil(clean.length * 3 / 4) > CONFIG.MAX_UPLOAD_BYTES) {
    throw appError_('VALIDASI', 'Ukuran file maksimal 5 MB.');
  }

  var bytes;
  try {
    bytes = Utilities.base64Decode(clean);
  } catch (e) {
    throw appError_('VALIDASI', 'File tidak valid atau gagal dibaca.');
  }
  if (bytes.length > CONFIG.MAX_UPLOAD_BYTES) {
    throw appError_('VALIDASI', 'Ukuran file maksimal 5 MB.');
  }

  var ext = mime === 'application/pdf' ? '.pdf' : (mime === 'image/png' ? '.png' : '.jpg');
  var baseName = safeFileName_(namaFile).replace(/\.[^.]+$/, '');
  var finalName = DOC_FOLDERS_[jenis] + ' - ' + (baseName || 'dokumen') + ext;

  var folder = getOrCreateSubfolder_(DriveApp.getFolderById(folderId), DOC_FOLDERS_[jenis]);

  // Satu file per jenis: file lama di subfolder jenis ini dipindah ke trash.
  var existing = folder.getFiles();
  while (existing.hasNext()) {
    existing.next().setTrashed(true);
  }

  var blob = Utilities.newBlob(bytes, mime, finalName);
  var file = folder.createFile(blob);
  return fileInfo_(file, jenis);
}

function hapusDokumen_(folderId, fileId) {
  var docs = listDokumen_(folderId);
  var exists = false;
  for (var i = 0; i < docs.length; i++) {
    if (docs[i].fileId === fileId) { exists = true; break; }
  }
  if (!exists) throw appError_('FORBIDDEN', 'Dokumen tidak ditemukan pada folder karyawan ini.');
  try {
    DriveApp.getFileById(fileId).setTrashed(true);
  } catch (e) {
    throw appError_('SERVER', 'Gagal menghapus file di Drive: ' + e.message);
  }
  return listDokumen_(folderId);
}
