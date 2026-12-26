import React, { useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Bookmark,
  CornerDownRight,
  ExternalLink,
  Flag,
  Heart,
  MessageCircle,
  MoreVertical,
  Pin,
  Send,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatRelativeTime,
  hasAdminAccess,
  isUserOnline,
  LOGO_PDTI,
  makeSafeId,
  roleLabel,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { CommentItem, PostItem, UserPresence, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

interface PostCardProps {
  post: PostItem;
  currentUser: UserProfile | null;
  allUsers?: UserProfile[];
  presenceMap?: Record<string, UserPresence>;
  isLiked: boolean;
  isBookmarked: boolean;
  onToggleLike: (post: PostItem) => Promise<void>;
  onToggleBookmark: (post: PostItem) => Promise<void>;
  onDeleted: (postId: string) => void;
  onUpdated: (postId: string, patch: Partial<PostItem>) => void;
  onOpenPage?: (pageId: string) => void;
  onStartDm?: (uid: string, name: string) => void;
  onOpenProfile?: (uid: string, fallbackName?: string) => void;
  onRequireAuth?: (actionLabel: string) => void;
}

const READ_MORE_CHAR_LIMIT = 260;

export function PostCard({
  post,
  currentUser,
  allUsers,
  presenceMap,
  isLiked,
  isBookmarked,
  onToggleLike,
  onToggleBookmark,
  onDeleted,
  onUpdated,
  onOpenPage,
  onStartDm,
  onOpenProfile,
  onRequireAuth,
}: PostCardProps) {
  const isAdmin = hasAdminAccess(currentUser);
  const isOwner = Boolean(currentUser && currentUser.uid === post.authorId);
  const isUnitPost = Boolean(post.postedAs === 'unit' && post.postedAsLabel?.trim());
  const isPdtiUnit = Boolean(isUnitPost && post.postedAsLabel?.toLowerCase().includes('pdti'));
  const [expanded, setExpanded] = useState(false);

  const isLongContent =
    post.content.length > READ_MORE_CHAR_LIMIT || post.content.split('\n').length > 5;
  const displayedContent =
    isLongContent && !expanded
      ? `${post.content.slice(0, READ_MORE_CHAR_LIMIT).trimEnd()}…`
      : post.content;

  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentsLoaded, setCommentsLoaded] = useState(false);

  const [commentText, setCommentText] = useState('');
  const [replyTarget, setReplyTarget] = useState<{ parentId: string; replyToName: string } | null>(null);
  const [sendingComment, setSendingComment] = useState(false);
  const commentInputRef = useRef<HTMLInputElement | null>(null);

  const startReply = (parentId: string, replyToName: string) => {
    setReplyTarget({ parentId, replyToName });
    requestAnimationFrame(() => {
      commentInputRef.current?.focus();
    });
  };

  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportSent, setReportSent] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);

  const loadComments = async () => {
    setLoadingComments(true);
    try {
      const q = query(
        collection(db, 'posts', post.id, 'comments'),
        orderBy('createdAt', 'asc'),
        limit(80)
      );
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) }));
      setComments(list);
      setCommentsLoaded(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `posts/${post.id}/comments`);
    } finally {
      setLoadingComments(false);
    }
  };

  const handleToggleComments = async () => {
    if (!currentUser || onRequireAuth) {
      onRequireAuth?.('melihat dan menulis komentar');
      return;
    }
    const next = !showComments;
    setShowComments(next);
    if (next && !commentsLoaded) {
      await loadComments();
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth?.('mengirim komentar');
      return;
    }
    const clean = commentText.trim().slice(0, VALIDATION_LIMITS.commentMax);
    if (!clean) return;
    setSendingComment(true);
    try {
      const commentId = makeSafeId('c');
      const parentId = replyTarget?.parentId || '';
      const replyToName = replyTarget?.replyToName || '';
      const batch = writeBatch(db);
      batch.set(doc(db, 'posts', post.id, 'comments', commentId), {
        postId: post.id,
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        authorRole: currentUser.role,
        content: clean,
        parentId,
        replyToName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'posts', post.id), {
        commentCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      const optimistic: CommentItem = {
        id: commentId,
        postId: post.id,
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        authorRole: currentUser.role,
        content: clean,
        parentId,
        replyToName,
        createdAt: null,
        updatedAt: null,
      };
      setComments((prev) => [...prev, optimistic]);
      setCommentsLoaded(true);
      onUpdated(post.id, { commentCount: post.commentCount + 1 });
      setCommentText('');
      setReplyTarget(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `posts/${post.id}/comments`);
    } finally {
      setSendingComment(false);
    }
  };

  const handleDeleteComment = async (comment: CommentItem) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'posts', post.id, 'comments', comment.id));
      batch.update(doc(db, 'posts', post.id), {
        commentCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setComments((prev) => prev.filter((c) => c.id !== comment.id));
      onUpdated(post.id, { commentCount: Math.max(0, post.commentCount - 1) });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}/comments/${comment.id}`);
    }
  };

  const handleTogglePin = async () => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        isPinned: !post.isPinned,
        updatedAt: serverTimestamp(),
      });
      onUpdated(post.id, { isPinned: !post.isPinned });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const handleDeletePost = async () => {
    try {
      await deleteDoc(doc(db, 'posts', post.id));
      if (post.pageId) {
        updateDoc(doc(db, 'pages', post.pageId), {
          postCount: increment(-1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      onDeleted(post.id);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}`);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth?.('melaporkan kiriman');
      return;
    }
    const clean = reportReason.trim().slice(0, VALIDATION_LIMITS.reportReasonMax);
    if (clean.length < 5) return;
    try {
      const reportId = makeSafeId('rep');
      await setDoc(doc(db, 'reports', reportId), {
        reporterId: currentUser.uid,
        reporterName: currentUser.displayName,
        targetType: 'post',
        targetId: post.id,
        postId: post.id,
        targetPreview: post.content.slice(0, 180),
        reason: clean,
        status: 'open',
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportSent(true);
      setReportReason('');
      setTimeout(() => {
        setShowReport(false);
        setReportSent(false);
      }, 1500);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'reports');
    }
  };

  // Group comments into root + replies for crisp nested threading
  const rootComments = comments.filter((c) => !c.parentId);
  const repliesByParent = new Map<string, CommentItem[]>();
  for (const c of comments) {
    if (c.parentId) {
      const arr = repliesByParent.get(c.parentId) || [];
      arr.push(c);
      repliesByParent.set(c.parentId, arr);
    }
  }

  const authorProfile = allUsers?.find((u) => u.uid === post.authorId);
  const authorPhotoUrl = authorProfile?.photoUrl || '';
  const authorProgramLabel = post.authorStudyProgram || post.authorFaculty || '';
  const authorOnline = Boolean(
    !isUnitPost && presenceMap && isUserOnline(presenceMap[post.authorId])
  );

  return (
    <article className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-3.5 sm:p-5 space-y-3 transition-colors">
      {post.isPinned && (
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#673A94] dark:text-[#CFA6F7]">
          <Pin className="w-3.5 h-3.5" />
          Pengumuman disematkan
        </div>
      )}

      {/* Responsive 2-line author header: full width on mobile, compact menu frees ~70px */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 sm:gap-3 flex-1 min-w-0">
          {isPdtiUnit ? (
            <button
              type="button"
              onClick={() => {
                if (!currentUser || onRequireAuth) {
                  onRequireAuth?.('melihat profil civitas');
                  return;
                }
                if (onOpenProfile) {
                  onOpenProfile(post.authorId, post.authorName);
                } else if (onStartDm && post.authorId !== currentUser.uid) {
                  onStartDm(post.authorId, post.authorName);
                }
              }}
              title={`Lihat profil ${post.authorName}`}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full shrink-0 flex items-center justify-center bg-white dark:bg-[#1E2233] border border-[#E4E7F0] dark:border-[#2C3247] p-1.5 hover:border-[#673A94]/50 transition-colors cursor-pointer mt-0.5"
            >
              <img src={LOGO_PDTI} alt={post.postedAsLabel} className="w-full h-full object-contain" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (!currentUser || onRequireAuth) {
                  onRequireAuth?.('melihat profil civitas');
                  return;
                }
                if (onOpenProfile) {
                  onOpenProfile(post.authorId, post.authorName);
                } else if (onStartDm && post.authorId !== currentUser.uid) {
                  onStartDm(post.authorId, post.authorName);
                }
              }}
              className="rounded-full shrink-0 cursor-pointer hover:opacity-90 transition-opacity mt-0.5"
              title={`Lihat profil ${post.authorName}`}
            >
              <UserAvatar
                name={isUnitPost ? post.postedAsLabel || post.authorName : post.authorName}
                role={post.authorRole}
                photoUrl={isUnitPost ? '' : authorPhotoUrl}
                variant={isUnitPost ? 'pdti-gradient' : 'default'}
                isOnline={presenceMap && !isUnitPost ? authorOnline : undefined}
                className="w-9 h-9 sm:w-10 sm:h-10"
              />
            </button>
          )}

          <div className="flex-1 min-w-0 space-y-0.5">
            {/* Line 1: Author/Unit name + relative time */}
            <div className="flex items-baseline gap-x-1.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (!currentUser || onRequireAuth) {
                    onRequireAuth?.('melihat profil civitas');
                    return;
                  }
                  onOpenProfile?.(post.authorId, post.authorName);
                }}
                className="text-sm font-bold leading-snug text-[#111322] dark:text-[#F1F3FA] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] hover:underline truncate cursor-pointer text-left"
              >
                {isUnitPost ? post.postedAsLabel : post.authorName}
              </button>
              <span className="text-[11px] text-[#69708A] dark:text-[#8F96B2] tabular-nums shrink-0">
                &middot; {formatRelativeTime(post.createdAt)}
              </span>
            </div>

            {/* Line 2: Role + Prodi / "oleh <Nama>" + Category (wraps naturally, never clips "oleh ...") */}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-snug text-[#69708A] dark:text-[#8F96B2]">
              <span className="font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                {isUnitPost ? 'Unit Resmi' : roleLabel(post.authorRole)}
              </span>
              {isUnitPost ? (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span>
                    oleh{' '}
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentUser || onRequireAuth) {
                          onRequireAuth?.('melihat profil civitas');
                          return;
                        }
                        onOpenProfile?.(post.authorId, post.authorName);
                      }}
                      className="font-semibold text-[#4F556D] dark:text-[#C7CCE0] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] hover:underline cursor-pointer text-left"
                    >
                      {post.authorName}
                    </button>
                  </span>
                </>
              ) : (
                authorProgramLabel && (
                  <>
                    <span aria-hidden="true">&middot;</span>
                    <span>{authorProgramLabel}</span>
                  </>
                )
              )}
              <span aria-hidden="true">&middot;</span>
              <span>{post.category}</span>
            </div>
          </div>
        </div>

        {/* Desktop inline actions */}
        <div className="hidden sm:flex items-center gap-1 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={handleTogglePin}
              title={post.isPinned ? 'Lepas sematan' : 'Sematkan'}
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                post.isPinned
                  ? 'text-[#673A94] dark:text-[#CFA6F7] bg-[#673A94]/10'
                  : 'text-[#69708A] dark:text-[#8F96B2] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233]'
              }`}
            >
              <Pin className="w-4 h-4" />
            </button>
          )}
          {(isOwner || isAdmin) && !confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              title="Hapus kiriman"
              className="p-2 rounded-lg text-[#69708A] dark:text-[#8F96B2] hover:text-[#C62C90] hover:bg-[#C62C90]/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          {!isOwner && (
            <button
              type="button"
              onClick={() => {
                if (!currentUser || onRequireAuth) {
                  onRequireAuth?.('melaporkan kiriman');
                  return;
                }
                setShowReport((v) => !v);
              }}
              title="Laporkan kiriman"
              className="p-2 rounded-lg text-[#69708A] dark:text-[#8F96B2] hover:text-[#C62C90] hover:bg-[#C62C90]/10 transition-colors cursor-pointer"
            >
              <Flag className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Mobile compact overflow menu (frees horizontal width for author/prodi metadata) */}
        <div className="relative sm:hidden shrink-0 -mr-1">
          <button
            type="button"
            onClick={() => setShowMobileMenu((v) => !v)}
            aria-label="Opsi kiriman"
            className="p-1.5 rounded-lg text-[#69708A] dark:text-[#8F96B2] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {showMobileMenu && (
            <>
              <button
                type="button"
                aria-label="Tutup menu opsi"
                onClick={() => setShowMobileMenu(false)}
                className="fixed inset-0 z-20 cursor-default"
              />
              <div className="absolute right-0 top-8 z-30 min-w-[160px] rounded-xl border border-[#DCE0EC] dark:border-[#2E344A] bg-white dark:bg-[#171B29] p-1 shadow-lg shadow-[#111322]/12 dark:shadow-black/45">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenu(false);
                    handleTogglePin();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#3A4057] dark:text-[#C7CCE0] hover:bg-[#F2F3F9] dark:hover:bg-[#23283B] cursor-pointer"
                >
                  <Pin className="w-3.5 h-3.5 text-[#673A94] dark:text-[#CFA6F7]" />
                  {post.isPinned ? 'Lepas sematan' : 'Sematkan'}
                </button>
              )}
              {(isOwner || isAdmin) && !confirmDelete && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenu(false);
                    setConfirmDelete(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#A8207A] dark:text-[#F095CE] hover:bg-[#FDF0F8] dark:hover:bg-[#C62C90]/15 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus kiriman
                </button>
              )}
              {!isOwner && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenu(false);
                    if (!currentUser || onRequireAuth) {
                      onRequireAuth?.('melaporkan kiriman');
                      return;
                    }
                    setShowReport((v) => !v);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#3A4057] dark:text-[#C7CCE0] hover:bg-[#F2F3F9] dark:hover:bg-[#23283B] cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5 text-[#C62C90]" />
                  Laporkan
                </button>
              )}
              </div>
            </>
          )}
        </div>
      </div>

      {post.pageId && post.pageName && (
        <button
          type="button"
          onClick={() => {
            if (!currentUser || onRequireAuth) {
              onRequireAuth?.('membuka Laman kampus');
              return;
            }
            onOpenPage?.(post.pageId);
          }}
          className="text-xs font-semibold text-[#673A94] dark:text-[#CFA6F7] hover:underline cursor-pointer"
        >
          Di Laman: {post.pageName}
        </button>
      )}

      {confirmDelete && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#FDF0F8] dark:bg-[#C62C90]/15 border border-[#C62C90]/25 text-xs">
          <span className="font-medium text-[#8C1D64] dark:text-[#F4A6D6]">Hapus kiriman ini?</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-2.5 py-1 rounded-lg font-medium text-[#454B63] dark:text-[#C7CCE0] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleDeletePost}
              className="px-2.5 py-1 rounded-lg bg-[#C62C90] text-white font-semibold cursor-pointer"
            >
              Ya, Hapus
            </button>
          </div>
        </div>
      )}

      {/* Content with Read More ("Selengkapnya") toggle */}
      <div className="space-y-1.5">
        <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words text-[#1C2035] dark:text-[#E5E8F5]">
          {displayedContent}
        </p>
        {isLongContent && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-xs font-semibold text-[#3E4095] dark:text-[#A8ADF7] hover:text-[#C62C90] dark:hover:text-[#F095CE] transition-colors cursor-pointer"
          >
            {expanded ? 'Tampilkan lebih sedikit' : 'Selengkapnya'}
          </button>
        )}
      </div>

      {/* Optional external link (free, zero Storage cost) */}
      {post.linkUrl && (
        <a
          href={post.linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] hover:border-[#673A94]/40 transition-colors"
        >
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#3E4095] dark:text-[#A8ADF7] truncate">
              {post.linkTitle || 'Tautan Lampiran'}
            </div>
            <div className="text-xs text-[#69708A] dark:text-[#8F96B2] truncate">{post.linkUrl}</div>
          </div>
          <ExternalLink className="w-4 h-4 shrink-0 text-[#69708A] dark:text-[#8F96B2]" />
        </a>
      )}

      {/* Inline report form */}
      {showReport && (
        <form
          onSubmit={handleSubmitReport}
          className="p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2"
        >
          <div className="text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
            Laporkan ke Admin Pangkalan Data USY
          </div>
          {reportSent ? (
            <div className="text-xs font-medium text-[#1D7A58] dark:text-[#7CD7B3]">
              Laporan terkirim. Terima kasih telah menjaga Baruga USY.
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                type="text"
                required
                minLength={5}
                maxLength={VALIDATION_LIMITS.reportReasonMax}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Alasan pelaporan (spam, hoaks, tidak pantas)..."
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] focus:outline-none focus:ring-2 focus:ring-[#C62C90]/40"
              />
              <button
                type="submit"
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-[#C62C90] text-white shrink-0 cursor-pointer"
              >
                Kirim
              </button>
            </div>
          )}
        </form>
      )}

      {/* Actions */}
      <div className="flex items-center justify-between pt-2 border-t border-[#EFF1F6] dark:border-[#212638]">
        <div className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              if (!currentUser || onRequireAuth) {
                onRequireAuth?.('menyukai kiriman ini');
                return;
              }
              onToggleLike(post);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              isLiked
                ? 'text-[#C62C90] dark:text-[#F095CE] bg-[#C62C90]/10'
                : 'text-[#585E75] dark:text-[#A4AAC2] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233]'
            }`}
          >
            <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
            <span className="tabular-nums">{post.likeCount}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleComments}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              showComments
                ? 'text-[#3E4095] dark:text-[#A8ADF7] bg-[#3E4095]/10'
                : 'text-[#585E75] dark:text-[#A4AAC2] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233]'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span className="tabular-nums">{post.commentCount}</span>
            <span className="hidden sm:inline">Komentar</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!currentUser || onRequireAuth) {
              onRequireAuth?.('menyimpan kiriman ini');
              return;
            }
            onToggleBookmark(post);
          }}
          title={isBookmarked ? 'Hapus dari tersimpan' : 'Simpan kiriman'}
          className={`p-2 rounded-lg transition-colors cursor-pointer ${
            isBookmarked
              ? 'text-[#673A94] dark:text-[#CFA6F7] bg-[#673A94]/10'
              : 'text-[#585E75] dark:text-[#A4AAC2] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233]'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* Expandable Comments & Nested Replies */}
      {showComments && (
        <div className="pt-3 border-t border-[#EFF1F6] dark:border-[#212638] space-y-3">
          {loadingComments ? (
            <div className="text-xs text-[#69708A] dark:text-[#8F96B2] py-2">Memuat komentar...</div>
          ) : rootComments.length === 0 ? (
            <div className="text-xs text-[#69708A] dark:text-[#8F96B2] py-1">
              Belum ada komentar. Jadilah yang pertama menanggapi.
            </div>
          ) : (
            <div className="space-y-3">
              {rootComments.map((comment) => {
                const replies = repliesByParent.get(comment.id) || [];
                return (
                  <div key={comment.id} className="space-y-2">
                    <CommentRow
                      comment={comment}
                      canDelete={Boolean(currentUser && (isAdmin || comment.authorId === currentUser.uid))}
                      onReply={() => startReply(comment.id, comment.authorName)}
                      onDelete={() => handleDeleteComment(comment)}
                      onOpenProfile={onOpenProfile}
                    />
                    {replies.length > 0 && (
                      <div className="pl-7 space-y-2">
                        {replies.map((reply) => (
                          <CommentRow
                            key={reply.id}
                            comment={reply}
                            isReply
                            canDelete={Boolean(currentUser && (isAdmin || reply.authorId === currentUser.uid))}
                            onReply={() => startReply(comment.id, reply.authorName)}
                            onDelete={() => handleDeleteComment(reply)}
                            onOpenProfile={onOpenProfile}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleSendComment} className="space-y-1.5 pt-1">
            {replyTarget && (
              <div className="flex items-center justify-between text-xs text-[#673A94] dark:text-[#CFA6F7]">
                <span className="inline-flex items-center gap-1">
                  <CornerDownRight className="w-3.5 h-3.5" />
                  Membalas <strong>{replyTarget.replyToName}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  className="hover:underline cursor-pointer"
                >
                  Batal
                </button>
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                ref={commentInputRef}
                type="text"
                maxLength={VALIDATION_LIMITS.commentMax}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={
                  replyTarget ? `Balas ${replyTarget.replyToName}...` : 'Tulis komentar...'
                }
                className="flex-1 min-w-0 px-3.5 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40"
              />
              <button
                type="submit"
                disabled={sendingComment || !commentText.trim()}
                aria-label="Kirim komentar"
                className="p-2.5 rounded-xl bg-pdti-gradient text-white disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}
    </article>
  );
}

function CommentRow({
  comment,
  isReply,
  canDelete,
  onReply,
  onDelete,
  onOpenProfile,
}: {
  comment: CommentItem;
  isReply?: boolean;
  canDelete: boolean;
  onReply: () => void;
  onDelete: () => void;
  onOpenProfile?: (uid: string, fallbackName?: string) => void;
}) {
  return (
    <div className="rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] px-3 py-2.5 space-y-1">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs min-w-0">
          <button
            type="button"
            onClick={() => onOpenProfile?.(comment.authorId, comment.authorName)}
            className="font-bold text-[#111322] dark:text-[#F1F3FA] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] hover:underline cursor-pointer text-left"
          >
            {comment.authorName}
          </button>
          <span className="text-[#69708A] dark:text-[#8F96B2]">&middot;</span>
          <span className="text-[#3E4095] dark:text-[#A8ADF7]">{roleLabel(comment.authorRole)}</span>
          <span className="text-[#69708A] dark:text-[#8F96B2]">&middot;</span>
          <span className="text-[#69708A] dark:text-[#8F96B2] tabular-nums">
            {formatRelativeTime(comment.createdAt)}
          </span>
        </div>
        {canDelete && (
          <button
            type="button"
            onClick={onDelete}
            title="Hapus komentar"
            className="text-[#69708A] hover:text-[#C62C90] p-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <p className="text-sm text-[#1C2035] dark:text-[#E5E8F5] break-words">
        {isReply && comment.replyToName && (
          <span className="font-semibold text-[#673A94] dark:text-[#CFA6F7] mr-1.5">
            @{comment.replyToName}
          </span>
        )}
        {comment.content}
      </p>
      <button
        type="button"
        onClick={onReply}
        className="text-xs font-semibold text-[#585E75] dark:text-[#9AA1BA] hover:text-[#673A94] dark:hover:text-[#CFA6F7] cursor-pointer"
      >
        Balas
      </button>
    </div>
  );
}
