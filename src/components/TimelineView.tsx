import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  doc,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { ArrowLeft, ChevronDown, ChevronUp, Hash, Image as ImageIcon, Link2, PenLine, Search, Send, SlidersHorizontal, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  hasAdminAccess,
  isExecutiveLeader,
  isPostExpired,
  makeSafeId,
  POST_CATEGORIES,
  POST_LIFETIME_DAYS,
  POST_LIFETIME_MS,
  sanitizeUrl,
  VALIDATION_LIMITS,
} from '../lib/constants';
import {
  getRemainingPostImageUploads,
  MAX_DAILY_POST_IMAGE_UPLOADS,
  recordPostImageUpload,
  uploadPostImageFile,
  validatePostImageFile,
} from '../lib/imageUtils';
import { resolveAndSendMentionNotifications } from '../lib/notifications';
import {
  CampusPage,
  PostCategory,
  PostItem,
  ReactionEmoji,
  UserPresence,
  UserProfile,
} from '../types';
import { CharCountdown } from './CharCountdown';
import { MentionPopover } from './MentionTools';
import { PostCard } from './PostCard';
import { SelectDropdown } from './ui/SelectDropdown';

interface TimelineViewProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  presenceMap?: Record<string, UserPresence>;
  posts: PostItem[];
  loading: boolean;
  hasMore: boolean;
  searchTerm?: string;
  onSearchChange?: (q: string) => void;
  activeHashtag?: string;
  onHashtagChange?: (tag: string) => void;
  focusedPost?: PostItem | null;
  loadingFocusedPost?: boolean;
  highlightedCommentId?: string;
  onSelectPost?: (post: PostItem | null) => void;
  onLoadMore: () => Promise<void>;
  onPostCreated: (post: PostItem) => void;
  onPostDeleted: (postId: string) => void;
  onPostUpdated: (postId: string, patch: Partial<PostItem>) => void;
  likedPostIds: Set<string>;
  userReactions?: Record<string, ReactionEmoji>;
  bookmarkedPostIds: Set<string>;
  onToggleLike: (post: PostItem) => Promise<void>;
  onReact?: (post: PostItem, emoji: ReactionEmoji) => Promise<void>;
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
  presenceMap,
  posts,
  loading,
  hasMore,
  searchTerm = '',
  onSearchChange,
  activeHashtag = '',
  onHashtagChange,
  focusedPost = null,
  loadingFocusedPost = false,
  highlightedCommentId = '',
  onSelectPost,
  onLoadMore,
  onPostCreated,
  onPostDeleted,
  onPostUpdated,
  likedPostIds,
  userReactions,
  bookmarkedPostIds,
  onToggleLike,
  onReact,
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
  const [showFilters, setShowFilters] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);

  const [content, setContent] = useState('');
  const [category, setCategory] = useState<PostCategory>('Umum');
  const [postedAs, setPostedAs] = useState<'personal' | 'unit'>('personal');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [showLinkInputs, setShowLinkInputs] = useState(false);
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [selectedImagePreview, setSelectedImagePreview] = useState('');
  const [quotaRefreshTick, setQuotaRefreshTick] = useState(0);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [isPinned, setIsPinned] = useState(false);
  const [posting, setPosting] = useState(false);
  const [formError, setFormError] = useState('');

  const remainingImgQuota = useMemo(
    () => getRemainingPostImageUploads(currentUser.uid, isAdmin),
    [currentUser.uid, isAdmin, quotaRefreshTick]
  );

  useEffect(() => {
    return () => {
      if (selectedImagePreview) URL.revokeObjectURL(selectedImagePreview);
    };
  }, [selectedImagePreview]);

  const clearSelectedImage = () => {
    if (selectedImagePreview) URL.revokeObjectURL(selectedImagePreview);
    setSelectedImageFile(null);
    setSelectedImagePreview('');
    if (imageInputRef.current) imageInputRef.current.value = '';
  };

  const handlePickPostImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    if (!isAdmin && getRemainingPostImageUploads(currentUser.uid, false) <= 0) {
      setFormError(`Batas unggah foto kiriman hari ini (${MAX_DAILY_POST_IMAGE_UPLOADS}/hari) telah tercapai. Coba lagi besok.`);
      e.target.value = '';
      return;
    }
    const err = validatePostImageFile(file);
    if (err) {
      setFormError(err);
      e.target.value = '';
      return;
    }
    if (selectedImagePreview) URL.revokeObjectURL(selectedImagePreview);
    setSelectedImageFile(file);
    setSelectedImagePreview(URL.createObjectURL(file));
  };

  const availableCategories = isAdmin
    ? POST_CATEGORIES
    : POST_CATEGORIES.filter((c) => c !== 'Pengumuman');

  const filteredPosts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const tag = activeHashtag.trim().toLowerCase().replace(/^#/, '');
    return posts
      .filter((p) => !isPostExpired(p))
      .filter((p) => {
        if (filter === 'Diikuti') {
          if (!p.pageId || !followedPageIds.has(p.pageId)) return false;
        } else if (filter !== 'Semua' && p.category !== filter) {
          return false;
        }
        if (tag) {
          const tagRegex = new RegExp(`#${tag}(?![a-zA-Z0-9_])`, 'i');
          if (!tagRegex.test(p.content)) return false;
        }
        if (q) {
          const hay = `${p.content} ${p.authorName} ${p.postedAsLabel || ''} ${p.authorStudyProgram} ${p.pageName} ${p.category}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
  }, [posts, filter, followedPageIds, searchTerm, activeHashtag]);

  const handleHashtagClick = (tag: string) => {
    onSelectPost?.(null);
    onHashtagChange?.(tag);
  };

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

    setPosting(true);
    try {
      let uploadedImageUrl = '';
      if (selectedImageFile) {
        if (!isAdmin && getRemainingPostImageUploads(currentUser.uid, false) <= 0) {
          setFormError(`Batas unggah foto kiriman hari ini (${MAX_DAILY_POST_IMAGE_UPLOADS}/hari) telah tercapai.`);
          setPosting(false);
          return;
        }
        try {
          uploadedImageUrl = await uploadPostImageFile(selectedImageFile);
        } catch (uploadErr) {
          setFormError(
            uploadErr instanceof Error ? uploadErr.message : 'Gagal mengunggah gambar. Coba lagi.'
          );
          setPosting(false);
          return;
        }
      }

      const postId = makeSafeId('p');
      const expiresAt = Timestamp.fromMillis(Date.now() + POST_LIFETIME_MS);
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
        ...(uploadedImageUrl ? { imageUrl: uploadedImageUrl } : {}),
        pageId: '',
        pageName: '',
        isPinned: isAdmin ? isPinned : false,
        likeCount: 0,
        reactionCounts: {},
        commentCount: 0,
        status: 'active' as const,
        expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'posts', postId), newPostData);

      if (uploadedImageUrl && !isAdmin) {
        recordPostImageUpload(currentUser.uid);
        setQuotaRefreshTick((t) => t + 1);
      }

      onPostCreated({
        id: postId,
        ...newPostData,
        createdAt: null,
        updatedAt: null,
      });

      resolveAndSendMentionNotifications({
        text: cleanContent,
        sender: currentUser,
        allUsers,
        targetType: 'post',
        targetId: postId,
        contextTitle: 'di linimasa',
        page: null,
        canBroadcastPage: false,
      }).catch(() => {});
      setContent('');
      setLinkUrl('');
      setLinkTitle('');
      clearSelectedImage();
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

  // Focused single-post view (opened from notification deep-link or "Buka" button)
  if (focusedPost || loadingFocusedPost) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSelectPost?.(null)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-sm font-semibold text-[#111322] dark:text-[#F1F3FA] hover:border-[#673A94]/45 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke Linimasa
          </button>
        </div>

        {loadingFocusedPost && !focusedPost ? (
          <div className="h-44 rounded-2xl bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] animate-pulse p-5" />
        ) : focusedPost ? (
          <PostCard
            post={focusedPost}
            currentUser={currentUser}
            allUsers={allUsers}
            pages={pages}
            presenceMap={presenceMap}
            isLiked={likedPostIds.has(focusedPost.id)}
            userReaction={userReactions?.[focusedPost.id] || null}
            isBookmarked={bookmarkedPostIds.has(focusedPost.id)}
            focused
            highlightedCommentId={highlightedCommentId}
            onHashtagClick={handleHashtagClick}
            onToggleLike={onToggleLike}
            onReact={onReact}
            onToggleBookmark={onToggleBookmark}
            onDeleted={(postId) => {
              onPostDeleted(postId);
              onSelectPost?.(null);
            }}
            onUpdated={onPostUpdated}
            onOpenPage={onOpenPage}
            onStartDm={onStartDm}
            onOpenProfile={onOpenProfile}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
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

          <div className="relative">
            <textarea
              rows={4}
              required
              maxLength={VALIDATION_LIMITS.postContentMax}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                isExecutiveLeader(currentUser)
                  ? 'Info resmi (@usy, @sejawat, @s1manajemen, #tagar)...'
                  : currentUser.role === 'dosen' || currentUser.role === 'staf'
                  ? 'Bagikan info (@d3keperawatan2025, @mahasiswa, #tagar)...'
                  : 'Bagikan info kuliah, tugas, @nama, atau #tagar...'
              }
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40 resize-none"
            />
            <MentionPopover
              text={content}
              currentUser={currentUser}
              users={allUsers}
              onSelect={setContent}
            />
          </div>
          <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
            Kiriman tersimpan selama {POST_LIFETIME_DAYS} hari. Gunakan <strong>#tagar</strong> agar mudah dicari. Untuk memposting di Laman tertentu, silakan buka Laman tersebut.
          </p>

          <div className="max-w-xs">
            <SelectDropdown
              value={category}
              onChange={(v) => setCategory(v as PostCategory)}
              ariaLabel="Kategori kiriman"
              options={availableCategories.map((c) => ({ value: c, label: `Kategori: ${c}` }))}
            />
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

          {selectedImagePreview && (
            <div className="relative rounded-xl overflow-hidden border border-[#E4E7F0] dark:border-[#262B3D] bg-[#F6F7FA] dark:bg-[#0F121D]">
              <img
                src={selectedImagePreview}
                alt="Pratinjau gambar kiriman"
                className="w-full max-h-72 object-contain"
              />
              <button
                type="button"
                onClick={clearSelectedImage}
                aria-label="Hapus gambar terpilih"
                className="absolute top-2 right-2 p-1.5 rounded-full bg-black/65 text-white hover:bg-black/80 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="px-3 py-1.5 text-[11px] text-[#585E75] dark:text-[#9AA1BA] border-t border-[#E4E7F0] dark:border-[#262B3D]">
                Gambar akan diunggah saat Anda menekan Terbitkan (maks. 1080px).
              </div>
            </div>
          )}

          {formError && <p className="text-xs font-medium text-[#C62C90]">{formError}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePickPostImage}
                className="hidden"
              />
              <button
                type="button"
                disabled={posting || (!isAdmin && remainingImgQuota <= 0)}
                onClick={() => imageInputRef.current?.click()}
                title={
                  isAdmin
                    ? 'Lampirkan gambar (JPG/PNG/WebP, maks. 5 MB)'
                    : `Lampirkan gambar (sisa ${remainingImgQuota}/${MAX_DAILY_POST_IMAGE_UPLOADS} hari ini)`
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] disabled:opacity-50 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Gambar
                {!isAdmin && (
                  <span className="text-[10px] font-medium text-[#69708A] dark:text-[#8F96B2]">
                    {remainingImgQuota}/{MAX_DAILY_POST_IMAGE_UPLOADS}
                  </span>
                )}
              </button>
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
            <div className="flex items-center gap-2.5">
              <CharCountdown current={content.length} max={VALIDATION_LIMITS.postContentMax} />
              <button
                type="submit"
                disabled={posting || !content.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {posting ? (selectedImageFile ? 'Mengunggah...' : 'Mengirim...') : 'Terbitkan'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Active Search / Hashtag Filter Chips + Category Tabs */}
      <div className="space-y-2.5">
        {(searchTerm.trim() || activeHashtag.trim()) && (
          <div className="flex flex-wrap items-center gap-2">
            {activeHashtag.trim() && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#3E4095]/10 dark:bg-[#673A94]/25 border border-[#3E4095]/25 text-xs font-semibold text-[#3E4095] dark:text-[#CFA6F7]">
                <Hash className="w-3.5 h-3.5" />
                {activeHashtag.replace(/^#/, '')}
                <button
                  type="button"
                  onClick={() => onHashtagChange?.('')}
                  aria-label="Hapus filter tagar"
                  className="ml-0.5 hover:text-[#C62C90] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
            {searchTerm.trim() && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#151824] border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#111322] dark:text-[#F1F3FA]">
                <Search className="w-3.5 h-3.5 text-[#69708A]" />
                “{searchTerm.trim()}”
                <button
                  type="button"
                  onClick={() => onSearchChange?.('')}
                  aria-label="Hapus pencarian"
                  className="ml-0.5 text-[#69708A] hover:text-[#C62C90] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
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

        {showFilters && (
          <div className="flex flex-wrap items-center gap-1.5 pb-1">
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
        )}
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
              pages={pages}
              presenceMap={presenceMap}
              isLiked={likedPostIds.has(post.id)}
              userReaction={userReactions?.[post.id] || null}
              isBookmarked={bookmarkedPostIds.has(post.id)}
              onOpenPost={onSelectPost ? (p) => onSelectPost(p) : undefined}
              onHashtagClick={handleHashtagClick}
              onToggleLike={onToggleLike}
              onReact={onReact}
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
