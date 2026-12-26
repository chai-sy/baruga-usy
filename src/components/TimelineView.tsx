import React, { useMemo, useState } from 'react';
import {
  doc,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { Link2, PenLine, Search, Send, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  hasAdminAccess,
  makeSafeId,
  POST_CATEGORIES,
  sanitizeUrl,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { CampusPage, PostCategory, PostItem, UserProfile } from '../types';
import { PostCard } from './PostCard';

interface TimelineViewProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  posts: PostItem[];
  loading: boolean;
  hasMore: boolean;
  onLoadMore: () => Promise<void>;
  onPostCreated: (post: PostItem) => void;
  onPostDeleted: (postId: string) => void;
  onPostUpdated: (postId: string, patch: Partial<PostItem>) => void;
  likedPostIds: Set<string>;
  bookmarkedPostIds: Set<string>;
  onToggleLike: (post: PostItem) => Promise<void>;
  onToggleBookmark: (post: PostItem) => Promise<void>;
  pages: CampusPage[];
  followedPageIds: Set<string>;
  onOpenPage: (pageId: string) => void;
  onStartDm: (uid: string, name: string) => void;
  onOpenProfile: (uid: string, fallbackName?: string) => void;
}

export function TimelineView({
  currentUser,
  allUsers,
  posts,
  loading,
  hasMore,
  onLoadMore,
  onPostCreated,
  onPostDeleted,
  onPostUpdated,
  likedPostIds,
  bookmarkedPostIds,
  onToggleLike,
  onToggleBookmark,
  pages,
  followedPageIds,
  onOpenPage,
  onStartDm,
  onOpenProfile,
}: TimelineViewProps) {
  const isAdmin = hasAdminAccess(currentUser);
  const unitLabel = currentUser.staffUnit?.trim()
    ? currentUser.staffUnit.toLowerCase().includes('pdti')
      ? 'PDTI USY'
      : currentUser.staffUnit.trim()
    : isAdmin
    ? 'PDTI USY'
    : '';
  const [filter, setFilter] = useState<'Semua' | 'Diikuti' | PostCategory>('Semua');
  const [searchTerm, setSearchTerm] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);

  const [content, setContent] = useState('');
  const [category, setCategory] = useState<PostCategory>('Umum');
  const [selectedPageId, setSelectedPageId] = useState('');
  const [postedAs, setPostedAs] = useState<'personal' | 'unit'>('personal');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [showLinkInputs, setShowLinkInputs] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [posting, setPosting] = useState(false);
  const [formError, setFormError] = useState('');

  const availableCategories = isAdmin
    ? POST_CATEGORIES
    : POST_CATEGORIES.filter((c) => c !== 'Pengumuman');

  const approvedPages = useMemo(() => pages.filter((p) => p.status === 'approved'), [pages]);

  const filteredPosts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return posts
      .filter((p) => {
        if (filter === 'Diikuti') {
          if (!p.pageId || !followedPageIds.has(p.pageId)) return false;
        } else if (filter !== 'Semua' && p.category !== filter) {
          return false;
        }
        if (q) {
          const hay = `${p.content} ${p.authorName} ${p.postedAsLabel || ''} ${p.authorStudyProgram} ${p.pageName} ${p.category}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
  }, [posts, filter, followedPageIds, searchTerm]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const cleanContent = content.trim().slice(0, VALIDATION_LIMITS.postContentMax);
    if (!cleanContent) {
      setFormError('Tuliskan isi kiriman terlebih dahulu.');
      return;
    }
    const cleanLink = linkUrl.trim() ? sanitizeUrl(linkUrl) : '';
    if (linkUrl.trim() && !cleanLink) {
      setFormError('Tautan harus diawali https:// atau http://');
      return;
    }
    const cleanLinkTitle = linkTitle.trim().slice(0, VALIDATION_LIMITS.linkTitleMax);
    const chosenPage = approvedPages.find((p) => p.id === selectedPageId);

    setPosting(true);
    try {
      const postId = makeSafeId('p');
      const batch = writeBatch(db);
      const newPostData = {
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        authorRole: currentUser.role,
        authorFaculty: currentUser.faculty || '',
        authorStudyProgram: currentUser.studyProgram,
        postedAs: unitLabel && postedAs === 'unit' ? ('unit' as const) : ('personal' as const),
        postedAsLabel: unitLabel && postedAs === 'unit' ? unitLabel : '',
        category,
        content: cleanContent,
        linkUrl: cleanLink,
        linkTitle: cleanLinkTitle,
        pageId: chosenPage?.id || '',
        pageName: chosenPage?.name || '',
        isPinned: isAdmin ? isPinned : false,
        likeCount: 0,
        commentCount: 0,
        status: 'active' as const,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'posts', postId), newPostData);
      if (chosenPage) {
        batch.update(doc(db, 'pages', chosenPage.id), {
          postCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

      onPostCreated({
        id: postId,
        ...newPostData,
        createdAt: null,
        updatedAt: null,
      });
      setContent('');
      setLinkUrl('');
      setLinkTitle('');
      setSelectedPageId('');
      setPostedAs('personal');
      setIsPinned(false);
      setShowLinkInputs(false);
      setComposerOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'posts');
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Beranda Kampus</h1>
          <p className="text-xs sm:text-sm text-[#585E75] dark:text-[#9AA1BA]">
            Kabar terbaru dari dosen, mahasiswa, staf, dan Laman resmi USY.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setComposerOpen((v) => !v)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-pdti-gradient text-white text-sm font-semibold hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
        >
          <PenLine className="w-4 h-4" />
          Buat Kiriman
        </button>
      </div>

      {/* Composer */}
      {composerOpen && (
        <form
          onSubmit={handlePublish}
          className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold">Bagikan ke Civitas USY</span>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="p-1 rounded-lg text-[#69708A] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {unitLabel && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                Posting sebagai:
              </span>
              <div className="inline-flex p-0.5 rounded-lg bg-[#F0F2F7] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D]">
                <button
                  type="button"
                  onClick={() => setPostedAs('personal')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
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
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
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

          <textarea
            rows={4}
            required
            maxLength={VALIDATION_LIMITS.postContentMax}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Bagikan info kuliah, pertanyaan tugas, kegiatan kampus, atau diskusi..."
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40 resize-none"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as PostCategory)}
              className="px-3 py-2 text-xs font-medium rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
            >
              {availableCategories.map((c) => (
                <option key={c} value={c}>
                  Kategori: {c}
                </option>
              ))}
            </select>

            <select
              value={selectedPageId}
              onChange={(e) => setSelectedPageId(e.target.value)}
              className="px-3 py-2 text-xs font-medium rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
            >
              <option value="">Posting di: Linimasa Umum</option>
              {approvedPages.map((pg) => (
                <option key={pg.id} value={pg.id}>
                  Laman: {pg.name}
                </option>
              ))}
            </select>
          </div>

          {showLinkInputs && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D]">
              <input
                type="url"
                maxLength={VALIDATION_LIMITS.linkUrlMax}
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] focus:outline-none"
              />
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.linkTitleMax}
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value)}
                placeholder="Judul tautan (mis. Materi Pertemuan 4)"
                className="px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] focus:outline-none"
              />
            </div>
          )}

          {formError && <p className="text-xs font-medium text-[#C62C90]">{formError}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowLinkInputs((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                Tautan
              </button>
              {isAdmin && (
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#673A94] dark:text-[#CFA6F7] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPinned}
                    onChange={(e) => setIsPinned(e.target.checked)}
                    className="accent-[#673A94]"
                  />
                  Sematkan
                </label>
              )}
            </div>
            <button
              type="submit"
              disabled={posting || !content.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {posting ? 'Mengirim...' : 'Terbitkan'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Tabs */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-[#69708A] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari kiriman, penulis, atau prodi..."
            className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-[#E4E7F0] dark:border-[#262B3D] bg-white dark:bg-[#151824] focus:outline-none focus:ring-2 focus:ring-[#673A94]/30"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible pb-1">
          {(['Semua', 'Diikuti', ...POST_CATEGORIES] as const).map((item) => (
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
      </div>

      {/* Feed */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-36 rounded-2xl bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] animate-pulse p-5"
            />
          ))}
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-8 text-center space-y-3">
          <div className="text-base font-bold">Belum ada kiriman di sini</div>
          <p className="text-sm text-[#585E75] dark:text-[#9AA1BA]">
            {filter === 'Diikuti'
              ? 'Ikuti beberapa Laman kampus dulu agar kirimannya muncul di sini.'
              : 'Mulai percakapan pertama untuk civitas akademika USY.'}
          </p>
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-sm font-semibold cursor-pointer"
          >
            <PenLine className="w-4 h-4" />
            Tulis Kiriman Pertama
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredPosts.map((post) => (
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
              onOpenPage={onOpenPage}
              onStartDm={onStartDm}
              onOpenProfile={onOpenProfile}
            />
          ))}

          {hasMore && (
            <button
              type="button"
              onClick={onLoadMore}
              className="w-full py-2.5 text-sm font-semibold rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] text-[#3E4095] dark:text-[#A8ADF7] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
            >
              Muat lebih banyak
            </button>
          )}
        </div>
      )}
    </div>
  );
}
