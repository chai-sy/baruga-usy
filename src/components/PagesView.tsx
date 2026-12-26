import React, { useMemo, useState } from 'react';
import {
  doc,
  increment,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Clock3,
  Plus,
  Send,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ACCENT_SWATCHES,
  hasAdminAccess,
  makeSafeId,
  PAGE_CATEGORIES,
  POST_CATEGORIES,
  sanitizeUrl,
  slugifyHandle,
  VALIDATION_LIMITS,
} from '../lib/constants';
import {
  CampusPage,
  PageAccent,
  PageCategory,
  PostCategory,
  PostItem,
  UserProfile,
} from '../types';
import { PostCard } from './PostCard';

interface PagesViewProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  pages: CampusPage[];
  posts: PostItem[];
  followedPageIds: Set<string>;
  selectedPageId: string | null;
  onSelectPage: (pageId: string | null) => void;
  onToggleFollow: (page: CampusPage) => Promise<void>;
  onPageCreated: (page: CampusPage) => void;
  onPostCreated: (post: PostItem) => void;
  onPostDeleted: (postId: string) => void;
  onPostUpdated: (postId: string, patch: Partial<PostItem>) => void;
  likedPostIds: Set<string>;
  bookmarkedPostIds: Set<string>;
  onToggleLike: (post: PostItem) => Promise<void>;
  onToggleBookmark: (post: PostItem) => Promise<void>;
  onStartDm: (uid: string, name: string) => void;
  onOpenProfile: (uid: string, fallbackName?: string) => void;
}

const ACCENT_KEYS: PageAccent[] = ['indigo', 'violet', 'magenta', 'emerald', 'amber', 'sky'];

