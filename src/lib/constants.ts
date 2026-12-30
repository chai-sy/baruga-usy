import { NotificationItem, PageAccent, PageCategory, PostCategory, PostItem, ReactionEmoji, TimetableEntry } from '../types';

export const ADMIN_EMAIL = 'suspended.future@gmail.com';
export const DEV_DISPLAY_NAME = 'dev-01';
export const DEV_DEFAULT_ID = 'DEV-01';

export const LOGO_BARUGA = '/assets/aistudio/Baruga-logo_90fad58b.png';
export const LOGO_USY = '/assets/aistudio/USY__Logo_Circle__fbeb37d2.png';
export const LOGO_PDTI = '/assets/aistudio/PDTI__Object_Only_Logo__063f721c.png';
export const HERO_CAMPUS_PHOTO = '/src/assets/images/campus_hero_courtyard_1798216314413.jpg';

export const POST_LIFETIME_DAYS = 500;
export const POST_LIFETIME_MS = POST_LIFETIME_DAYS * 24 * 60 * 60 * 1000;

export const NOTIFICATION_LIFETIME_DAYS = 45;
export const NOTIFICATION_LIFETIME_MS = NOTIFICATION_LIFETIME_DAYS * 24 * 60 * 60 * 1000;

export const REACTION_EMOJIS: ReactionEmoji[] = ['👍', '❤️', '😂', '😮', '🙏', '🎉'];

export const CLASS_GROUPS = ['A', 'B', 'C', 'D', 'E', 'Reguler', 'Kelas Kerja'] as const;

export interface ClassTimeSlot {
  slot: number;
  label: string;
  start: string;
  end: string;
}

/** 10 standardized 50-min class periods with a 30-min ISHOMA break (13:00–13:30) after Jam ke-6. */
export const CLASS_TIME_SLOTS: ClassTimeSlot[] = [
  { slot: 1, label: 'Jam ke-1', start: '08:00', end: '08:50' },
  { slot: 2, label: 'Jam ke-2', start: '08:50', end: '09:40' },
  { slot: 3, label: 'Jam ke-3', start: '09:40', end: '10:30' },
  { slot: 4, label: 'Jam ke-4', start: '10:30', end: '11:20' },
  { slot: 5, label: 'Jam ke-5', start: '11:20', end: '12:10' },
  { slot: 6, label: 'Jam ke-6', start: '12:10', end: '13:00' },
  // Jeda ISHOMA: 13:00 – 13:30
  { slot: 7, label: 'Jam ke-7', start: '13:30', end: '14:20' },
  { slot: 8, label: 'Jam ke-8', start: '14:20', end: '15:10' },
  { slot: 9, label: 'Jam ke-9', start: '15:10', end: '16:00' },
  { slot: 10, label: 'Jam ke-10', start: '16:00', end: '16:50' },
];

export const ISHOMA_BREAK_LABEL = 'Jeda ISHOMA (13:00–13:30)';

export function timeToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '').split(':').map((n) => Number(n));
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 60 + m;
}

export function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  const as = timeToMinutes(aStart);
  const ae = timeToMinutes(aEnd);
  const bs = timeToMinutes(bStart);
  const be = timeToMinutes(bEnd);
  if (as < 0 || ae < 0 || bs < 0 || be < 0 || ae <= as || be <= bs) return false;
  return as < be && bs < ae;
}

export function findSlotNumberByTime(time: string, edge: 'start' | 'end'): number | null {
  const found = CLASS_TIME_SLOTS.find((s) => (edge === 'start' ? s.start === time : s.end === time));
  return found ? found.slot : null;
}

export function formatSlotRangeLabel(startTime: string, endTime: string): string {
  const s = findSlotNumberByTime(startTime, 'start');
  const e = findSlotNumberByTime(endTime, 'end');
  if (!s || !e || e < s) return '';
  return s === e ? `Jam ${s}` : `Jam ${s}–${e}`;
}

export function isClassRepAccount(profile?: { role?: string; isClassRep?: boolean } | null): boolean {
  return Boolean(profile && profile.role === 'mahasiswa' && profile.isClassRep === true);
}

export const STUDENT_BATCH_YEARS = [
  '2021',
  '2022',
  '2023',
  '2024',
  '2025',
  '2026',
  '2027',
  '2028',
  '2029',
  '2030',
] as const;

export function makeNimRegistryKey(nim: string): string {
  const clean = nim.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  return clean ? `nim_${clean}` : '';
}

