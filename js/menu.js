/**
 * menu.js — REGISTRY MENU.
 * Menambah menu baru cukup tambah file di js/modules/ lalu tambah satu entri di sini.
 */
export const MENU = [
  {
    id: 'dashboard',
    label: 'Beranda',
    icon: 'home',
    module: 'dashboard'
  },
  {
    id: 'karyawan',
    label: 'Karyawan',
    icon: 'users',
    module: 'karyawan'
  },
  {
    id: 'absensi',
    label: 'Absensi',
    icon: 'clock',
    children: [
      { id: 'absensi-harian', label: 'Absensi Harian', icon: 'calendar', module: 'absensi-harian' },
      { id: 'absensi-rekap', label: 'Rekap & Upah', icon: 'chart', module: 'absensi-rekap' },
      { id: 'proyek', label: 'Master Proyek', icon: 'briefcase', module: 'proyek' }
    ]
  },
  {
    id: 'gantungan',
    label: 'Gantungan',
    icon: 'lock',
    module: 'gantungan'
  },
  {
    id: 'bon',
    label: 'Bon',
    icon: 'wallet',
    module: 'bon'
  }
];

export function flattenMenu() {
  const out = [];
  MENU.forEach((item) => {
    if (item.children) {
      item.children.forEach((child) => out.push({ ...child, group: item.id }));
    } else if (item.module) {
      out.push({ ...item, group: null });
    }
  });
  return out;
}

export function findRoute(id) {
  return flattenMenu().find((item) => item.id === id) || null;
}

export function findParentGroup(id) {
  const parent = MENU.find((item) => item.children && item.children.some((child) => child.id === id));
  return parent ? parent.id : null;
}

export function menuLabel(id) {
  const route = findRoute(id);
  return route ? route.label : 'Beranda';
}
