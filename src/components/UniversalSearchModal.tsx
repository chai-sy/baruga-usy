import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  BookOpen,
  CalendarDays,
  FileText,
  Hash,
  LayoutGrid,
  Search,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  formatStudyProgramLabel,
  isDevAccount,
  isPostExpired,
  isUserOnline,
  timelineIdentity,
} from '../lib/constants';
import {
  CampusPage,
  ClosedGroupInfo,
  PostItem,
  SharedCourseSchedule,
  UserPresence,
  UserProfile,
} from '../types';
import { PageAvatar } from './PageAvatar';
import { UserAvatar } from './UserAvatar';

type SearchScope = 'semua' | 'kiriman' | 'orang' | 'laman' | 'mk' | 'tagar';

interface UniversalSearchModalProps {
  open: boolean;
  query: string;
  onQueryChange: (q: string) => void;
  onClose: () => void;
  posts: PostItem[];
  users: UserProfile[];
  pages: CampusPage[];
  courses: SharedCourseSchedule[];
  presenceMap: Record<string, UserPresence>;
  accessibleMkGroups: ClosedGroupInfo[];
  onOpenPost: (post: PostItem) => void;
  onFilterTimeline: (q: string) => void;
  onOpenProfile: (uid: string, fallbackName?: string) => void;
  onOpenPage: (pageId: string) => void;
  onOpenHashtag: (tag: string) => void;
  onOpenCourseGroup: (group: ClosedGroupInfo) => void;
  onOpenAcademic: () => void;
}

