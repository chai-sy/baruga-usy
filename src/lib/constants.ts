import { PageAccent, PageCategory, PostCategory, TimetableEntry } from '../types';

export const ADMIN_EMAIL = 'suspended.future@gmail.com';

export const LOGO_BARUGA = '/assets/aistudio/Baruga-logo_90fad58b.png';
export const LOGO_USY = '/assets/aistudio/USY__Logo_Circle__fbeb37d2.png';
export const LOGO_PDTI = '/assets/aistudio/PDTI__Object_Only_Logo__063f721c.png';
export const HERO_CAMPUS_PHOTO = '/src/assets/images/campus_hero_courtyard_1798216314413.jpg';

export const VALIDATION_LIMITS = {
  displayNameMax: 80,
  facultyMax: 100,
  studyProgramMax: 100,
  nimNidnMax: 32,
  batchYearMax: 10,
  bioMax: 280,
  postContentMax: 2500,
  linkUrlMax: 500,
  linkTitleMax: 120,
  commentMax: 1000,
  pageNameMax: 80,
  pageHandleMax: 40,
  pageDescMax: 400,
  chatNameMax: 80,
  chatDescMax: 240,
  messageMax: 1500,
  reportReasonMax: 500,
};

export const POST_CATEGORIES: PostCategory[] = [
  'Umum',
  'Akademik',
  'Tanya Tugas',
  'Beasiswa',
  'Lost & Found',
  'Pengumuman',
];

export const PAGE_CATEGORIES: PageCategory[] = [
  'Lembaga',
  'Prodi',
  'Organisasi',
  'UKM',
  'Akademik',
  'Info Kampus',
];

export const WEEK_DAYS: TimetableEntry['day'][] = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

export const GRADE_POINTS: Record<string, number> = {
  A: 4.0,
  'A-': 3.7,
  'B+': 3.3,
  B: 3.0,
  'B-': 2.7,
  'C+': 2.3,
  C: 2.0,
  D: 1.0,
  E: 0.0,
};

export const ACCENT_SWATCHES: Record<
  PageAccent,
  { bg: string; soft: string; text: string; border: string; label: string }
> = {
  indigo: {
    bg: 'bg-[#3E4095]',
    soft: 'bg-[#3E4095]/10 dark:bg-[#3E4095]/28',
    text: 'text-[#3E4095] dark:text-[#A8ADF7]',
    border: 'border-[#3E4095]/25 dark:border-[#8B90F5]/30',
    label: 'Indigo PDTI',
  },
  violet: {
    bg: 'bg-[#673A94]',
    soft: 'bg-[#673A94]/10 dark:bg-[#673A94]/28',
    text: 'text-[#673A94] dark:text-[#CFA6F7]',
    border: 'border-[#673A94]/25 dark:border-[#B486E8]/30',
    label: 'Violet PDTI',
  },
  magenta: {
    bg: 'bg-[#C62C90]',
    soft: 'bg-[#C62C90]/10 dark:bg-[#C62C90]/25',
    text: 'text-[#A8207A] dark:text-[#F095CE]',
    border: 'border-[#C62C90]/25 dark:border-[#E975C2]/30',
    label: 'Magenta PDTI',
  },
  emerald: {
    bg: 'bg-[#1D7A58]',
    soft: 'bg-[#1D7A58]/10 dark:bg-[#1D7A58]/25',
    text: 'text-[#166246] dark:text-[#7CD7B3]',
    border: 'border-[#1D7A58]/25 dark:border-[#7CD7B3]/25',
    label: 'Hijau USY',
  },
  amber: {
    bg: 'bg-[#B47A12]',
    soft: 'bg-[#B47A12]/10 dark:bg-[#B47A12]/25',
    text: 'text-[#8C5E0C] dark:text-[#F1C468]',
    border: 'border-[#B47A12]/25 dark:border-[#F1C468]/25',
    label: 'Emas',
  },
  sky: {
    bg: 'bg-[#1D6D9B]',
    soft: 'bg-[#1D6D9B]/10 dark:bg-[#1D6D9B]/25',
    text: 'text-[#17577D] dark:text-[#7FC4EA]',
    border: 'border-[#1D6D9B]/25 dark:border-[#7FC4EA]/25',
    label: 'Biru Langit',
  },
};

export const STUDY_PROGRAMS = [
  'Keperawatan (DIII)',
  'Kebidanan (DIII)',
  'Manajemen (S1)',
  'Hukum (S1)',
  'Kimia (S1)',
  'Administrasi Kesehatan (S1)',
  'Teknik Lingkungan (S1)',
  'Desain Komunikasi Visual (S1)',
] as const;

export const NON_PRODI_OPTION = 'Unit Kampus (Non-Prodi)';

