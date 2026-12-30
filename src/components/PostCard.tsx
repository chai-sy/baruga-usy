import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BadgeCheck,
  Bookmark,
  ChevronRight,
  CornerDownRight,
  ExternalLink,
  Flag,
  Heart,
  Maximize2,
  MessageCircle,
  MoreVertical,
  Pin,
  Send,
  SmilePlus,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatRelativeTime,
  formatStudyProgramLabel,
  getSafeHostname,
  hasAdminAccess,
  isDevAccount,
  isUserOnline,
  LOGO_PDTI,
  makeSafeId,
  REACTION_EMOJIS,
  sanitizeUrl,
  timelineIdentity,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { deleteCloudinaryAsset, isCloudinaryAssetUrl } from '../lib/cloudinary';
import { sanitizePostImageUrl } from '../lib/imageUtils';
import {
  deleteNotificationsForComment,
  dispatchNotifications,
  resolveAndSendMentionNotifications,
} from '../lib/notifications';
import { triggerCommentPush } from '../lib/pushNotifications';
import {
  CampusPage,
  CommentItem,
  PostItem,
  ReactionEmoji,
  UserPresence,
  UserProfile,
} from '../types';
import { MentionPopover, RichTextWithMentionsAndLinks } from './MentionTools';
import { PageAvatar } from './PageAvatar';
import { UserAvatar } from './UserAvatar';

interface PostCardProps {
  post: PostItem;
  currentUser: UserProfile | null;
  allUsers?: UserProfile[];
  pages?: CampusPage[];
  presenceMap?: Record<string, UserPresence>;
  isLiked: boolean;
  userReaction?: ReactionEmoji | null;
  isBookmarked: boolean;
  focused?: boolean;
  highlightedCommentId?: string;
  onOpenPost?: (post: PostItem) => void;
  onHashtagClick?: (tag: string) => void;
  onToggleLike: (post: PostItem) => Promise<void>;
  onReact?: (post: PostItem, emoji: ReactionEmoji) => Promise<void>;
  onToggleBookmark: (post: PostItem) => Promise<void>;
  onDeleted: (postId: string) => void;
  onUpdated: (postId: string, patch: Partial<PostItem>) => void;
  onOpenPage?: (pageId: string) => void;
  onStartDm?: (uid: string, name: string) => void;
  onOpenProfile?: (uid: string, fallbackName?: string) => void;
  onRequireAuth?: (actionLabel: string) => void;
}

function extractYouTubeId(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const shorts = u.pathname.match(/\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/);
      if (shorts) return shorts[1];
    }
  } catch {
    return null;
  }
  return null;
}

function extractFirstUrlFromText(text: string): string {
  const match = text.match(/https?:\/\/[^\s<>()]+/i);
  if (!match) return '';
  return sanitizeUrl(match[0]);
}

const READ_MORE_CHAR_LIMIT = 260;