export function UniversalSearchModal({
  open,
  query,
  onQueryChange,
  onClose,
  posts,
  users,
  pages,
  courses,
  presenceMap,
  accessibleMkGroups,
  onOpenPost,
  onFilterTimeline,
  onOpenProfile,
  onOpenPage,
  onOpenHashtag,
  onOpenCourseGroup,
  onOpenAcademic,
}: UniversalSearchModalProps) {
  const [scope, setScope] = useState<SearchScope>('semua');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setScope('semua');
    const t = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const trimmed = query.trim();
  const qLower = trimmed.toLowerCase();
  const qTag = qLower.replace(/^#/, '');

  const results = useMemo(() => {
    const activePosts = posts.filter((p) => !isPostExpired(p));
    const verifiedUsers = users.filter((u) => u.verificationStatus === 'verified');
    const approvedPages = pages.filter((p) => p.status === 'approved');

    // Extract hashtags once from loaded posts (zero Firestore reads)
    const tagCounts = new Map<string, number>();
    for (const p of activePosts) {
      const matches = p.content.match(/#[a-zA-Z0-9_]{2,32}/g);
      if (!matches) continue;
      const seenInPost = new Set<string>();
      for (const raw of matches) {
        const clean = raw.slice(1).toLowerCase();
        if (seenInPost.has(clean)) continue;
        seenInPost.add(clean);
        tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
      }
    }

    const sortedTags = Array.from(tagCounts.entries())
      .filter(([tag]) => (!qTag ? true : tag.includes(qTag)))
      .sort((a, b) => b[1] - a[1])
      .slice(0, scope === 'tagar' ? 20 : 8);

    if (!qLower) {
      return {
        posts: [] as PostItem[],
        people: [] as UserProfile[],
        pages: approvedPages.slice(0, 4),
        courses: accessibleMkGroups.slice(0, 4).map((g) => ({
          id: g.id,
          name: g.title,
          subtitle: g.subtitle,
          group: g,
        })),
        tags: sortedTags,
      };
    }

    const matchedPosts = activePosts
      .filter((p) => {
        const hay = `${p.content} ${p.authorName} ${p.postedAsLabel || ''} ${p.authorStudyProgram} ${p.pageName} ${p.category}`.toLowerCase();
        return hay.includes(qLower);
      })
      .slice(0, scope === 'kiriman' ? 20 : 5);

    const matchedPeople = verifiedUsers
      .filter((u) => {
        if (isDevAccount(u)) return u.displayName.toLowerCase().includes(qLower);
        const hay = `${u.displayName} ${u.role} ${u.studyProgram} ${u.faculty} ${u.staffUnit || ''} ${u.batchYear} ${u.classGroup || ''}`.toLowerCase();
        return hay.includes(qLower);
      })
      .slice(0, scope === 'orang' ? 20 : 5);

    const matchedPages = approvedPages
      .filter((pg) => {
        const hay = `${pg.name} ${pg.handle} ${pg.category} ${pg.description}`.toLowerCase();
        return hay.includes(qLower);
      })
      .slice(0, scope === 'laman' ? 20 : 4);

    // Search ONLY MK groups the user is authorized to see (respects closed group privacy!)
    const matchedMkGroups = accessibleMkGroups
      .filter((g) => {
        const hay = `${g.title} ${g.subtitle} ${g.lecturerName || ''} ${g.room || ''} ${g.day || ''}`.toLowerCase();
        return hay.includes(qLower);
      })
      .slice(0, scope === 'mk' ? 20 : 4)
      .map((g) => ({
        id: g.id,
        name: g.title,
        subtitle: `${g.day || ''} ${g.startTime || ''}${g.room ? ` · ${g.room}` : ''} · ${g.lecturerName || ''}`.trim(),
        group: g,
      }));

    // Also include non-closed course lookup note only for courses already in accessibleMkGroups
    void courses;

    return {
      posts: matchedPosts,
      people: matchedPeople,
      pages: matchedPages,
      courses: matchedMkGroups,
      tags: sortedTags,
    };
  }, [posts, users, pages, courses, accessibleMkGroups, qLower, qTag, scope]);

  if (!open) return null;

  const totalMatches =
    results.posts.length +
    results.people.length +
    results.pages.length +
    results.courses.length +
    results.tags.length;

  const tabs: { id: SearchScope; label: string }[] = [
    { id: 'semua', label: 'Semua' },
    { id: 'kiriman', label: 'Kiriman' },
    { id: 'orang', label: 'Orang' },
    { id: 'laman', label: 'Laman' },
    { id: 'mk', label: 'MK' },
    { id: 'tagar', label: 'Tagar' },
  ];

  const showPosts = (scope === 'semua' || scope === 'kiriman') && results.posts.length > 0;
  const showPeople = (scope === 'semua' || scope === 'orang') && results.people.length > 0;
  const showPages = (scope === 'semua' || scope === 'laman') && results.pages.length > 0;
  const showCourses = (scope === 'semua' || scope === 'mk') && results.courses.length > 0;
  const showTags = (scope === 'semua' || scope === 'tagar') && results.tags.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-start justify-center p-3 sm:p-6 pt-6 sm:pt-14"
      onClick={onClose}
      data-no-pull="true"
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmed) {
              onFilterTimeline(trimmed);
              onClose();
            }
          }}
          className="flex items-center gap-2.5 px-4 py-3 border-b border-[#EFF1F6] dark:border-[#212638]"
        >
          <Search className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Cari kiriman, orang, laman, MK, atau #tagar..."
            className="flex-1 min-w-0 bg-transparent text-sm text-[#111322] dark:text-[#F1F3FA] placeholder:text-[#8F96B2] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="Hapus kata kunci"
              className="p-1 rounded-lg text-[#69708A] hover:text-[#111322] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg text-xs font-semibold text-[#585E75] dark:text-[#A4AAC2] bg-[#F3F4F9] dark:bg-[#1D2132] hover:bg-[#E7EAF3] dark:hover:bg-[#262B40] cursor-pointer"
          >
            Tutup
          </button>
        </form>

        {/* Scope Tabs */}
        <div className="flex items-center gap-1 px-3 py-2 border-b border-[#EFF1F6] dark:border-[#212638] overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setScope(t.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                scope === t.id
                  ? 'bg-pdti-gradient text-white'
                  : 'text-[#585E75] dark:text-[#A4AAC2] hover:bg-[#F3F4F9] dark:hover:bg-[#1D2132]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Results Body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {!trimmed && (
            <p className="px-1 text-[11px] text-[#69708A] dark:text-[#8F96B2]">
              Pencarian langsung dari data yang sudah dimuat (0 kuota read tambahan).
            </p>
          )}

          {totalMatches === 0 && (
            <div className="py-10 text-center space-y-2">
              <div className="text-sm font-bold text-[#111322] dark:text-[#F1F3FA]">
                Tidak ada hasil untuk “{trimmed}”
              </div>
              <p className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                Coba kata kunci lain atau tekan Enter untuk memfilter linimasa Beranda.
              </p>
            </div>
          )}

          {/* Orang */}
          {showPeople && (
            <section className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wide text-[#69708A] dark:text-[#8F96B2]">
                <UserIcon className="w-3.5 h-3.5" />
                Orang
              </div>
              <div className="space-y-1">
                {results.people.map((u) => {
                  const id = timelineIdentity({
                    displayName: u.displayName,
                    role: u.role,
                    studyProgram: formatStudyProgramLabel(u.studyProgram),
                    faculty: u.faculty,
                    staffUnit: u.staffUnit,
                  });
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => {
                        onOpenProfile(u.uid, u.displayName);
                        onClose();
                      }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-[#F3F4F9] dark:hover:bg-[#1C2030] text-left transition-colors cursor-pointer"
                    >
                      <UserAvatar
                        name={u.displayName}
                        role={u.role}
                        photoUrl={u.photoUrl}
                        isOnline={isUserOnline(presenceMap[u.uid])}
                        onlineDevice={presenceMap[u.uid]?.device}
                        className="w-8 h-8"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold truncate text-[#111322] dark:text-[#F1F3FA]">
                          {u.displayName}
                        </div>
                        <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                          {id.secondary ? `${id.primary} · ${id.secondary}` : id.primary}
                          {u.role === 'mahasiswa' && u.batchYear ? ` · ${u.batchYear}` : ''}
                          {u.role === 'mahasiswa' && u.classGroup ? ` ${u.classGroup}` : ''}
                          {u.claimStatus === 'unclaimed' ? ' · Belum diklaim' : ''}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Laman */}
          {showPages && (
            <section className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wide text-[#69708A] dark:text-[#8F96B2]">
                <LayoutGrid className="w-3.5 h-3.5" />
                Laman
              </div>
              <div className="space-y-1">
                {results.pages.map((pg) => (
                  <button
                    key={pg.id}
                    type="button"
                    onClick={() => {
                      onOpenPage(pg.id);
                      onClose();
                    }}
                    className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-[#F3F4F9] dark:hover:bg-[#1C2030] text-left transition-colors cursor-pointer"
                  >
                    <PageAvatar
                      name={pg.name}
                      accent={pg.accent}
                      photoUrl={pg.photoUrl}
                      roundedClassName="rounded-lg"
                      className="w-8 h-8"
                      textClassName="text-[11px]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-bold truncate text-[#111322] dark:text-[#F1F3FA]">
                          {pg.name}
                        </span>
                        {pg.isOfficial && (
                          <BadgeCheck className="w-3.5 h-3.5 text-[#3E4095] dark:text-[#9EA3F5] shrink-0" />
                        )}
                      </div>
                      <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                        {pg.category} · {pg.followerCount} pengikut
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* MK / Jadwal */}
          {showCourses && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#69708A] dark:text-[#8F96B2]">
                  <BookOpen className="w-3.5 h-3.5" />
                  Mata Kuliah Anda
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onOpenAcademic();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3E4095] dark:text-[#A8ADF7] hover:opacity-80 cursor-pointer"
                >
                  <CalendarDays className="w-3 h-3" />
                  Akademik
                </button>
              </div>
              <div className="space-y-1">
                {results.courses.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onOpenCourseGroup(item.group);
                      onClose();
                    }}
                    className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-[#F3F4F9] dark:hover:bg-[#1C2030] text-left transition-colors cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#3E4095]/12 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#CFA6F7] flex items-center justify-center shrink-0">
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold truncate text-[#111322] dark:text-[#F1F3FA]">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                        {item.subtitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Kiriman */}
          {showPosts && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#69708A] dark:text-[#8F96B2]">
                  <FileText className="w-3.5 h-3.5" />
                  Kiriman
                </span>
                {trimmed && (
                  <button
                    type="button"
                    onClick={() => {
                      onFilterTimeline(trimmed);
                      onClose();
                    }}
                    className="text-[11px] font-semibold text-[#3E4095] dark:text-[#A8ADF7] hover:opacity-80 cursor-pointer"
                  >
                    Filter di Beranda
                  </button>
                )}
              </div>
              <div className="space-y-1">
                {results.posts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onOpenPost(p);
                      onClose();
                    }}
                    className="w-full px-2.5 py-2 rounded-xl hover:bg-[#F3F4F9] dark:hover:bg-[#1C2030] text-left transition-colors space-y-0.5 cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                      <span className="font-bold text-[#3E4095] dark:text-[#A8ADF7] truncate">
                        {p.postedAs === 'unit' && p.postedAsLabel ? p.postedAsLabel : p.authorName}
                      </span>
                      <span>&middot;</span>
                      <span>{p.category}</span>
                    </div>
                    <div className="text-xs text-[#1C2035] dark:text-[#E5E8F5] line-clamp-2">
                      {p.content}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Tagar */}
          {showTags && (
            <section className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wide text-[#69708A] dark:text-[#8F96B2]">
                <Hash className="w-3.5 h-3.5" />
                Tagar Populer
              </div>
              <div className="flex flex-wrap gap-1.5 px-1">
                {results.tags.map(([tag, count]) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      onOpenHashtag(tag);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#F3F4F9] dark:bg-[#1D2132] hover:bg-[#3E4095]/12 dark:hover:bg-[#673A94]/28 text-xs font-semibold text-[#3E4095] dark:text-[#CFA6F7] transition-colors cursor-pointer"
                  >
                    <span>#{tag}</span>
                    <span className="text-[10px] font-mono text-[#69708A] dark:text-[#8F96B2]">
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