export const STAFF_UNIT_SUGGESTIONS = [
  'Rektor',
  'Wakil Rektor',
  'Ketua Prodi',
  'Sekretaris Prodi',
  'Staf PDTI',
  'Kemahasiswaan',
  'Akademik & BAUK',
  'Perpustakaan',
  'Admin Prodi',
];

export function formatRelativeTime(dateInput?: { toDate?: () => Date } | Date | null): string {
  if (!dateInput) return 'baru saja';
  const date =
    typeof dateInput === 'object' && 'toDate' in dateInput && typeof dateInput.toDate === 'function'
      ? dateInput.toDate()
      : dateInput instanceof Date
      ? dateInput
      : null;
  if (!date) return 'baru saja';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}j`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}h`;
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: diffDay > 300 ? 'numeric' : undefined });
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function sanitizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.slice(0, VALIDATION_LIMITS.linkUrlMax);
  }
  return '';
}

export function roleLabel(role: string): string {
  if (role === 'admin') return 'Admin Pangkalan Data';
  if (role === 'dosen') return 'Dosen';
  if (role === 'staf') return 'Staf / Tendik';
  return 'Mahasiswa';
}

export function hasAdminAccess(profile?: { role?: string; isAdmin?: boolean } | null): boolean {
  return Boolean(profile && (profile.role === 'admin' || profile.isAdmin === true));
}

export interface DefaultPagePreset {
  id: string;
  name: string;
  handle: string;
  category: PageCategory;
  description: string;
  accent: PageAccent;
  isOfficial: boolean;
}

export const DEFAULT_OFFICIAL_PAGES: DefaultPagePreset[] = [
  {
    id: 'preset_rektorat_usy',
    name: 'Rektorat USY',
    handle: 'rektorat_usy',
    category: 'Info Kampus',
    description: 'Laman resmi pimpinan Universitas Syekh Yusuf Al Makassari Gowa untuk edaran, kebijakan, dan informasi strategis kampus.',
    accent: 'indigo',
    isOfficial: true,
  },
  {
    id: 'preset_pdti_usy',
    name: 'PDTI USY',
    handle: 'pdti_usy',
    category: 'Akademik',
    description: 'Laman resmi Pangkalan Data & Teknologi Informasi USY untuk layanan digital, kalender akademik, dan panduan sistem.',
    accent: 'violet',
    isOfficial: true,
  },
  {
    id: 'preset_bem_usy',
    name: 'BEM USY',
    handle: 'bem_usy',
    category: 'Organisasi',
    description: 'Laman resmi Badan Eksekutif Mahasiswa USY untuk kegiatan kemahasiswaan, aspirasi, dan kolaborasi antar prodi.',
    accent: 'magenta',
    isOfficial: true,
  },
  ...STUDY_PROGRAMS.map((prodi, idx): DefaultPagePreset => {
    const cleanHandle = `hmj_${prodi
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')}`.slice(0, 40);
    const palette: PageAccent[] = ['emerald', 'sky', 'amber', 'indigo', 'violet', 'magenta', 'emerald', 'sky'];
    return {
      id: `preset_${cleanHandle}`,
      name: `HMJ ${prodi}`,
      handle: cleanHandle,
      category: 'Prodi',
      description: `Laman resmi Himpunan Mahasiswa Jurusan / Program Studi ${prodi} Universitas Syekh Yusuf Al Makassari Gowa.`,
      accent: palette[idx % palette.length],
      isOfficial: true,
    };
  }),
];

export function isPageManager(
  page?: { creatorId?: string; managerIds?: string[] } | null,
  profile?: { uid?: string; role?: string; isAdmin?: boolean } | null
): boolean {
  if (!page || !profile || !profile.uid) return false;
  if (hasAdminAccess(profile)) return true;
  if (page.creatorId === profile.uid) return true;
  return Array.isArray(page.managerIds) && page.managerIds.includes(profile.uid);
}

export function slugifyHandle(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, VALIDATION_LIMITS.pageHandleMax);
}

export function makeDmChatId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return `dm_${sorted[0]}_${sorted[1]}`.slice(0, 128);
}

export function makeSafeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '');
}

export const ONLINE_WINDOW_MS = 3.5 * 60 * 1000;

export function isUserOnline(
  presence?: { isOnline?: boolean; lastSeenAt?: { toMillis?: () => number } | null } | null,
  nowMs: number = Date.now()
): boolean {
  if (!presence || presence.isOnline !== true) return false;
  const lastMs =
    presence.lastSeenAt && typeof presence.lastSeenAt.toMillis === 'function'
      ? presence.lastSeenAt.toMillis()
      : 0;
  if (!lastMs) return false;
  return nowMs - lastMs <= ONLINE_WINDOW_MS;
}