export function isPostExpired(post: Pick<PostItem, 'createdAt' | 'expiresAt'>, nowMs: number = Date.now()): boolean {
  if (post.expiresAt && typeof post.expiresAt.toMillis === 'function') {
    return post.expiresAt.toMillis() < nowMs;
  }
  if (post.createdAt && typeof post.createdAt.toMillis === 'function') {
    return nowMs - post.createdAt.toMillis() > POST_LIFETIME_MS;
  }
  return false;
}

export function isNotificationExpired(
  notif: Pick<NotificationItem, 'createdAt' | 'expiresAt'>,
  nowMs: number = Date.now()
): boolean {
  if (notif.expiresAt && typeof notif.expiresAt.toMillis === 'function') {
    return notif.expiresAt.toMillis() < nowMs;
  }
  if (notif.createdAt && typeof notif.createdAt.toMillis === 'function') {
    return nowMs - notif.createdAt.toMillis() > NOTIFICATION_LIFETIME_MS;
  }
  return false;
}

export function isExecutiveLeader(profile?: { role?: string; isAdmin?: boolean; staffUnit?: string } | null): boolean {
  if (!profile) return false;
  if (profile.role !== 'dosen' && profile.role !== 'staf') return false;
  const unit = (profile.staffUnit || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return /^(rektor|wakil rektor( (i|ii|iii|iv|[1-4]))?|warek( (i|ii|iii|iv|[1-4]))?|wr( (i|ii|iii|iv|[1-4]))?)$/.test(
    unit
  );
}

export function isDevAccount(profile?: { role?: string; displayName?: string } | null): boolean {
  if (!profile) return false;
  return (
    profile.role === 'admin' ||
    (profile.displayName || '').trim().toLowerCase() === DEV_DISPLAY_NAME.toLowerCase()
  );
}

/**
 * Normalizes legacy study program formats (e.g. "Keperawatan (DIII)" -> "D3 Keperawatan",
 * "Manajemen (S1)" -> "S1 Manajemen") consistently across the entire UI.
 */
export function formatStudyProgramLabel(studyProgram?: string): string {
  const raw = (studyProgram || '').trim();
  if (!raw || raw === NON_PRODI_OPTION) return raw;
  const parenMatch = raw.match(/^(.+?)\s*\((DIII|D3|D4|DIV|S1|S2|S3)\)\s*$/i);
  if (parenMatch) {
    const name = parenMatch[1].trim();
    const degRaw = parenMatch[2].toUpperCase();
    const deg = degRaw === 'DIII' ? 'D3' : degRaw === 'DIV' ? 'D4' : degRaw;
    return `${deg} ${name}`;
  }
  return raw
    .replace(/\bDIII\b/gi, 'D3')
    .replace(/\bDIV\b/gi, 'D4')
    .replace(/\s+/g, ' ')
    .trim();
}

export function makeProdiMentionSlug(studyProgram: string): string {
  const normalized = formatStudyProgramLabel(studyProgram);
  return normalized.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function getShortProdiName(studyProgram: string): string {
  const normalized = formatStudyProgramLabel(studyProgram);
  return normalized.replace(/^(D3|D4|S1|S2|S3)\s+/i, '').trim() || normalized;
}

export function parseClassGroups(value?: string | null): string[] {
  const raw = (value || '').trim();
  if (!raw || raw.toLowerCase() === 'semua') return [];
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

export function formatClassGroupValue(groups: string[]): string {
  const clean = Array.from(new Set(groups.map((g) => g.trim()).filter(Boolean)));
  if (clean.length === 0 || clean.some((g) => g.toLowerCase() === 'semua')) return 'Semua';
  return clean.join(',');
}

export function formatClassGroupDisplay(classGroup?: string | null): string {
  const parts = parseClassGroups(classGroup);
  if (parts.length === 0) return 'Semua Kelas';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} & ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')} & ${parts[parts.length - 1]}`;
}

export function doesCourseMatchStudentClass(
  courseClassGroup?: string | null,
  studentClassGroup?: string | null
): boolean {
  const courseGroups = parseClassGroups(courseClassGroup);
  if (courseGroups.length === 0) return true;
  if (!studentClassGroup || !studentClassGroup.trim()) return true;
  const studentLower = studentClassGroup.trim().toLowerCase();
  return courseGroups.some((g) => g.toLowerCase() === studentLower);
}

export function doClassGroupsOverlap(groupA?: string | null, groupB?: string | null): boolean {
  const a = parseClassGroups(groupA);
  const b = parseClassGroups(groupB);
  if (a.length === 0 || b.length === 0) return true;
  const setA = new Set(a.map((x) => x.toLowerCase()));
  return b.some((x) => setA.has(x.toLowerCase()));
}

export function formatClassLabel(studyProgram: string, classGroup: string): string {
  const short = getShortProdiName(studyProgram);
  const parts = parseClassGroups(classGroup);
  if (parts.length === 0) return `${short} (Semua Kelas)`;
  return `${short} ${formatClassGroupDisplay(classGroup)}`;
}

export function getSafeHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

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
  'D3 Keperawatan',
  'D3 Kebidanan',
  'S1 Manajemen',
  'S1 Hukum',
  'S1 Kimia',
  'S1 Administrasi Kesehatan',
  'S1 Teknik Lingkungan',
  'S1 Desain Komunikasi Visual',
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
  if (role === 'admin') return DEV_DISPLAY_NAME;
  if (role === 'dosen') return 'Dosen';
  if (role === 'staf') return 'Staf / Tendik';
  return 'Mahasiswa';
}

export function timelineIdentity(params: {
  role: string;
  studyProgram?: string;
  faculty?: string;
  staffUnit?: string;
  displayName?: string;
}): { primary: string; secondary: string } {
  const { role, studyProgram = '', faculty = '', staffUnit = '', displayName = '' } = params;
  if (role === 'admin' || displayName.trim().toLowerCase() === DEV_DISPLAY_NAME.toLowerCase()) {
    return { primary: 'developer account', secondary: '' };
  }
  const cleanProdi =
    studyProgram && studyProgram !== NON_PRODI_OPTION
      ? formatStudyProgramLabel(studyProgram)
      : '';
  const cleanFaculty = faculty?.trim() || '';
  const cleanUnit = staffUnit?.trim() || '';

  if (role === 'dosen') {
    return { primary: 'Dosen', secondary: cleanProdi || cleanFaculty };
  }
  if (role === 'mahasiswa') {
    return { primary: 'Mahasiswa', secondary: cleanProdi || cleanFaculty };
  }
  if (role === 'staf') {
    if (cleanUnit) {
      const label = /^staf\b/i.test(cleanUnit) ? cleanUnit : `Staf ${cleanUnit}`;
      return { primary: label, secondary: '' };
    }
    return { primary: 'Staf / Tendik', secondary: cleanProdi };
  }
  return { primary: 'developer account', secondary: '' };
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
  managersOnly?: boolean;
}

export const DEFAULT_OFFICIAL_PAGES: DefaultPagePreset[] = [
  {
    id: 'preset_rektorat_usy',
    name: 'Rektorat',
    handle: 'rektorat_usy',
    category: 'Info Kampus',
    description: 'Laman resmi pimpinan Universitas Syekh Yusuf Al Makassari Gowa untuk edaran, kebijakan, dan informasi strategis kampus.',
    accent: 'indigo',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_lpm_usy',
    name: 'Lembaga Penjaminan Mutu',
    handle: 'lpm_usy',
    category: 'Lembaga',
    description: 'Laman resmi Lembaga Penjaminan Mutu (LPM) USY untuk standar mutu, akreditasi, audit internal, dan dokumen penjaminan mutu.',
    accent: 'indigo',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_lppm_usy',
    name: 'Lembaga Penelitian dan Pengabdian Masyarakat',
    handle: 'lppm_usy',
    category: 'Lembaga',
    description: 'Laman resmi LPPM USY untuk informasi riset, hibah penelitian, pengabdian masyarakat, jurnal ilmiah, dan KKN.',
    accent: 'violet',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_pdti_usy',
    name: 'Pusat Data dan Teknologi Informasi',
    handle: 'pdti_usy',
    category: 'Lembaga',
    description: 'Laman resmi Pusat Data dan Teknologi Informasi (PDTI) USY untuk layanan digital, pangkalan data, dan panduan sistem kampus.',
    accent: 'violet',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_lembaga_halal_usy',
    name: 'Lembaga Halal',
    handle: 'lembaga_halal_usy',
    category: 'Lembaga',
    description: 'Laman resmi Lembaga Halal USY untuk pendampingan, edukasi, sertifikasi, dan kajian produk halal.',
    accent: 'emerald',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_lpksy_usy',
    name: 'Lembaga Pengembangan Kajian Syekh Yusuf',
    handle: 'lpksy_usy',
    category: 'Lembaga',
    description: 'Laman resmi Lembaga Pengembangan Kajian Syekh Yusuf (LPKSY) USY untuk literasi, penelitian, dan pengembangan kajian ketokohan Syekh Yusuf Al Makassari.',
    accent: 'amber',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_prodi_d3_keperawatan',
    name: 'Prodi D3 Keperawatan',
    handle: 'prodi_d3_keperawatan',
    category: 'Prodi',
    description: 'Laman resmi Program Studi D3 Keperawatan USY (dikelola pengelola yang ditunjuk dev-01) untuk info akademik, praktik, dan pengumuman resmi prodi.',
    accent: 'emerald',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_prodi_d3_kebidanan',
    name: 'Prodi D3 Kebidanan',
    handle: 'prodi_d3_kebidanan',
    category: 'Prodi',
    description: 'Laman resmi Program Studi D3 Kebidanan USY (dikelola pengelola yang ditunjuk dev-01) untuk info akademik, praktik, dan pengumuman resmi prodi.',
    accent: 'sky',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_prodi_s1_manajemen',
    name: 'Prodi S1 Manajemen',
    handle: 'prodi_s1_manajemen',
    category: 'Prodi',
    description: 'Laman resmi Program Studi S1 Manajemen USY (dikelola pengelola yang ditunjuk dev-01) untuk info akademik, seminar, dan pengumuman resmi prodi.',
    accent: 'amber',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_prodi_s1_hukum',
    name: 'Prodi S1 Hukum',
    handle: 'prodi_s1_hukum',
    category: 'Prodi',
    description: 'Laman resmi Program Studi S1 Hukum USY (dikelola pengelola yang ditunjuk dev-01) untuk info akademik, kajian hukum, dan pengumuman resmi prodi.',
    accent: 'indigo',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_prodi_s1_adm_kesehatan',
    name: 'Prodi S1 Administrasi Kesehatan',
    handle: 'prodi_s1_adm_kesehatan',
    category: 'Prodi',
    description: 'Laman resmi Program Studi S1 Administrasi Kesehatan USY (dikelola pengelola yang ditunjuk dev-01) untuk info akademik dan pengumuman resmi prodi.',
    accent: 'magenta',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_prodi_s1_kimia',
    name: 'Prodi S1 Kimia',
    handle: 'prodi_s1_kimia',
    category: 'Prodi',
    description: 'Laman resmi Program Studi S1 Kimia USY (dikelola pengelola yang ditunjuk dev-01) untuk info akademik, praktikum, dan pengumuman resmi prodi.',
    accent: 'violet',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_prodi_s1_teknik_lingkungan',
    name: 'Prodi S1 Teknik Lingkungan',
    handle: 'prodi_s1_teknik_lingkungan',
    category: 'Prodi',
    description: 'Laman resmi Program Studi S1 Teknik Lingkungan USY (dikelola pengelola yang ditunjuk dev-01) untuk info akademik, lab, dan pengumuman resmi prodi.',
    accent: 'emerald',
    isOfficial: true,
    managersOnly: true,
  },
  {
    id: 'preset_prodi_s1_dkv',
    name: 'Prodi S1 Desain Komunikasi Visual',
    handle: 'prodi_s1_dkv',
    category: 'Prodi',
    description: 'Laman resmi Program Studi S1 Desain Komunikasi Visual USY (dikelola pengelola yang ditunjuk dev-01) untuk info akademik, pameran, dan pengumuman resmi prodi.',
    accent: 'sky',
    isOfficial: true,
    managersOnly: true,
  },
];

export function hasPageManagers(page?: { managerIds?: string[] } | null): boolean {
  return Boolean(page && Array.isArray(page.managerIds) && page.managerIds.length > 0);
}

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

export function makeInviteToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let rand = '';
  for (let i = 0; i < bytes.length; i++) {
    rand += alphabet[bytes[i] % alphabet.length];
  }
  return `inv_${rand}`;
}

export const ONLINE_WINDOW_MS = 5 * 60 * 1000;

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

export function detectClientDevice(): 'mobile' | 'web' {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return 'mobile';
  try {
    if (window.matchMedia('(display-mode: standalone)').matches && window.innerWidth <= 900) {
      return 'mobile';
    }
    if (window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= 900) {
      return 'mobile';
    }
  } catch {
    // ignore matchMedia errors
  }
  return 'web';
}