export function PostCard({
  post,
  currentUser,
  allUsers,
  pages,
  presenceMap,
  isLiked,
  userReaction,
  isBookmarked,
  focused = false,
  highlightedCommentId = '',
  onOpenPost,
  onHashtagClick,
  onToggleLike,
  onReact,
  onToggleBookmark,
  onDeleted,
  onUpdated,
  onOpenPage,
  onStartDm,
  onOpenProfile,
  onRequireAuth,
}: PostCardProps) {
  const isAdmin = hasAdminAccess(currentUser);
  const [showReactionPicker, setShowReactionPicker] = useState(false);
  const isOwner = Boolean(currentUser && currentUser.uid === post.authorId);
  const isUnitPost = Boolean(post.postedAs === 'unit' && post.postedAsLabel?.trim());
  const isPdtiUnit = Boolean(isUnitPost && post.postedAsLabel?.toLowerCase().includes('pdti'));
  const [expanded, setExpanded] = useState(focused);
  const [activeHighlightId, setActiveHighlightId] = useState('');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const safePostImageUrl = post.imageUrl ? sanitizePostImageUrl(post.imageUrl) : '';

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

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
  const [likedCommentIds, setLikedCommentIds] = useState<Set<string>>(new Set());
  const [likingCommentId, setLikingCommentId] = useState<string | null>(null);
  const checkedCommentLikesRef = useRef<Set<string>>(new Set());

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
        limit(focused ? 200 : 80)
      );
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) }));
      setComments(list);
      setCommentsLoaded(true);
      if (currentUser) {
        const toCheck = list.filter(
          (c) => (c.likeCount || 0) > 0 && !checkedCommentLikesRef.current.has(c.id)
        );
        if (toCheck.length > 0) {
          toCheck.forEach((c) => checkedCommentLikesRef.current.add(c.id));
          Promise.all(
            toCheck.map(async (c) => {
              try {
                const likeSnap = await getDoc(
                  doc(db, 'posts', post.id, 'comments', c.id, 'likes', currentUser.uid)
                );
                return likeSnap.exists() ? c.id : null;
              } catch {
                return null;
              }
            })
          ).then((ids) => {
            setLikedCommentIds((prev) => {
              const next = new Set(prev);
              ids.forEach((id) => {
                if (id) next.add(id);
              });
              return next;
            });
          });
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `posts/${post.id}/comments`);
    } finally {
      setLoadingComments(false);
    }
  };

  const handleToggleCommentLike = async (comment: CommentItem) => {
    if (!currentUser || onRequireAuth) {
      onRequireAuth?.('menyukai komentar');
      return;
    }
    if (likingCommentId === comment.id) return;
    setLikingCommentId(comment.id);
    const alreadyLiked = likedCommentIds.has(comment.id);
    const nextCount = Math.max(0, (comment.likeCount || 0) + (alreadyLiked ? -1 : 1));
    setLikedCommentIds((prev) => {
      const next = new Set(prev);
      if (alreadyLiked) next.delete(comment.id);
      else next.add(comment.id);
      return next;
    });
    setComments((prev) =>
      prev.map((c) => (c.id === comment.id ? { ...c, likeCount: nextCount } : c))
    );
    try {
      const batch = writeBatch(db);
      const likeRef = doc(db, 'posts', post.id, 'comments', comment.id, 'likes', currentUser.uid);
      if (alreadyLiked) {
        batch.delete(likeRef);
        batch.update(doc(db, 'posts', post.id, 'comments', comment.id), {
          likeCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(likeRef, {
          uid: currentUser.uid,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'posts', post.id, 'comments', comment.id), {
          likeCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      setLikedCommentIds((prev) => {
        const next = new Set(prev);
        if (alreadyLiked) next.add(comment.id);
        else next.delete(comment.id);
        return next;
      });
      setComments((prev) =>
        prev.map((c) => (c.id === comment.id ? { ...c, likeCount: comment.likeCount || 0 } : c))
      );
      handleFirestoreError(error, OperationType.UPDATE, `posts/${post.id}/comments/${comment.id}`);
    } finally {
      setLikingCommentId(null);
    }
  };

  useEffect(() => {
    if (focused) {
      setExpanded(true);
      setShowComments(true);
      if (!commentsLoaded && currentUser) {
        loadComments();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, post.id, currentUser?.uid]);

  useEffect(() => {
    if (!highlightedCommentId || !commentsLoaded || comments.length === 0) return;
    setActiveHighlightId(highlightedCommentId);
    const timerScroll = setTimeout(() => {
      const el = document.getElementById(`comment-${highlightedCommentId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);
    const timerClear = setTimeout(() => {
      setActiveHighlightId('');
    }, 4500);
    return () => {
      clearTimeout(timerScroll);
      clearTimeout(timerClear);
    };
  }, [highlightedCommentId, commentsLoaded, comments.length]);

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

      // Dispatch comment notification to post author + any @mentions (with commentId for direct deep-link)
      const snippet = clean.slice(0, 180);
      if (post.authorId !== currentUser.uid) {
        dispatchNotifications({
          recipientIds: [post.authorId],
          sender: currentUser,
          type: 'comment',
          title: `${currentUser.displayName} mengomentari kiriman Anda`,
          body: snippet,
          targetType: 'post',
          targetId: post.id,
          commentId,
          deterministicPerRecipient: true,
        }).catch(() => {});
        triggerCommentPush({
          postId: post.id,
          commentId,
          recipientId: post.authorId,
          text: snippet,
          isReply: false,
        }).catch(() => {});
      }
      if (parentId) {
        const parentComment = comments.find((c) => c.id === parentId);
        if (
          parentComment &&
          parentComment.authorId !== currentUser.uid &&
          parentComment.authorId !== post.authorId
        ) {
          triggerCommentPush({
            postId: post.id,
            commentId,
            recipientId: parentComment.authorId,
            text: snippet,
            isReply: true,
          }).catch(() => {});
        }
      }
      if (allUsers && allUsers.length > 0) {
        resolveAndSendMentionNotifications({
          text: clean,
          sender: currentUser,
          allUsers,
          targetType: 'post',
          targetId: post.id,
          commentId,
          contextTitle: 'di komentar kiriman',
        }).catch(() => {});
      }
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
      // Also clean up any unread/sent notifications for this comment (non-blocking)
      deleteNotificationsForComment({
        commentId: comment.id,
        commentAuthorId: comment.authorId,
        postAuthorId: post.authorId,
        isAdmin,
      }).catch(() => {});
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
      if (currentUser) {
        try {
          const cleanupBatch = writeBatch(db);
          let cleanupCount = 0;
          const hasComments = (post.commentCount || 0) > 0;
          const hasReactions = Object.values(post.reactionCounts || {}).some((n) => (n || 0) > 0);
          const hasLikes = (post.likeCount || 0) > 0;

          if (isAdmin) {
            const [commentsSnap, reactionsSnap] = await Promise.all([
              hasComments
                ? getDocs(query(collection(db, 'posts', post.id, 'comments'), limit(100)))
                : Promise.resolve(null),
              hasReactions
                ? getDocs(query(collection(db, 'posts', post.id, 'reactions'), limit(100)))
                : Promise.resolve(null),
            ]);
            commentsSnap?.forEach((d) => {
              cleanupBatch.delete(d.ref);
              cleanupCount += 1;
            });
            reactionsSnap?.forEach((d) => {
              cleanupBatch.delete(d.ref);
              cleanupCount += 1;
            });
          } else {
            if (hasComments) {
              const ownCommentsSnap = await getDocs(
                query(
                  collection(db, 'posts', post.id, 'comments'),
                  where('authorId', '==', currentUser.uid),
                  limit(100)
                )
              );
              ownCommentsSnap.forEach((d) => {
                cleanupBatch.delete(d.ref);
                cleanupCount += 1;
              });
            }
            if (hasReactions) {
              await deleteDoc(doc(db, 'posts', post.id, 'reactions', currentUser.uid)).catch(() => {});
            }
          }

          if (cleanupCount > 0) {
            await cleanupBatch.commit();
          }
          if (hasLikes) {
            await deleteDoc(doc(db, 'posts', post.id, 'likes', currentUser.uid)).catch(() => {});
          }
        } catch {
          // Never block post deletion if subcollection cleanup is restricted or partially empty
        }
      }

      if (isCloudinaryAssetUrl(post.imageUrl)) {
        await deleteCloudinaryAsset({
          imageUrl: post.imageUrl,
          kind: 'post',
          targetId: post.id,
        });
      }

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
  const authorIdentity = timelineIdentity({
    displayName: authorProfile?.displayName || post.authorName,
    role: authorProfile?.role || post.authorRole,
    studyProgram: formatStudyProgramLabel(authorProfile?.studyProgram || post.authorStudyProgram),
    faculty: authorProfile?.faculty || post.authorFaculty,
    staffUnit: authorProfile?.staffUnit,
  });
  const previewUrl = useMemo(
    () => post.linkUrl || extractFirstUrlFromText(post.content),
    [post.linkUrl, post.content]
  );
  const previewHost = useMemo(() => getSafeHostname(previewUrl), [previewUrl]);
  const previewYouTubeId = useMemo(() => extractYouTubeId(previewUrl), [previewUrl]);
  const previewFavicon = previewHost
    ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(previewHost)}&sz=64`
    : '';
  const isAuthorDev = isDevAccount(authorProfile) || post.authorName === 'dev-01';
  const linkedPage =
    post.pageId && pages ? pages.find((p) => p.id === post.pageId) : undefined;
  const pageDisplayName = linkedPage?.name || post.pageName || '';
  const hasPageContext = Boolean(post.pageId && pageDisplayName);
  const isPostedAsPage = Boolean(
    hasPageContext && isUnitPost && post.postedAsLabel === pageDisplayName
  );
  const isMemberPostToPage = hasPageContext && !isPostedAsPage;
  const pageLogoUrl = linkedPage?.photoUrl || '';
  const authorOnline = Boolean(
    !isUnitPost && presenceMap && isUserOnline(presenceMap[post.authorId])
  );
  const handleOpenPageClick = () => {
    if (!post.pageId) return;
    if (!currentUser || onRequireAuth) {
      onRequireAuth?.('membuka Laman kampus');
      return;
    }
    onOpenPage?.(post.pageId);
  };
  const handleOpenAuthorProfileClick = () => {
    if (!currentUser || onRequireAuth) {
      onRequireAuth?.('melihat profil civitas');
      return;
    }
    if (onOpenProfile) {
      onOpenProfile(post.authorId, post.authorName);
    } else if (onStartDm && post.authorId !== currentUser.uid) {
      onStartDm(post.authorId, post.authorName);
    }
  };
  const handleAuthorClick = () => {
    if (isPostedAsPage) {
      handleOpenPageClick();
      return;
    }
    handleOpenAuthorProfileClick();
  };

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
          {isMemberPostToPage ? (
            <div className="relative shrink-0 mr-1 mb-0.5 mt-0.5">
              <button
                type="button"
                onClick={handleOpenPageClick}
                title={`Buka Laman ${pageDisplayName}`}
                className="block rounded-xl cursor-pointer hover:opacity-90 transition-opacity"
              >
                <PageAvatar
                  name={pageDisplayName}
                  accent={linkedPage?.accent || 'indigo'}
                  photoUrl={pageLogoUrl}
                  roundedClassName="rounded-xl"
                  className="w-9 h-9 sm:w-10 sm:h-10"
                  textClassName="text-xs"
                />
              </button>
              <button
                type="button"
                onClick={handleOpenAuthorProfileClick}
                title={`Lihat profil ${post.authorName}`}
                className="absolute -bottom-1 -right-1.5 rounded-full ring-2 ring-white dark:ring-[#151824] bg-white dark:bg-[#151824] cursor-pointer hover:scale-105 transition-transform"
              >
                <UserAvatar
                  name={isUnitPost ? post.postedAsLabel || post.authorName : post.authorName}
                  role={post.authorRole}
                  photoUrl={isUnitPost ? '' : authorPhotoUrl}
                  variant={isUnitPost ? 'pdti-gradient' : 'default'}
                  className="w-5 h-5 sm:w-6 sm:h-6"
                  textClassName="text-[9px]"
                />
              </button>
            </div>
          ) : isPostedAsPage ? (
            isPdtiUnit && !pageLogoUrl ? (
              <button
                type="button"
                onClick={handleOpenPageClick}
                title={`Buka Laman ${pageDisplayName}`}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl shrink-0 flex items-center justify-center bg-white dark:bg-[#1E2233] border border-[#E4E7F0] dark:border-[#2C3247] p-1.5 hover:border-[#673A94]/50 transition-colors cursor-pointer mt-0.5"
              >
                <img src={LOGO_PDTI} alt={pageDisplayName} className="w-full h-full object-contain" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenPageClick}
                title={`Buka Laman ${pageDisplayName}`}
                className="rounded-xl shrink-0 cursor-pointer hover:opacity-90 transition-opacity mt-0.5"
              >
                <PageAvatar
                  name={pageDisplayName}
                  accent={linkedPage?.accent || 'indigo'}
                  photoUrl={pageLogoUrl}
                  roundedClassName="rounded-xl"
                  className="w-9 h-9 sm:w-10 sm:h-10"
                  textClassName="text-xs"
                />
              </button>
            )
          ) : isPdtiUnit ? (
            <button
              type="button"
              onClick={handleAuthorClick}
              title={`Lihat profil ${post.authorName}`}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl shrink-0 flex items-center justify-center bg-white dark:bg-[#1E2233] border border-[#E4E7F0] dark:border-[#2C3247] p-1.5 hover:border-[#673A94]/50 transition-colors cursor-pointer mt-0.5"
            >
              <img src={LOGO_PDTI} alt={post.postedAsLabel} className="w-full h-full object-contain" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleAuthorClick}
              className="rounded-full shrink-0 cursor-pointer hover:opacity-90 transition-opacity mt-0.5"
              title={`Lihat profil ${post.authorName}`}
            >
              <UserAvatar
                name={isUnitPost ? post.postedAsLabel || post.authorName : post.authorName}
                role={post.authorRole}
                photoUrl={isUnitPost ? '' : authorPhotoUrl}
                variant={isUnitPost ? 'pdti-gradient' : 'default'}
                isOnline={presenceMap && !isUnitPost ? authorOnline : undefined}
                onlineDevice={presenceMap && !isUnitPost ? presenceMap[post.authorId]?.device : undefined}
                className="w-9 h-9 sm:w-10 sm:h-10"
              />
            </button>
          )}

          <div className="flex-1 min-w-0 space-y-0.5">
            {/* Line 1: Official Laman OR Author > Laman OR regular Author + relative time */}
            {isMemberPostToPage ? (
              <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 min-w-0">
                <button
                  type="button"
                  onClick={handleOpenAuthorProfileClick}
                  className="text-sm font-bold leading-snug text-[#111322] dark:text-[#F1F3FA] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] transition-colors cursor-pointer text-left"
                >
                  {isUnitPost ? post.postedAsLabel : post.authorName}
                </button>
                <ChevronRight
                  className="w-3.5 h-3.5 text-[#8F96B2] dark:text-[#6E758F] shrink-0"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  onClick={handleOpenPageClick}
                  className="inline-flex items-center gap-1 text-sm font-bold leading-snug text-[#3E4095] dark:text-[#C7CCFF] hover:text-[#673A94] dark:hover:text-[#E5C9FF] transition-colors cursor-pointer text-left min-w-0"
                >
                  <span className="truncate max-w-[200px] sm:max-w-none">{pageDisplayName}</span>
                  {linkedPage?.isOfficial && (
                    <BadgeCheck className="w-3.5 h-3.5 text-[#3E4095] dark:text-[#9EA3F5] shrink-0" />
                  )}
                </button>
                <span className="text-[11px] text-[#69708A] dark:text-[#8F96B2] tabular-nums shrink-0">
                  &middot; {formatRelativeTime(post.createdAt)}
                </span>
              </div>
            ) : isPostedAsPage ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={handleOpenPageClick}
                  className="inline-flex items-center gap-1 text-sm font-bold leading-snug text-[#111322] dark:text-[#F1F3FA] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] transition-colors min-w-0 cursor-pointer text-left"
                >
                  <span className="truncate">{pageDisplayName}</span>
                  {linkedPage?.isOfficial && (
                    <BadgeCheck className="w-4 h-4 text-[#3E4095] dark:text-[#9EA3F5] shrink-0" />
                  )}
                </button>
                <span className="text-[11px] text-[#69708A] dark:text-[#8F96B2] tabular-nums shrink-0">
                  &middot; {formatRelativeTime(post.createdAt)}
                </span>
              </div>
            ) : (
              <div className="flex items-baseline gap-x-1.5 min-w-0">
                <button
                  type="button"
                  onClick={handleAuthorClick}
                  className="text-sm font-bold leading-snug text-[#111322] dark:text-[#F1F3FA] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] transition-colors truncate cursor-pointer text-left"
                >
                  {isUnitPost ? post.postedAsLabel : post.authorName}
                </button>
                <span className="text-[11px] text-[#69708A] dark:text-[#8F96B2] tabular-nums shrink-0">
                  &middot; {formatRelativeTime(post.createdAt)}
                </span>
              </div>
            )}

            {/* Line 2: Role + Prodi / "oleh <Nama>" + Category (wraps naturally, never clips "oleh ...") */}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-snug text-[#69708A] dark:text-[#8F96B2]">
              <span className="font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                {isPostedAsPage
                  ? linkedPage?.isOfficial
                    ? 'Laman Resmi'
                    : linkedPage?.category || 'Laman'
                  : isUnitPost
                  ? 'Unit Resmi'
                  : authorIdentity.primary}
              </span>
              {isUnitPost ? (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span>
                    oleh{' '}
                    <button
                      type="button"
                      onClick={handleOpenAuthorProfileClick}
                      className="font-semibold text-[#4F556D] dark:text-[#C7CCE0] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] transition-colors cursor-pointer text-left"
                    >
                      {post.authorName}
                    </button>
                  </span>
                </>
              ) : (
                authorIdentity.secondary && (
                  <>
                    <span aria-hidden="true">&middot;</span>
                    <span>{authorIdentity.secondary}</span>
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

      {/* Content with Read More ("Selengkapnya"), safe links, clickable #hashtags & @mentions */}
      <div className="space-y-1.5">
        <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words text-[#1C2035] dark:text-[#E5E8F5]">
          <RichTextWithMentionsAndLinks
            text={displayedContent}
            users={allUsers}
            onOpenProfile={currentUser ? onOpenProfile : undefined}
            onHashtagClick={onHashtagClick}
          />
        </p>
        {isLongContent && !focused && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-xs font-semibold text-[#3E4095] dark:text-[#A8ADF7] hover:text-[#C62C90] dark:hover:text-[#F095CE] transition-colors cursor-pointer"
          >
            {expanded ? 'Tampilkan lebih sedikit' : 'Selengkapnya'}
          </button>
        )}
      </div>

      {/* Attached Post Image (Cloudinary HTTPS URL only; lazy loaded to save bandwidth) */}
      {safePostImageUrl && (
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          aria-label="Perbesar gambar kiriman"
          className="block w-full rounded-xl overflow-hidden bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] hover:border-[#673A94]/45 transition-colors cursor-zoom-in"
        >
          <img
            src={safePostImageUrl}
            alt="Lampiran gambar kiriman"
            loading="lazy"
            className="w-full max-h-[460px] object-contain"
          />
        </button>
      )}

      {/* Rich Link Preview Card (automatic for attached linkUrl or first URL in text; zero Storage cost) */}
      {previewUrl && (
        <a
          href={previewUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block rounded-xl overflow-hidden bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] hover:border-[#673A94]/45 transition-colors group"
        >
          {previewYouTubeId && (
            <div className="relative aspect-video bg-black overflow-hidden">
              <img
                src={`https://img.youtube.com/vi/${previewYouTubeId}/hqdefault.jpg`}
                alt={post.linkTitle || 'Pratinjau video YouTube'}
                loading="lazy"
                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent flex items-center justify-center">
                <span className="w-12 h-8 rounded-lg bg-[#C62C90]/90 text-white flex items-center justify-center text-sm font-bold shadow-md">
                  ▶
                </span>
              </div>
            </div>
          )}
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              {previewFavicon && !previewYouTubeId && (
                <div className="w-9 h-9 rounded-lg bg-white dark:bg-[#1A1E2E] border border-[#E4E7F0] dark:border-[#2C3247] flex items-center justify-center shrink-0 overflow-hidden">
                  <img
                    src={previewFavicon}
                    alt=""
                    loading="lazy"
                    className="w-5 h-5 object-contain"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                </div>
              )}
              <div className="min-w-0 space-y-0.5">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#69708A] dark:text-[#8F96B2] truncate">
                  {previewYouTubeId ? 'Video YouTube' : 'Tautan luar'} &middot;{' '}
                  {previewHost || 'situs eksternal'}
                </div>
                <div className="text-sm font-semibold text-[#3E4095] dark:text-[#A8ADF7] group-hover:text-[#673A94] dark:group-hover:text-[#CFA6F7] transition-colors truncate">
                  {post.linkTitle || previewHost || 'Buka Tautan Lampiran'}
                </div>
                {!post.linkTitle && (
                  <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                    {previewUrl}
                  </div>
                )}
              </div>
            </div>
            <ExternalLink className="w-4 h-4 shrink-0 text-[#69708A] dark:text-[#8F96B2]" />
          </div>
        </a>
      )}
      {isAuthorDev && !isUnitPost && null}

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

      {/* Actions: Multi-emoji reactions + Comments + Bookmark */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EFF1F6] dark:border-[#212638]">
        <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
          {onReact ? (
            <div className="relative flex flex-wrap items-center gap-1">
              {REACTION_EMOJIS.filter(
                (emoji) => (post.reactionCounts?.[emoji] || 0) > 0 || userReaction === emoji
              ).map((emoji) => {
                const count = post.reactionCounts?.[emoji] || 0;
                const active = userReaction === emoji;
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      if (!currentUser || onRequireAuth) {
                        onRequireAuth?.('memberi reaksi pada kiriman ini');
                        return;
                      }
                      onReact(post, emoji);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#673A94]/14 dark:bg-[#673A94]/30 text-[#4B2770] dark:text-[#E8CFFF] ring-1 ring-[#673A94]/30'
                        : 'bg-[#F3F4F9] dark:bg-[#1D2132] text-[#454B63] dark:text-[#C7CCE0] hover:bg-[#E8EBF5] dark:hover:bg-[#262B40]'
                    }`}
                  >
                    <span className="text-sm leading-none">{emoji}</span>
                    {count > 0 && <span className="tabular-nums text-[11px]">{count}</span>}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  if (!currentUser || onRequireAuth) {
                    onRequireAuth?.('memberi reaksi pada kiriman ini');
                    return;
                  }
                  setShowReactionPicker((v) => !v);
                }}
                aria-label="Pilih reaksi emoji"
                title="Beri reaksi"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold text-[#585E75] dark:text-[#A4AAC2] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] transition-colors cursor-pointer"
              >
                <SmilePlus className="w-4 h-4" />
                {!userReaction && Object.values(post.reactionCounts || {}).every((n) => !n) && (
                  <span className="tabular-nums">{post.likeCount > 0 ? post.likeCount : 'Reaksi'}</span>
                )}
              </button>

              {showReactionPicker && (
                <>
                  <button
                    type="button"
                    aria-label="Tutup pilihan reaksi"
                    onClick={() => setShowReactionPicker(false)}
                    className="fixed inset-0 z-20 cursor-default"
                  />
                  <div className="absolute left-0 bottom-full mb-1.5 z-30 flex items-center gap-1 px-2 py-1.5 rounded-2xl border border-[#DCE0EC] dark:border-[#2E344A] bg-white dark:bg-[#171B29] shadow-lg shadow-[#111322]/15 dark:shadow-black/50">
                    {REACTION_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          setShowReactionPicker(false);
                          onReact(post, emoji);
                        }}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-lg transition-transform hover:scale-125 cursor-pointer ${
                          userReaction === emoji ? 'bg-[#673A94]/18' : 'hover:bg-[#F2F3F9] dark:hover:bg-[#23283B]'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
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
          )}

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

          {!focused && onOpenPost && (
            <button
              type="button"
              onClick={() => {
                if (!currentUser || onRequireAuth) {
                  onRequireAuth?.('membuka kiriman');
                  return;
                }
                onOpenPost(post);
              }}
              title="Buka kiriman penuh"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold text-[#585E75] dark:text-[#A4AAC2] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Buka</span>
            </button>
          )}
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
              {!focused && onOpenPost && comments.length >= 4 && (
                <button
                  type="button"
                  onClick={() => onOpenPost(post)}
                  className="w-full py-2 px-3 rounded-xl border border-dashed border-[#673A94]/35 text-xs font-semibold text-[#673A94] dark:text-[#CFA6F7] hover:bg-[#673A94]/8 transition-colors cursor-pointer"
                >
                  Buka kiriman penuh untuk membaca semua {post.commentCount} komentar
                </button>
              )}
              {(focused ? rootComments : rootComments.slice(-4)).map((comment) => {
                const replies = repliesByParent.get(comment.id) || [];
                const commentProfile = allUsers?.find((u) => u.uid === comment.authorId);
                const commentBadge = timelineIdentity({
                  displayName: commentProfile?.displayName || comment.authorName,
                  role: commentProfile?.role || comment.authorRole,
                  staffUnit: commentProfile?.staffUnit,
                }).primary;
                return (
                  <div key={comment.id} className="space-y-2">
                    <CommentRow
                      comment={comment}
                      authorBadge={commentBadge}
                      users={allUsers}
                      highlighted={activeHighlightId === comment.id}
                      isLiked={likedCommentIds.has(comment.id)}
                      onToggleLike={() => void handleToggleCommentLike(comment)}
                      canDelete={Boolean(currentUser && (isAdmin || comment.authorId === currentUser.uid))}
                      onReply={() => startReply(comment.id, comment.authorName)}
                      onDelete={() => handleDeleteComment(comment)}
                      onOpenProfile={onOpenProfile}
                      onHashtagClick={onHashtagClick}
                    />
                    {replies.length > 0 && (
                      <div className="pl-7 space-y-2">
                        {replies.map((reply) => {
                          const replyProfile = allUsers?.find((u) => u.uid === reply.authorId);
                          const replyBadge = timelineIdentity({
                            displayName: replyProfile?.displayName || reply.authorName,
                            role: replyProfile?.role || reply.authorRole,
                            staffUnit: replyProfile?.staffUnit,
                          }).primary;
                          return (
                            <CommentRow
                              key={reply.id}
                              comment={reply}
                              authorBadge={replyBadge}
                              users={allUsers}
                              isReply
                              highlighted={activeHighlightId === reply.id}
                              isLiked={likedCommentIds.has(reply.id)}
                              onToggleLike={() => void handleToggleCommentLike(reply)}
                              canDelete={Boolean(currentUser && (isAdmin || reply.authorId === currentUser.uid))}
                              onReply={() => startReply(comment.id, reply.authorName)}
                              onDelete={() => handleDeleteComment(reply)}
                              onOpenProfile={onOpenProfile}
                              onHashtagClick={onHashtagClick}
                            />
                          );
                        })}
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
                  className="hover:text-[#3E4095] dark:hover:text-[#A8ADF7] transition-colors cursor-pointer"
                >
                  Batal
                </button>
              </div>
            )}
            <div className="relative flex items-center gap-2">
              {currentUser && allUsers && allUsers.length > 0 && (
                <MentionPopover
                  text={commentText}
                  currentUser={currentUser}
                  users={allUsers}
                  position="above"
                  onSelect={setCommentText}
                />
              )}
              <input
                ref={commentInputRef}
                type="text"
                maxLength={VALIDATION_LIMITS.commentMax}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={
                  replyTarget ? `Balas ${replyTarget.replyToName}...` : 'Tulis komentar (ketik @ + 3 huruf)...'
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

      {lightboxOpen && safePostImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau gambar kiriman"
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label="Tutup gambar"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={safePostImageUrl}
            alt="Lampiran gambar kiriman"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[90vh] object-contain rounded-xl shadow-2xl"
          />
        </div>
      )}
    </article>
  );
}

function CommentRow({
  comment,
  authorBadge,
  users,
  isReply,
  highlighted,
  isLiked,
  onToggleLike,
  canDelete,
  onReply,
  onDelete,
  onOpenProfile,
  onHashtagClick,
}: {
  comment: CommentItem;
  authorBadge: string;
  users?: UserProfile[];
  isReply?: boolean;
  highlighted?: boolean;
  isLiked: boolean;
  onToggleLike: () => void;
  canDelete: boolean;
  onReply: () => void;
  onDelete: () => void;
  onOpenProfile?: (uid: string, fallbackName?: string) => void;
  onHashtagClick?: (tag: string) => void;
}) {
  const likeCount = comment.likeCount || 0;
  return (
    <div
      id={`comment-${comment.id}`}
      className={`rounded-xl px-3 py-2.5 space-y-1 transition-all duration-300 ${
        highlighted
          ? 'bg-[#673A94]/12 dark:bg-[#673A94]/25 ring-2 ring-[#C62C90]/70 shadow-sm'
          : 'bg-[#F6F7FA] dark:bg-[#0F121D]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs min-w-0">
          <button
            type="button"
            onClick={() => onOpenProfile?.(comment.authorId, comment.authorName)}
            className="font-bold text-[#111322] dark:text-[#F1F3FA] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] transition-colors cursor-pointer text-left"
          >
            {comment.authorName}
          </button>
          <span className="text-[#69708A] dark:text-[#8F96B2]">&middot;</span>
          <span className="text-[#3E4095] dark:text-[#A8ADF7]">{authorBadge}</span>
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
        <RichTextWithMentionsAndLinks
          text={comment.content}
          users={users}
          onOpenProfile={onOpenProfile}
          onHashtagClick={onHashtagClick}
        />
      </p>
      <div className="flex items-center gap-4 pt-0.5">
        <button
          type="button"
          onClick={onToggleLike}
          aria-label={isLiked ? 'Batalkan suka komentar' : 'Sukai komentar'}
          className={`inline-flex items-center gap-1 text-xs font-semibold transition-colors cursor-pointer ${
            isLiked
              ? 'text-[#C62C90] dark:text-[#F48FD0]'
              : 'text-[#585E75] dark:text-[#9AA1BA] hover:text-[#C62C90]'
          }`}
        >
          <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
          <span>{likeCount > 0 ? likeCount : 'Suka'}</span>
        </button>
        <button
          type="button"
          onClick={onReply}
          className="text-xs font-semibold text-[#585E75] dark:text-[#9AA1BA] hover:text-[#673A94] dark:hover:text-[#CFA6F7] cursor-pointer"
        >
          Balas
        </button>
      </div>
    </div>
  );
}
