import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  DocumentData,
  getDocs,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  startAfter,
  where,
} from 'firebase/firestore';
import {
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Clock3,
  Home,
  LayoutGrid,
  Lock,
  MessageCircle,
  Moon,
  PenLine,
  SlidersHorizontal,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  HERO_CAMPUS_PHOTO,
  isPostExpired,
  LOGO_BARUGA,
  LOGO_USY,
  POST_CATEGORIES,
} from '../lib/constants';
import { PostCategory, PostItem, UserProfile } from '../types';
import { PostCard } from './PostCard';

interface PublicTimelineViewProps {
  authUser: User | null;
  profile: UserProfile | null;
  isDark: boolean;
  heroBannerUrl?: string;
  heroBannerReady?: boolean;
  onToggleTheme: () => void;
  onOpenAuthWall: (reason: string) => void;
}

const PREVIEW_PAGE_SIZE = 15;

export function PublicTimelineView({
  authUser,
  profile,
  isDark,
  heroBannerUrl,
  heroBannerReady = true,
  onToggleTheme,
  onOpenAuthWall,
}: PublicTimelineViewProps) {
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [filter, setFilter] = useState<'Semua' | PostCategory>('Semua');
  const [showFilters, setShowFilters] = useState(false);
  const [heroError, setHeroError] = useState(false);

  useEffect(() => {
    setHeroError(false);
  }, [heroBannerUrl]);

  const toMillis = (ts?: { toMillis?: () => number } | null): number => {
    if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
    return 0;
  };

  const orderedDescRef = React.useRef(true);

  const loadPreviewPosts = useCallback(async () => {
    setLoading(true);
    try {
      let snap;
      try {
        snap = await getDocs(
          query(
            collection(db, 'posts'),
            where('status', '==', 'active'),
            orderBy('createdAt', 'desc'),
            limit(PREVIEW_PAGE_SIZE)
          )
        );
        orderedDescRef.current = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        const code = (err as { code?: string } | null)?.code || '';
        if (!(code === 'failed-precondition' || msg.includes('index'))) throw err;
        orderedDescRef.current = false;
        snap = await getDocs(
          query(
            collection(db, 'posts'),
            where('status', '==', 'active'),
            limit(PREVIEW_PAGE_SIZE)
          )
        );
      }
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<PostItem, 'id'>) }))
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      setPosts(list);
      setLastDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length >= PREVIEW_PAGE_SIZE);
    } catch (error) {
      console.error('Preview timeline load error:', error);
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPreviewPosts();
  }, [loadPreviewPosts]);

  const handleLoadMore = async () => {
    if (!lastDoc) return;
    try {
      const q = orderedDescRef.current
        ? query(
            collection(db, 'posts'),
            where('status', '==', 'active'),
            orderBy('createdAt', 'desc'),
            startAfter(lastDoc),
            limit(PREVIEW_PAGE_SIZE)
          )
        : query(
            collection(db, 'posts'),
            where('status', '==', 'active'),
            startAfter(lastDoc),
            limit(PREVIEW_PAGE_SIZE)
          );
      const snap = await getDocs(q);
      const more = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PostItem, 'id'>) }));
      setPosts((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...prev, ...more.filter((x) => !ids.has(x.id))].sort(
          (a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)
        );
      });
      setLastDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length >= PREVIEW_PAGE_SIZE);
    } catch (error) {
      console.error('Preview load more error:', error);
    }
  };

  const filteredPosts = useMemo(
    () =>
      posts
        .filter((p) => !isPostExpired(p))
        .filter((p) => filter === 'Semua' || p.category === filter)
        .sort((a, b) => Number(b.isPinned) - Number(a.isPinned)),
    [posts, filter]
  );

  const statusLabel = !authUser
    ? 'Masuk'
    : !profile
    ? 'Aktifkan Akun'
    : profile.verificationStatus === 'pending'
    ? 'Status Verifikasi'
    : 'Perbaiki Data';

  const navItems = [
    { id: 'beranda', label: 'Beranda', icon: Home, active: true },
    { id: 'akademik', label: 'Akademik', icon: CalendarDays, active: false },
    { id: 'page', label: 'Laman', icon: LayoutGrid, active: false },
    { id: 'pesan', label: 'Pesan', icon: MessageCircle, active: false },
    { id: 'profil', label: 'Profil', icon: UserIcon, active: false },
  ];

  return (
    <div className="min-h-screen bg-[#F6F7FA] dark:bg-[#0C0E17] text-[#111322] dark:text-[#F1F3FA] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-white dark:bg-[#121520] border-r border-[#E4E7F0] dark:border-[#24293B] p-5 justify-between z-30">
        <div className="space-y-7">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            aria-label="Kembali ke atas"
            className="flex items-center gap-2.5 px-2 py-1 rounded-xl hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E] transition-colors cursor-pointer text-left"
          >
            <img src={LOGO_BARUGA} alt="Baruga USY" className="w-8 h-8 object-contain shrink-0 rounded-lg" />
            <span className="text-lg font-extrabold tracking-tight whitespace-nowrap">
              <span className="text-pdti-gradient">Baruga</span> USY
            </span>
          </button>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (!item.active) {
                      onOpenAuthWall(`membuka menu ${item.label}`);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                    item.active
                      ? 'bg-pdti-gradient text-white shadow-xs'
                      : 'text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    {item.label}
                  </span>
                  {!item.active && <Lock className="w-3.5 h-3.5 opacity-45" />}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5 pt-4 border-t border-[#EFF1F6] dark:border-[#212638]">
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E] cursor-pointer"
          >
            <span>{isDark ? 'Mode Gelap' : 'Mode Terang'}</span>
            {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => onOpenAuthWall('bergabung dan berinteraksi di Baruga USY')}
            className="w-full py-2.5 px-4 rounded-xl bg-pdti-gradient text-white text-xs font-semibold hover:opacity-95 transition-opacity cursor-pointer"
          >
            {statusLabel}
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-white/95 dark:bg-[#121520]/95 backdrop-blur border-b border-[#E4E7F0] dark:border-[#24293B] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Kembali ke atas"
          className="flex items-center gap-2 shrink-0 cursor-pointer"
        >
          <img src={LOGO_BARUGA} alt="Baruga USY" className="w-7 h-7 object-contain rounded-lg" />
          <span className="text-base font-extrabold tracking-tight whitespace-nowrap">
            <span className="text-pdti-gradient">Baruga</span> USY
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Ubah tema"
            className="p-2 rounded-lg text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => onOpenAuthWall('bergabung dan berinteraksi di Baruga USY')}
            className="px-3 py-1.5 rounded-lg bg-pdti-gradient text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            {statusLabel}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 pb-24 lg:pb-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 lg:py-7 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-8 w-full min-w-0 space-y-4">
            {/* Compact Status Banner if signed in & pending */}
            {authUser && profile?.verificationStatus === 'pending' && (
              <button
                type="button"
                onClick={() => onOpenAuthWall('melihat status verifikasi akun Anda')}
                className="w-full text-left flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#3E4095]/10 dark:bg-[#3E4095]/25 border border-[#3E4095]/20 cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Clock3 className="w-4 h-4 shrink-0 text-[#3E4095] dark:text-[#A8ADF7]" />
                  <div className="text-xs leading-snug">
                    <span className="font-bold text-[#2D2F73] dark:text-[#D5D8FF]">
                      Menunggu verifikasi Pangkalan Data USY.
                    </span>{' '}
                    <span className="text-[#4F556D] dark:text-[#AEB4CC]">
                      Anda sudah bisa membaca linimasa; interaksi terbuka setelah akun disetujui.
                    </span>
                  </div>
                </div>
              </button>
            )}

            {/* Compact Editorial Hero Card inviting visitors to explore & join */}
            <div className="relative rounded-2xl overflow-hidden border border-[#E4E7F0] dark:border-[#262B3D] bg-[#16192B]">
              {!heroBannerReady ? (
                <div className="w-full h-40 sm:h-48 bg-[#1E2235] animate-pulse" aria-hidden="true" />
              ) : !heroError ? (
                <img
                  src={heroBannerUrl || HERO_CAMPUS_PHOTO}
                  alt="Halaman Universitas Syekh Yusuf Al Makassari Gowa"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroError(true)}
                  className="w-full h-40 sm:h-48 object-cover"
                />
              ) : (
                <div className="w-full h-40 sm:h-48 bg-pdti-gradient" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0C0E17]/90 via-[#0C0E17]/45 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3 text-white">
                <div className="space-y-1 max-w-md">
                  <div className="text-[11px] font-medium text-white/80">
                    Universitas Syekh Yusuf Al Makassari Gowa
                  </div>
                  <h1 className="text-lg sm:text-xl font-extrabold tracking-tight leading-snug">
                    Ikuti kabar kampus &amp; terhubung sesama civitas USY
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAuthWall('membuat atau mengaktifkan akun Baruga USY')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-white text-[#3E4095] text-xs font-bold hover:bg-[#F3F4FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {!authUser ? 'Masuk / Daftar' : statusLabel}
                </button>
              </div>
            </div>

            {/* Feed Header + Composer Trigger */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setShowFilters((v) => !v)}
                    aria-expanded={showFilters}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                      showFilters || filter !== 'Semua'
                        ? 'bg-[#3E4095]/10 dark:bg-[#673A94]/25 border-[#3E4095]/30 dark:border-[#9B6ED6]/45 text-[#3E4095] dark:text-[#D9C0FF]'
                        : 'bg-white dark:bg-[#151824] border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC] hover:border-[#673A94]/40'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Filter</span>
                    {filter !== 'Semua' && (
                      <span className="inline-flex items-center gap-1 pl-1 border-l border-current/25">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#C62C90] dark:bg-[#F06EC0]" />
                        {filter}
                      </span>
                    )}
                    {showFilters ? (
                      <ChevronUp className="w-3.5 h-3.5 opacity-75" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                    )}
                  </button>
                  {filter !== 'Semua' && !showFilters && (
                    <button
                      type="button"
                      onClick={() => setFilter('Semua')}
                      aria-label="Hapus filter kategori"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-xl bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#69708A] dark:text-[#9AA1BA] hover:text-[#C62C90] transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reset
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAuthWall('membuat kiriman baru')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-pdti-gradient text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PenLine className="w-3.5 h-3.5" />
                  Kirim
                </button>
              </div>

              {showFilters && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['Semua', ...POST_CATEGORIES] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setFilter(item)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        filter === item
                          ? 'bg-[#3E4095] dark:bg-[#673A94] text-white'
                          : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC] hover:border-[#673A94]/40'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Public Read-Only Timeline Feed */}
            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-36 rounded-2xl bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] animate-pulse"
                  />
                ))}
              </div>
            ) : filteredPosts.length === 0 ? (
              <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-8 text-center space-y-3">
                <div className="text-base font-bold">Linimasa Baruga USY segera ramai</div>
                <p className="text-sm text-[#585E75] dark:text-[#9AA1BA] max-w-sm mx-auto leading-relaxed">
                  {filter === 'Semua'
                    ? 'Belum ada kiriman publik untuk ditampilkan. Masuk atau aktifkan akun civitas Anda untuk mulai berbagi info kampus.'
                    : `Belum ada kiriman di kategori ${filter}.`}
                </p>
                <button
                  type="button"
                  onClick={() => onOpenAuthWall('menulis kiriman pertama di Baruga USY')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
                >
                  <PenLine className="w-4 h-4" />
                  {!authUser ? 'Masuk untuk Mulai Berbagi' : statusLabel}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPosts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={null}
                    isLiked={false}
                    isBookmarked={false}
                    onToggleLike={async () => {}}
                    onToggleBookmark={async () => {}}
                    onDeleted={() => {}}
                    onUpdated={() => {}}
                    onRequireAuth={onOpenAuthWall}
                  />
                ))}

                {hasMore && (
                  <button
                    type="button"
                    onClick={handleLoadMore}
                    className="w-full py-2.5 text-sm font-semibold rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] text-[#3E4095] dark:text-[#A8ADF7] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
                  >
                    Muat lebih banyak
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Desktop Right Rail */}
          <aside className="hidden xl:block xl:col-span-4 space-y-4 sticky top-7">
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-3">
                <img src={LOGO_USY} alt="USY Gowa" className="w-11 h-11 object-contain shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold leading-tight">Gabung di Baruga USY</div>
                  <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                    Khusus Dosen, Mahasiswa &amp; Staf USY
                  </div>
                </div>
              </div>
              <p className="text-xs text-[#4F556D] dark:text-[#AEB4CC] leading-relaxed">
                Anda dapat membaca linimasa kampus secara bebas. Untuk menyukai, berkomentar, membuat Laman, membuka jadwal kuliah, atau mengirim pesan, silakan aktifkan akun civitas Anda.
              </p>
              <button
                type="button"
                onClick={() => onOpenAuthWall('mengaktifkan akun civitas USY')}
                className="w-full py-2.5 px-4 rounded-xl bg-pdti-gradient text-white text-xs font-semibold hover:opacity-95 transition-opacity cursor-pointer"
              >
                {!authUser ? 'Masuk dengan Google' : statusLabel}
              </button>
              <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] pt-2 border-t border-[#EFF1F6] dark:border-[#212638]">
                Gratis &middot; Ramah browser ponsel &middot; Verifikasi oleh Pangkalan Data USY
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#121520]/95 backdrop-blur border-t border-[#E4E7F0] dark:border-[#24293B] pb-safe">
        <div className="grid grid-cols-5 h-15">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (!item.active) {
                    onOpenAuthWall(`membuka menu ${item.label}`);
                  }
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  item.active
                    ? 'text-[#673A94] dark:text-[#D5B8FF]'
                    : 'text-[#69708A] dark:text-[#8F96B2]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate">{item.label}</span>
                {item.active && (
                  <span className="absolute top-0 inset-x-5 h-0.5 rounded-full bg-pdti-gradient" />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