export function PagesView({
  currentUser,
  allUsers,
  pages,
  posts,
  followedPageIds,
  selectedPageId,
  onSelectPage,
  onToggleFollow,
  onPageCreated,
  onPostCreated,
  onPostDeleted,
  onPostUpdated,
  likedPostIds,
  bookmarkedPostIds,
  onToggleLike,
  onToggleBookmark,
  onStartDm,
  onOpenProfile,
}: PagesViewProps) {
  const isAdmin = hasAdminAccess(currentUser);
  const unitLabel = currentUser.staffUnit?.trim()
    ? currentUser.staffUnit.toLowerCase().includes('pdti')
      ? 'PDTI USY'
      : currentUser.staffUnit.trim()
    : isAdmin
    ? 'PDTI USY'
    : '';
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | PageCategory>('Semua');
  const [showProposeForm, setShowProposeForm] = useState(false);

  // Proposal form
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PageCategory>('UKM');
  const [description, setDescription] = useState('');
  const [accent, setAccent] = useState<PageAccent>('violet');
  const [isOfficial, setIsOfficial] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formMsg, setFormMsg] = useState('');

  // Inside Page detail composer
  const [postContent, setPostContent] = useState('');
  const [postCat, setPostCat] = useState<PostCategory>('Umum');
  const [postedAs, setPostedAs] = useState<'personal' | 'unit'>('personal');
  const [linkUrl, setLinkUrl] = useState('');
  const [posting, setPosting] = useState(false);

  const selectedPage = useMemo(
    () => pages.find((p) => p.id === selectedPageId) || null,
    [pages, selectedPageId]
  );

  const approvedPages = useMemo(
    () =>
      pages.filter(
        (p) => p.status === 'approved' && (categoryFilter === 'Semua' || p.category === categoryFilter)
      ),
    [pages, categoryFilter]
  );

  const myProposals = useMemo(
    () => pages.filter((p) => p.creatorId === currentUser.uid && p.status !== 'approved'),
    [pages, currentUser.uid]
  );

  const handleProposePage = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg('');
    const cleanName = name.trim().slice(0, VALIDATION_LIMITS.pageNameMax);
    const cleanDesc = description.trim().slice(0, VALIDATION_LIMITS.pageDescMax);
    const handle = slugifyHandle(cleanName) || `page_${Date.now()}`;
    if (cleanName.length < 2 || cleanDesc.length < 5) {
      setFormMsg('Mohon isi nama Laman dan deskripsi minimal 5 karakter.');
      return;
    }

    setCreating(true);
    try {
      const pageId = makeSafeId('pg');
      const status = isAdmin ? 'approved' : 'pending';
      const newPageData = {
        name: cleanName,
        handle,
        category,
        description: cleanDesc,
        creatorId: currentUser.uid,
        creatorName: currentUser.displayName,
        status: status as 'approved' | 'pending',
        isOfficial: isAdmin ? isOfficial : false,
        followerCount: 0,
        postCount: 0,
        accent,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'pages', pageId), newPageData);
      onPageCreated({
        id: pageId,
        ...newPageData,
        createdAt: null,
        updatedAt: null,
      });
      setName('');
      setDescription('');
      setIsOfficial(false);
      setShowProposeForm(false);
      setFormMsg(
        isAdmin
          ? 'Laman berhasil dibuat dan langsung aktif.'
          : 'Pengajuan Laman terkirim dan menunggu persetujuan Admin Pangkalan Data USY.'
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'pages');
    } finally {
      setCreating(false);
    }
  };

  const handlePostToPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPage || selectedPage.status !== 'approved') return;
    const cleanContent = postContent.trim().slice(0, VALIDATION_LIMITS.postContentMax);
    if (!cleanContent) return;
    const cleanLink = linkUrl.trim() ? sanitizeUrl(linkUrl) : '';

    setPosting(true);
    try {
      const postId = makeSafeId('p');
      const batch = writeBatch(db);
      const data = {
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        authorRole: currentUser.role,
        authorFaculty: currentUser.faculty || '',
        authorStudyProgram: currentUser.studyProgram,
        postedAs: unitLabel && postedAs === 'unit' ? ('unit' as const) : ('personal' as const),
        postedAsLabel: unitLabel && postedAs === 'unit' ? unitLabel : '',
        category: postCat,
        content: cleanContent,
        linkUrl: cleanLink,
        linkTitle: cleanLink ? 'Tautan Laman' : '',
        pageId: selectedPage.id,
        pageName: selectedPage.name,
        isPinned: false,
        likeCount: 0,
        commentCount: 0,
        status: 'active' as const,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'posts', postId), data);
      batch.update(doc(db, 'pages', selectedPage.id), {
        postCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      onPostCreated({ id: postId, ...data, createdAt: null, updatedAt: null });
      setPostContent('');
      setPostedAs('personal');
      setLinkUrl('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'posts');
    } finally {
      setPosting(false);
    }
  };

  // Page Detail View
  if (selectedPage) {
    const sw = ACCENT_SWATCHES[selectedPage.accent] || ACCENT_SWATCHES.indigo;
    const pagePosts = posts.filter((p) => p.pageId === selectedPage.id);
    const isFollowing = followedPageIds.has(selectedPage.id);

    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => onSelectPage(null)}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#585E75] dark:text-[#A4AAC2] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Semua Laman Kampus
        </button>

        <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl overflow-hidden">
          <div className={`h-20 ${sw.bg}`} />
          <div className="p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <h1 className="text-xl font-extrabold tracking-tight">{selectedPage.name}</h1>
                  {selectedPage.isOfficial && (
                    <BadgeCheck className="w-5 h-5 text-[#3E4095] dark:text-[#9EA3F5]" />
                  )}
                </div>
                <div className="text-xs text-[#69708A] dark:text-[#8F96B2] mt-0.5">
                  @{selectedPage.handle} &middot; {selectedPage.category} &middot;{' '}
                  <span className="tabular-nums">{selectedPage.followerCount} pengikut</span>
                </div>
              </div>
              {selectedPage.status === 'approved' && (
                <button
                  type="button"
                  onClick={() => onToggleFollow(selectedPage)}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                    isFollowing
                      ? 'border border-[#DCE0EC] dark:border-[#2C3247] text-[#454B63] dark:text-[#C7CCE0]'
                      : 'bg-pdti-gradient text-white'
                  }`}
                >
                  {isFollowing ? 'Mengikuti' : 'Ikuti Laman'}
                </button>
              )}
            </div>
            <p className="text-sm text-[#4F556D] dark:text-[#AEB4CC] leading-relaxed">
              {selectedPage.description}
            </p>
          </div>
        </div>

        {selectedPage.status === 'approved' && (
          <form
            onSubmit={handlePostToPage}
            className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 space-y-2.5"
          >
            <textarea
              rows={2}
              required
              maxLength={VALIDATION_LIMITS.postContentMax}
              value={postContent}
              onChange={(e) => setPostContent(e.target.value)}
              placeholder={`Tulis info atau diskusi di ${selectedPage.name}...`}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none resize-none"
            />
            {unitLabel && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                  Posting sebagai:
                </span>
                <div className="inline-flex p-0.5 rounded-lg bg-[#F0F2F7] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D]">
                  <button
                    type="button"
                    onClick={() => setPostedAs('personal')}
                    className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                      postedAs === 'personal'
                        ? 'bg-white dark:bg-[#1E2233] text-[#111322] dark:text-[#F1F3FA] shadow-xs'
                        : 'text-[#585E75] dark:text-[#9AA1BA]'
                    }`}
                  >
                    Pribadi
                  </button>
                  <button
                    type="button"
                    onClick={() => setPostedAs('unit')}
                    className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                      postedAs === 'unit'
                        ? 'bg-pdti-gradient text-white shadow-xs'
                        : 'text-[#585E75] dark:text-[#9AA1BA]'
                    }`}
                  >
                    Unit: {unitLabel}
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <select
                  value={postCat}
                  onChange={(e) => setPostCat(e.target.value as PostCategory)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                >
                  {POST_CATEGORIES.filter((c) => isAdmin || c !== 'Pengumuman').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="Tautan (opsional)"
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                />
              </div>
              <button
                type="submit"
                disabled={posting || !postContent.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Kirim
              </button>
            </div>
          </form>
        )}

        <div className="space-y-3">
          {pagePosts.length === 0 ? (
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-6 text-center text-sm text-[#585E75] dark:text-[#9AA1BA]">
              Belum ada kiriman di Laman ini.
            </div>
          ) : (
            pagePosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentUser={currentUser}
                allUsers={allUsers}
                isLiked={likedPostIds.has(post.id)}
                isBookmarked={bookmarkedPostIds.has(post.id)}
                onToggleLike={onToggleLike}
                onToggleBookmark={onToggleBookmark}
                onDeleted={onPostDeleted}
                onUpdated={onPostUpdated}
                onStartDm={onStartDm}
                onOpenProfile={onOpenProfile}
              />
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Laman &amp; Papan</h1>
          <p className="text-xs sm:text-sm text-[#585E75] dark:text-[#9AA1BA]">
            Kanal prodi, unit, UKM, dan komunitas kampus yang disetujui Pangkalan Data USY.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowProposeForm((v) => !v)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-pdti-gradient text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {isAdmin ? 'Buat Laman Baru' : 'Ajukan Laman'}
        </button>
      </div>

      {formMsg && (
        <div className="px-4 py-3 rounded-xl bg-[#3E4095]/10 dark:bg-[#3E4095]/25 text-xs font-semibold text-[#3E4095] dark:text-[#C7CCFF]">
          {formMsg}
        </div>
      )}

      {showProposeForm && (
        <form
          onSubmit={handleProposePage}
          className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold">
              {isAdmin ? 'Buat Laman Resmi / Komunitas' : 'Ajukan Laman Baru (Menunggu Persetujuan Admin)'}
            </span>
            <button type="button" onClick={() => setShowProposeForm(false)} className="p-1 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              maxLength={VALIDATION_LIMITS.pageNameMax}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nama Laman (mis. UKM Fotografi USY)"
              className="px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as PageCategory)}
              className="px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
            >
              {PAGE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={3}
            required
            maxLength={VALIDATION_LIMITS.pageDescMax}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Tujuan Laman, jadwal kegiatan, atau info yang dibagikan..."
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none resize-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {ACCENT_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAccent(key)}
                  className={`w-6 h-6 rounded-full ${ACCENT_SWATCHES[key].bg} cursor-pointer ${
                    accent === key ? 'ring-2 ring-offset-2 ring-[#673A94]' : 'opacity-70'
                  }`}
                />
              ))}
              {isAdmin && (
                <label className="ml-3 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isOfficial}
                    onChange={(e) => setIsOfficial(e.target.checked)}
                    className="accent-[#3E4095]"
                  />
                  Resmi USY
                </label>
              )}
            </div>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
            >
              {creating ? 'Mengirim...' : isAdmin ? 'Simpan Laman' : 'Kirim Pengajuan'}
            </button>
          </div>
        </form>
      )}

      {/* Category tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible pb-1">
        {(['Semua', ...PAGE_CATEGORIES] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
              categoryFilter === cat
                ? 'bg-[#3E4095] dark:bg-[#673A94] text-white'
                : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Pending proposals owned by current user */}
      {myProposals.length > 0 && (
        <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#673A94] dark:text-[#CFA6F7]">
            <Clock3 className="w-3.5 h-3.5" />
            Pengajuan Laman Anda
          </div>
          {myProposals.map((pg) => (
            <div key={pg.id} className="flex items-center justify-between gap-3 text-sm">
              <div className="min-w-0">
                <div className="font-semibold truncate">{pg.name}</div>
                <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                  {pg.category} &middot;{' '}
                  {pg.status === 'pending' ? 'Menunggu persetujuan Admin' : 'Ditolak'}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Approved Pages Grid */}
      {approvedPages.length === 0 ? (
        <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-8 text-center space-y-2">
          <Users className="w-7 h-7 mx-auto text-[#69708A]" />
          <div className="text-base font-bold">Belum ada Laman aktif</div>
          <p className="text-sm text-[#585E75] dark:text-[#9AA1BA]">
            {isAdmin
              ? 'Buat Laman resmi pertama (mis. BEM USY, PDTI, atau Pengumuman Akademik).'
              : 'Ajukan Laman untuk prodi, UKM, atau komunitas Anda.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {approvedPages.map((pg) => {
            const sw = ACCENT_SWATCHES[pg.accent] || ACCENT_SWATCHES.indigo;
            const isFollowing = followedPageIds.has(pg.id);
            return (
              <div
                key={pg.id}
                className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 flex flex-col justify-between gap-3 hover:border-[#673A94]/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onSelectPage(pg.id)}
                  className="text-left space-y-2 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center text-white font-bold text-sm ${sw.bg}`}>
                        {pg.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="font-bold text-sm truncate">{pg.name}</span>
                          {pg.isOfficial && (
                            <BadgeCheck className="w-4 h-4 shrink-0 text-[#3E4095] dark:text-[#9EA3F5]" />
                          )}
                        </div>
                        <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                          {pg.category} &middot; <span className="tabular-nums">{pg.followerCount} pengikut</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-[#4F556D] dark:text-[#AEB4CC] line-clamp-2 leading-relaxed">
                    {pg.description}
                  </p>
                </button>

                <div className="flex items-center justify-between pt-2 border-t border-[#EFF1F6] dark:border-[#212638]">
                  <span className="text-xs text-[#69708A] dark:text-[#8F96B2] tabular-nums">
                    {pg.postCount} kiriman
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleFollow(pg)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      isFollowing
                        ? 'bg-[#F0F2F7] dark:bg-[#1E2233] text-[#454B63] dark:text-[#C7CCE0]'
                        : 'bg-[#3E4095]/10 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#D5B8FF]'
                    }`}
                  >
                    {isFollowing ? 'Mengikuti' : 'Ikuti'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
