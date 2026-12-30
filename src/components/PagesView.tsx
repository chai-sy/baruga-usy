import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Camera,
  Clock3,
  Edit3,
  Image as ImageIcon,
  Link2,
  Lock,
  PenLine,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ACCENT_SWATCHES,
  formatStudyProgramLabel,
  hasAdminAccess,
  hasPageManagers,
  isPageManager,
  isPostExpired,
  makeSafeId,
  PAGE_CATEGORIES,
  POST_CATEGORIES,
  POST_LIFETIME_DAYS,
  POST_LIFETIME_MS,
  roleLabel,
  sanitizeUrl,
  slugifyHandle,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { deleteCloudinaryAsset, isCloudinaryAssetUrl } from '../lib/cloudinary';
import { dispatchNotifications, resolveAndSendMentionNotifications } from '../lib/notifications';
import {
  CampusPage,
  PageAccent,
  PageCategory,
  PostCategory,
  PostItem,
  ReactionEmoji,
  UserPresence,
  UserProfile,
} from '../types';
import {
  getRemainingPostImageUploads,
  MAX_DAILY_POST_IMAGE_UPLOADS,
  readFileAsDataUrl,
  recordPostImageUpload,
  sanitizeAvatarUrl,
  sanitizeBannerUrl,
  uploadPostImageFile,
  validatePostImageFile,
} from '../lib/imageUtils';
import { CharCountdown } from './CharCountdown';
import { ImageCropModal } from './ImageCropModal';
import { MentionPopover } from './MentionTools';
import { PostCard } from './PostCard';
import { PageAvatar } from './PageAvatar';
import { UserAvatar } from './UserAvatar';
import { SelectDropdown } from './ui/SelectDropdown';

interface PagesViewProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  presenceMap?: Record<string, UserPresence>;
  pages: CampusPage[];
  posts: PostItem[];
  followedPageIds: Set<string>;
  selectedPageId: string | null;
  onSelectPage: (pageId: string | null) => void;
  onToggleFollow: (page: CampusPage) => Promise<void>;
  onPageCreated: (page: CampusPage) => void;
  onPageUpdated: (pageId: string, patch: Partial<CampusPage>) => void;
  onPageDeleted: (pageId: string) => void;
  onPostCreated: (post: PostItem) => void;
  onPostDeleted: (postId: string) => void;
  onPostUpdated: (postId: string, patch: Partial<PostItem>) => void;
  likedPostIds: Set<string>;
  userReactions?: Record<string, ReactionEmoji>;
  bookmarkedPostIds: Set<string>;
  onToggleLike: (post: PostItem) => Promise<void>;
  onReact?: (post: PostItem, emoji: ReactionEmoji) => Promise<void>;
  onToggleBookmark: (post: PostItem) => Promise<void>;
  onStartDm: (uid: string, name: string) => void;
  onOpenProfile: (uid: string, fallbackName?: string) => void;
}

const ACCENT_KEYS: PageAccent[] = ['indigo', 'violet', 'magenta', 'emerald', 'amber', 'sky'];

export function PagesView({
  currentUser,
  allUsers,
  presenceMap,
  pages,
  posts,
  followedPageIds,
  selectedPageId,
  onSelectPage,
  onToggleFollow,
  onPageCreated,
  onPageUpdated,
  onPageDeleted,
  onPostCreated,
  onPostDeleted,
  onPostUpdated,
  likedPostIds,
  userReactions,
  bookmarkedPostIds,
  onToggleLike,
  onReact,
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
  const [managersOnly, setManagersOnly] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formMsg, setFormMsg] = useState('');

  // Inside Page detail composer
  const [postContent, setPostContent] = useState('');
  const [postCat, setPostCat] = useState<PostCategory>('Umum');
  const [postedAs, setPostedAs] = useState<'personal' | 'unit' | 'page'>('personal');
  const [linkUrl, setLinkUrl] = useState('');
  const [postImageFile, setPostImageFile] = useState<File | null>(null);
  const [postImagePreview, setPostImagePreview] = useState('');
  const [postImageError, setPostImageError] = useState('');
  const [postQuotaTick, setPostQuotaTick] = useState(0);
  const pagePostImageInputRef = useRef<HTMLInputElement | null>(null);
  const [posting, setPosting] = useState(false);

  const remainingPageImgQuota = useMemo(
    () => getRemainingPostImageUploads(currentUser.uid, isAdmin),
    [currentUser.uid, isAdmin, postQuotaTick]
  );

  useEffect(() => {
    return () => {
      if (postImagePreview) URL.revokeObjectURL(postImagePreview);
    };
  }, [postImagePreview]);

  const clearPagePostImage = () => {
    if (postImagePreview) URL.revokeObjectURL(postImagePreview);
    setPostImageFile(null);
    setPostImagePreview('');
    setPostImageError('');
    if (pagePostImageInputRef.current) pagePostImageInputRef.current.value = '';
  };

  const handlePickPagePostImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPostImageError('');
    if (!isAdmin && getRemainingPostImageUploads(currentUser.uid, false) <= 0) {
      setPostImageError(`Batas unggah foto kiriman hari ini (${MAX_DAILY_POST_IMAGE_UPLOADS}/hari) telah tercapai.`);
      e.target.value = '';
      return;
    }
    const err = validatePostImageFile(file);
    if (err) {
      setPostImageError(err);
      e.target.value = '';
      return;
    }
    if (postImagePreview) URL.revokeObjectURL(postImagePreview);
    setPostImageFile(file);
    setPostImagePreview(URL.createObjectURL(file));
  };

  // Inside Page detail: Admin / Manager editing & manager assignment
  const [showEditPage, setShowEditPage] = useState(false);
  const [editPageName, setEditPageName] = useState('');
  const [editPageDesc, setEditPageDesc] = useState('');
  const [editPageCat, setEditPageCat] = useState<PageCategory>('Info Kampus');
  const [editPageAccent, setEditPageAccent] = useState<PageAccent>('indigo');
  const [editPageOfficial, setEditPageOfficial] = useState(false);
  const [editPageManagersOnly, setEditPageManagersOnly] = useState(false);
  const [editPagePhotoUrl, setEditPagePhotoUrl] = useState('');
  const [editPagePhotoLink, setEditPagePhotoLink] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const pagePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [editPageBannerUrl, setEditPageBannerUrl] = useState('');
  const [editPageBannerLink, setEditPageBannerLink] = useState('');
  const [bannerBusy, setBannerBusy] = useState(false);
  const pageBannerInputRef = useRef<HTMLInputElement | null>(null);
  const [savingPageEdit, setSavingPageEdit] = useState(false);

  const [showManagersPanel, setShowManagersPanel] = useState(false);
  const [selectedManagerUid, setSelectedManagerUid] = useState('');
  const [savingManagers, setSavingManagers] = useState(false);
  const [pageDetailMsg, setPageDetailMsg] = useState('');
  const [confirmDeletePage, setConfirmDeletePage] = useState(false);
  const [deletingPage, setDeletingPage] = useState(false);
  const [cropState, setCropState] = useState<{ mode: 'avatar' | 'banner'; src: string } | null>(null);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<(() => void) | null>(null);

  const selectedPage = useMemo(
    () => pages.find((p) => p.id === selectedPageId) || null,
    [pages, selectedPageId]
  );

  const isEditPageDirty = useMemo(() => {
    if (!showEditPage || !selectedPage) return false;
    return (
      editPageName !== selectedPage.name ||
      editPageDesc !== selectedPage.description ||
      editPageCat !== selectedPage.category ||
      editPageAccent !== selectedPage.accent ||
      editPageOfficial !== selectedPage.isOfficial ||
      editPageManagersOnly !== Boolean(selectedPage.managersOnly) ||
      editPagePhotoUrl !== (selectedPage.photoUrl || '') ||
      editPageBannerUrl !== (selectedPage.bannerUrl || '')
    );
  }, [
    showEditPage,
    selectedPage,
    editPageName,
    editPageDesc,
    editPageCat,
    editPageAccent,
    editPageOfficial,
    editPageManagersOnly,
    editPagePhotoUrl,
    editPageBannerUrl,
  ]);

  useEffect(() => {
    if (!isEditPageDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'Perubahan belum disimpan. Yakin ingin keluar?';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isEditPageDirty]);

  const requestLeaveEdit = (action: () => void) => {
    if (isEditPageDirty) {
      setPendingLeaveAction(() => action);
      return;
    }
    action();
  };

  const verifiedUsers = useMemo(
    () => allUsers.filter((u) => u.verificationStatus === 'verified' && !u.uid.startsWith('demo_')),
    [allUsers]
  );

  const openEditPageForm = (pg: CampusPage) => {
    setEditPageName(pg.name);
    setEditPageDesc(pg.description);
    setEditPageCat(pg.category);
    setEditPageAccent(pg.accent);
    setEditPageOfficial(pg.isOfficial);
    setEditPageManagersOnly(Boolean(pg.managersOnly));
    setEditPagePhotoUrl(pg.photoUrl || '');
    setEditPagePhotoLink(pg.photoUrl && pg.photoUrl.startsWith('http') ? pg.photoUrl : '');
    setEditPageBannerUrl(pg.bannerUrl || '');
    setEditPageBannerLink(pg.bannerUrl && pg.bannerUrl.startsWith('http') ? pg.bannerUrl : '');
    setPageDetailMsg('');
    setShowManagersPanel(false);
    setShowEditPage(true);
  };

  const handleUploadPagePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setPageDetailMsg('');
    try {
      const src = await readFileAsDataUrl(file);
      setCropState({ mode: 'avatar', src });
    } catch (err) {
      setPageDetailMsg(err instanceof Error ? err.message : 'Gagal membuka gambar.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleApplyPagePhotoLink = () => {
    const trimmed = editPagePhotoLink.trim();
    if (!trimmed) {
      setEditPagePhotoUrl('');
      return;
    }
    const clean = sanitizeAvatarUrl(trimmed);
    if (!clean) {
      setPageDetailMsg('Tautan logo harus diawali https:// atau http://');
      return;
    }
    setEditPagePhotoUrl(clean);
    setPageDetailMsg('');
  };

  const handleUploadPageBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBannerBusy(true);
    setPageDetailMsg('');
    try {
      const src = await readFileAsDataUrl(file);
      setCropState({ mode: 'banner', src });
    } catch (err) {
      setPageDetailMsg(err instanceof Error ? err.message : 'Gagal membuka gambar banner.');
    } finally {
      setBannerBusy(false);
    }
  };

  const handleApplyPageBannerLink = () => {
    const trimmed = editPageBannerLink.trim();
    if (!trimmed) {
      setEditPageBannerUrl('');
      return;
    }
    const clean = sanitizeBannerUrl(trimmed);
    if (!clean) {
      setPageDetailMsg('Tautan banner harus diawali https:// atau http://');
      return;
    }
    setEditPageBannerUrl(clean);
    setPageDetailMsg('');
  };

  const handleSavePageEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPage) return;
    const cleanName = editPageName.trim().slice(0, VALIDATION_LIMITS.pageNameMax);
    const cleanDesc = editPageDesc.trim().slice(0, VALIDATION_LIMITS.pageDescMax);
    if (cleanName.length < 2 || cleanDesc.length < 5) {
      setPageDetailMsg('Nama minimal 2 karakter dan deskripsi minimal 5 karakter.');
      return;
    }
    const cleanPhoto = editPagePhotoUrl ? sanitizeAvatarUrl(editPagePhotoUrl) : '';
    const cleanBanner = editPageBannerUrl ? sanitizeBannerUrl(editPageBannerUrl) : '';
    setSavingPageEdit(true);
    setPageDetailMsg('');
    try {
      const basePatch = {
        name: cleanName,
        description: cleanDesc,
        accent: editPageAccent,
        photoUrl: cleanPhoto,
        bannerUrl: cleanBanner,
        managersOnly: editPageManagersOnly,
        ...(isAdmin ? { category: editPageCat, isOfficial: editPageOfficial } : {}),
      };
      await updateDoc(doc(db, 'pages', selectedPage.id), {
        ...basePatch,
        updatedAt: serverTimestamp(),
      });
      onPageUpdated(selectedPage.id, basePatch);
      setShowEditPage(false);
      setPageDetailMsg('Info Laman berhasil diperbarui.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `pages/${selectedPage.id}`);
    } finally {
      setSavingPageEdit(false);
    }
  };

  const handleAddManager = async () => {
    if (!selectedPage || !selectedManagerUid) return;
    const currentIds = Array.isArray(selectedPage.managerIds) ? selectedPage.managerIds : [];
    if (currentIds.includes(selectedManagerUid) || currentIds.length >= 20) return;
    setSavingManagers(true);
    setPageDetailMsg('');
    try {
      const nextIds = [...currentIds, selectedManagerUid];
      await updateDoc(doc(db, 'pages', selectedPage.id), {
        managerIds: nextIds,
        updatedAt: serverTimestamp(),
      });
      onPageUpdated(selectedPage.id, { managerIds: nextIds });
      dispatchNotifications({
        recipientIds: [selectedManagerUid],
        sender: currentUser,
        type: 'system',
        title: `Anda ditunjuk sebagai pengelola Laman ${selectedPage.name}`,
        body: `Sekarang Anda dapat mengelola informasi dan membuat kiriman atas nama ${selectedPage.name}.`,
        targetType: 'page',
        targetId: selectedPage.id,
      }).catch(() => {});
      setSelectedManagerUid('');
      setPageDetailMsg('Pengelola Laman berhasil ditambahkan.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `pages/${selectedPage.id}`);
    } finally {
      setSavingManagers(false);
    }
  };

  const handleRemoveManager = async (uid: string) => {
    if (!selectedPage) return;
    const currentIds = Array.isArray(selectedPage.managerIds) ? selectedPage.managerIds : [];
    setSavingManagers(true);
    setPageDetailMsg('');
    try {
      const nextIds = currentIds.filter((id) => id !== uid);
      await updateDoc(doc(db, 'pages', selectedPage.id), {
        managerIds: nextIds,
        updatedAt: serverTimestamp(),
      });
      onPageUpdated(selectedPage.id, { managerIds: nextIds });
      dispatchNotifications({
        recipientIds: [uid],
        sender: currentUser,
        type: 'system',
        title: `Status pengelola Laman ${selectedPage.name} diperbarui`,
        body: `Anda tidak lagi terdaftar sebagai pengelola Laman ${selectedPage.name}.`,
        targetType: 'page',
        targetId: selectedPage.id,
      }).catch(() => {});
      setPageDetailMsg('Pengelola Laman telah dilepas.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `pages/${selectedPage.id}`);
    } finally {
      setSavingManagers(false);
    }
  };

  const handleDeletePage = async () => {
    if (!selectedPage || !isAdmin) return;
    setDeletingPage(true);
    try {
      const pageMedia = [selectedPage.photoUrl, selectedPage.bannerUrl].filter((u) =>
        isCloudinaryAssetUrl(u)
      );
      if (pageMedia.length > 0) {
        await Promise.allSettled(
          pageMedia.map((imageUrl) =>
            deleteCloudinaryAsset({
              imageUrl,
              kind: 'page',
              targetId: selectedPage.id,
            })
          )
        );
      }
      await deleteDoc(doc(db, 'pages', selectedPage.id));
      onPageDeleted(selectedPage.id);
      setConfirmDeletePage(false);
      onSelectPage(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `pages/${selectedPage.id}`);
    } finally {
      setDeletingPage(false);
    }
  };

  const isDirectPageManager = (page: CampusPage): boolean =>
    (Array.isArray(page.managerIds) && page.managerIds.includes(currentUser.uid)) ||
    page.creatorId === currentUser.uid;

  const approvedPages = useMemo(
    () =>
      pages
        .filter(
          (p) => p.status === 'approved' && (categoryFilter === 'Semua' || p.category === categoryFilter)
        )
        .sort((a, b) => Number(isDirectPageManager(b)) - Number(isDirectPageManager(a))),
    [pages, categoryFilter, currentUser.uid]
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
        managersOnly,
        photoUrl: '',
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
      setManagersOnly(false);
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
    if (!hasPageManagers(selectedPage)) return;
    if (selectedPage.managersOnly && !isPageManager(selectedPage, currentUser)) return;
    const cleanContent = postContent.trim().slice(0, VALIDATION_LIMITS.postContentMax);
    if (!cleanContent) return;
    const cleanLink = linkUrl.trim() ? sanitizeUrl(linkUrl) : '';

    setPosting(true);
    setPostImageError('');
    try {
      let uploadedImageUrl = '';
      if (postImageFile) {
        if (!isAdmin && getRemainingPostImageUploads(currentUser.uid, false) <= 0) {
          setPostImageError(`Batas unggah foto kiriman hari ini (${MAX_DAILY_POST_IMAGE_UPLOADS}/hari) telah tercapai.`);
          setPosting(false);
          return;
        }
        try {
          uploadedImageUrl = await uploadPostImageFile(postImageFile);
        } catch (uploadErr) {
          setPostImageError(
            uploadErr instanceof Error ? uploadErr.message : 'Gagal mengunggah gambar. Coba lagi.'
          );
          setPosting(false);
          return;
        }
      }

      const postId = makeSafeId('p');
      const expiresAt = Timestamp.fromMillis(Date.now() + POST_LIFETIME_MS);
      const batch = writeBatch(db);
      const isUnitSelected =
        (postedAs === 'page' && isPageManager(selectedPage, currentUser)) ||
        (postedAs === 'unit' && Boolean(unitLabel));
      const label =
        postedAs === 'page' && isPageManager(selectedPage, currentUser)
          ? selectedPage.name
          : postedAs === 'unit'
          ? unitLabel
          : '';
      const data = {
        authorId: currentUser.uid,
        authorName: currentUser.displayName,
        authorRole: currentUser.role,
        authorFaculty: currentUser.faculty || '',
        authorStudyProgram: currentUser.studyProgram,
        postedAs: isUnitSelected ? ('unit' as const) : ('personal' as const),
        postedAsLabel: isUnitSelected ? label : '',
        category: postCat,
        content: cleanContent,
        linkUrl: cleanLink,
        linkTitle: cleanLink ? 'Tautan Laman' : '',
        ...(uploadedImageUrl ? { imageUrl: uploadedImageUrl } : {}),
        pageId: selectedPage.id,
        pageName: selectedPage.name,
        isPinned: false,
        likeCount: 0,
        reactionCounts: {},
        commentCount: 0,
        status: 'active' as const,
        expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'posts', postId), data);
      batch.update(doc(db, 'pages', selectedPage.id), {
        postCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      if (uploadedImageUrl && !isAdmin) {
        recordPostImageUpload(currentUser.uid);
        setPostQuotaTick((t) => t + 1);
      }
      onPostCreated({ id: postId, ...data, createdAt: null, updatedAt: null });

      resolveAndSendMentionNotifications({
        text: cleanContent,
        sender: currentUser,
        allUsers,
        targetType: 'post',
        targetId: postId,
        contextTitle: `di Laman ${selectedPage.name}`,
        page: selectedPage,
        canBroadcastPage: isPageManager(selectedPage, currentUser),
      }).catch(() => {});

      setPostContent('');
      setPostedAs('personal');
      setLinkUrl('');
      clearPagePostImage();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'posts');
    } finally {
      setPosting(false);
    }
  };

  // Page Detail View
  if (selectedPage) {
    const sw = ACCENT_SWATCHES[selectedPage.accent] || ACCENT_SWATCHES.indigo;
    const pagePosts = posts.filter((p) => p.pageId === selectedPage.id && !isPostExpired(p));
    const isFollowing = followedPageIds.has(selectedPage.id);
    const hasManagers = hasPageManagers(selectedPage);
    const canManagePage = isPageManager(selectedPage, currentUser);
    const managerIds = Array.isArray(selectedPage.managerIds) ? selectedPage.managerIds : [];
    const managerUsers = managerIds
      .map((id) => allUsers.find((u) => u.uid === id))
      .filter((u): u is UserProfile => Boolean(u));
    const availableCandidates = verifiedUsers.filter((u) => !managerIds.includes(u.uid));

    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() =>
            requestLeaveEdit(() => {
              setShowEditPage(false);
              setShowManagersPanel(false);
              setPageDetailMsg('');
              onSelectPage(null);
            })
          }
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#585E75] dark:text-[#A4AAC2] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Semua Laman Kampus
        </button>

        <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl">
          {selectedPage.bannerUrl ? (
            <div className={`relative h-36 sm:h-48 ${sw.bg} overflow-hidden rounded-t-2xl`}>
              <img
                src={selectedPage.bannerUrl}
                alt={`Banner ${selectedPage.name}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className={`h-20 ${sw.bg} rounded-t-2xl`} />
          )}
          <div className="p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="-mt-11 relative z-10 rounded-2xl p-1 bg-white dark:bg-[#151824] shrink-0 shadow-xs">
                  <PageAvatar
                    name={selectedPage.name}
                    accent={selectedPage.accent}
                    photoUrl={selectedPage.photoUrl}
                    className="w-16 h-16"
                    roundedClassName="rounded-xl"
                    textClassName="text-xl"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h1 className="text-xl font-extrabold tracking-tight">{selectedPage.name}</h1>
                    {selectedPage.isOfficial && (
                      <BadgeCheck className="w-5 h-5 text-[#3E4095] dark:text-[#9EA3F5] shrink-0" />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#69708A] dark:text-[#8F96B2] mt-0.5">
                    <span>{selectedPage.category}</span>
                    <span>&middot;</span>
                    <span className="tabular-nums">{selectedPage.followerCount} pengikut</span>
                    {selectedPage.managersOnly && (
                      <>
                        <span>&middot;</span>
                        <span className="inline-flex items-center gap-1 font-medium text-[#673A94] dark:text-[#CFA6F7]">
                          <Lock className="w-3 h-3" />
                          Hanya pengelola
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowEditPage(false);
                      setPageDetailMsg('');
                      setShowManagersPanel((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#673A94] dark:text-[#CFA6F7] cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Pengelola ({managerIds.length})
                  </button>
                )}
                {canManagePage && (
                  <button
                    type="button"
                    onClick={() =>
                      showEditPage
                        ? requestLeaveEdit(() => setShowEditPage(false))
                        : openEditPageForm(selectedPage)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#3E4095] dark:text-[#C7CCFF] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {showEditPage ? 'Tutup Edit' : 'Edit Laman'}
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePage((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#C62C90]/35 text-xs font-semibold text-[#C62C90] hover:bg-[#C62C90]/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus Laman
                  </button>
                )}
                {selectedPage.status === 'approved' && (
                  <button
                    type="button"
                    disabled={!hasManagers && !isFollowing}
                    onClick={() => onToggleFollow(selectedPage)}
                    title={
                      !hasManagers && !isFollowing
                        ? 'Belum dapat diikuti sebelum dev-01 menunjuk pengelola Laman'
                        : undefined
                    }
                    className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                      !hasManagers && !isFollowing
                        ? 'border border-[#DCE0EC] dark:border-[#2C3247] text-[#8F96B2] dark:text-[#6E758F] cursor-not-allowed'
                        : isFollowing
                        ? 'border border-[#DCE0EC] dark:border-[#2C3247] text-[#454B63] dark:text-[#C7CCE0] cursor-pointer'
                        : 'bg-pdti-gradient text-white cursor-pointer'
                    }`}
                  >
                    {isFollowing ? 'Mengikuti' : hasManagers ? 'Ikuti Laman' : 'Belum Ada Pengelola'}
                  </button>
                )}
              </div>
            </div>

            {isAdmin && confirmDeletePage && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#FDF0F8] dark:bg-[#C62C90]/15 border border-[#C62C90]/25 text-xs">
                <span className="font-medium text-[#8C1D64] dark:text-[#F4A6D6]">
                  Hapus permanen Laman <strong>{selectedPage.name}</strong>? Tindakan ini tidak bisa dibatalkan.
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={deletingPage}
                    onClick={() => setConfirmDeletePage(false)}
                    className="px-2.5 py-1 rounded-lg font-medium text-[#454B63] dark:text-[#C7CCE0] cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={deletingPage}
                    onClick={handleDeletePage}
                    className="px-3 py-1 rounded-lg bg-[#C62C90] text-white font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {deletingPage ? 'Menghapus...' : 'Ya, Hapus Laman'}
                  </button>
                </div>
              </div>
            )}
            <p className="text-sm text-[#4F556D] dark:text-[#AEB4CC] leading-relaxed">
              {selectedPage.description}
            </p>

            {managerUsers.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#69708A] dark:text-[#8F96B2] pt-1">
                <span className="font-semibold">Pengelola:</span>
                {managerUsers.map((m, idx) => (
                  <React.Fragment key={m.uid}>
                    <button
                      type="button"
                      onClick={() => onOpenProfile(m.uid, m.displayName)}
                      className="font-medium text-[#3E4095] dark:text-[#A8ADF7] hover:opacity-80 transition-opacity cursor-pointer"
                    >
                      {m.displayName}
                    </button>
                    {idx < managerUsers.length - 1 && <span>,</span>}
                  </React.Fragment>
                ))}
              </div>
            ) : (
              isAdmin && (
                <div className="text-xs text-[#69708A] dark:text-[#8F96B2] pt-1">
                  Status: Menunggu diklaim pengelola — klik tombol <span className="font-semibold text-[#673A94] dark:text-[#CFA6F7]">Pengelola</span> di atas untuk menyerahkan akses.
                </div>
              )
            )}

            {pageDetailMsg && (
              <div className="text-xs font-semibold text-[#3E4095] dark:text-[#A8ADF7]">
                {pageDetailMsg}
              </div>
            )}

            {/* Admin: Kelola Pengelola Laman (managerIds) */}
            {isAdmin && showManagersPanel && (
              <div className="p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#673A94] dark:text-[#CFA6F7]">
                    Atur Pengelola Laman
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowManagersPanel(false)}
                    className="p-1 text-[#69708A] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                  Anda dapat menunjuk <strong>lebih dari satu pengelola</strong> (hingga 20 orang). Setiap pengelola bisa mengubah info Laman, memposting atas nama <strong>{selectedPage.name}</strong>, dan membuat <strong>Pengumuman</strong> di dalam Laman ini.
                </p>

                <div className="flex flex-col sm:flex-row gap-2">
                  <SelectDropdown
                    value={selectedManagerUid}
                    onChange={setSelectedManagerUid}
                    placeholder="Pilih civitas terverifikasi..."
                    className="flex-1 min-w-0"
                    buttonClassName="bg-white dark:bg-[#151824] rounded-lg"
                    options={availableCandidates.map((u) => ({
                      value: u.uid,
                      label: u.displayName,
                      hint: `${roleLabel(u.role)}${u.staffUnit ? ` · ${u.staffUnit}` : u.studyProgram ? ` · ${formatStudyProgramLabel(u.studyProgram)}` : ''}`,
                    }))}
                  />
                  <button
                    type="button"
                    disabled={savingManagers || !selectedManagerUid}
                    onClick={handleAddManager}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Tambah
                  </button>
                </div>

                {managerIds.length === 0 ? (
                  <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                    Belum ada pengelola ditunjuk (saat ini hanya dikelola lewat Admin Panel).
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {managerIds.map((uid) => {
                      const member = allUsers.find((u) => u.uid === uid);
                      return (
                        <div
                          key={uid}
                          className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <UserAvatar
                              name={member?.displayName || uid}
                              role={member?.role}
                              photoUrl={member?.photoUrl}
                              className="w-7 h-7"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">
                                {member?.displayName || uid}
                              </div>
                              <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                                {member
                                  ? `${roleLabel(member.role)}${member.staffUnit ? ` · ${member.staffUnit}` : member.studyProgram ? ` · ${formatStudyProgramLabel(member.studyProgram)}` : ''}`
                                  : 'ID Pengguna'}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={savingManagers}
                            onClick={() => handleRemoveManager(uid)}
                            title="Lepas pengelola"
                            className="p-1.5 text-[#69708A] hover:text-[#C62C90] cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Admin / Manager: Edit info Laman */}
            {canManagePage && showEditPage && (
              <form
                onSubmit={handleSavePageEdit}
                className="p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#3E4095] dark:text-[#C7CCFF]">
                    Edit Informasi Laman
                  </span>
                  <button
                    type="button"
                    onClick={() => requestLeaveEdit(() => setShowEditPage(false))}
                    className="p-1 text-[#69708A] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    maxLength={VALIDATION_LIMITS.pageNameMax}
                    value={editPageName}
                    onChange={(e) => setEditPageName(e.target.value)}
                    placeholder="Nama Laman"
                    className="px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                  />
                  {isAdmin && (
                    <SelectDropdown
                      value={editPageCat}
                      onChange={(v) => setEditPageCat(v as PageCategory)}
                      ariaLabel="Kategori Laman"
                      buttonClassName="bg-white dark:bg-[#151824] rounded-lg"
                      options={PAGE_CATEGORIES.map((c) => ({ value: c, label: c }))}
                    />
                  )}
                </div>
                <textarea
                  rows={2}
                  required
                  maxLength={VALIDATION_LIMITS.pageDescMax}
                  value={editPageDesc}
                  onChange={(e) => setEditPageDesc(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] resize-none"
                />
                <div className="p-3 rounded-lg bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <PageAvatar
                      name={editPageName || selectedPage.name}
                      accent={editPageAccent}
                      photoUrl={editPagePhotoUrl}
                      className="w-12 h-12"
                      roundedClassName="rounded-xl"
                      textClassName="text-base"
                    />
                    <div className="flex-1 min-w-[180px] space-y-1.5">
                      <div className="text-xs font-semibold text-[#111322] dark:text-[#F1F3FA]">
                        Foto / Logo Laman
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={pagePhotoInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleUploadPagePhoto}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={photoBusy}
                          onClick={() => pagePhotoInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-[11px] font-semibold text-[#3E4095] dark:text-[#C7CCFF] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer disabled:opacity-50"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          {photoBusy ? 'Memproses...' : 'Unggah Logo'}
                        </button>
                        {editPagePhotoUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditPagePhotoUrl('');
                              setEditPagePhotoLink('');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold text-[#C62C90] hover:bg-[#C62C90]/10 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link2 className="w-3.5 h-3.5 text-[#69708A] shrink-0" />
                    <input
                      type="url"
                      value={editPagePhotoLink}
                      onChange={(e) => setEditPagePhotoLink(e.target.value)}
                      placeholder="Atau tempel tautan logo (https://...)"
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleApplyPagePhotoLink}
                      className="px-2.5 py-1.5 rounded-lg bg-[#3E4095]/10 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#D5B8FF] text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      Pakai
                    </button>
                  </div>
                </div>

                {/* Banner / Cover image editor (showcase achievements & events) */}
                <div className="p-3 rounded-lg bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111322] dark:text-[#F1F3FA]">
                      <ImageIcon className="w-3.5 h-3.5 text-[#3E4095] dark:text-[#A8ADF7]" />
                      Gambar Banner / Sampul Laman
                    </div>
                    {editPageBannerUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditPageBannerUrl('');
                          setEditPageBannerLink('');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[#C62C90] hover:bg-[#C62C90]/10 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Hapus Banner
                      </button>
                    )}
                  </div>
                  {editPageBannerUrl && (
                    <div className="rounded-lg overflow-hidden border border-[#E4E7F0] dark:border-[#262B3D] h-28 bg-[#0F121D]">
                      <img
                        src={editPageBannerUrl}
                        alt="Pratinjau banner Laman"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={pageBannerInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleUploadPageBanner}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={bannerBusy}
                      onClick={() => pageBannerInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-[11px] font-semibold text-[#3E4095] dark:text-[#C7CCFF] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {bannerBusy ? 'Memproses...' : 'Unggah Banner'}
                    </button>
                    <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                      <Link2 className="w-3.5 h-3.5 text-[#69708A] shrink-0" />
                      <input
                        type="url"
                        value={editPageBannerLink}
                        onChange={(e) => setEditPageBannerLink(e.target.value)}
                        placeholder="Atau tempel tautan banner (https://...)"
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleApplyPageBannerLink}
                        className="px-2.5 py-1.5 rounded-lg bg-[#3E4095]/10 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#D5B8FF] text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Pakai
                      </button>
                    </div>
                  </div>
                </div>

                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editPageManagersOnly}
                    onChange={(e) => setEditPageManagersOnly(e.target.checked)}
                    className="accent-[#673A94] mt-0.5"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#673A94] dark:text-[#CFA6F7]" />
                      Hanya pengelola yang boleh membuat kiriman
                    </div>
                    <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                      Cocok untuk Rektorat, Lembaga &amp; Laman Resmi Prodi (pengelola ditunjuk dev-01). Untuk HMJ/komunitas mahasiswa, biarkan terbuka.
                    </div>
                  </div>
                </label>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {ACCENT_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setEditPageAccent(key)}
                      className={`w-6 h-6 sm:w-5 sm:h-5 rounded-full ${ACCENT_SWATCHES[key].bg} cursor-pointer ${
                        editPageAccent === key ? 'ring-2 ring-offset-2 ring-[#673A94]' : 'opacity-70'
                      }`}
                    />
                  ))}
                  {isAdmin && (
                    <label className="ml-2 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editPageOfficial}
                        onChange={(e) => setEditPageOfficial(e.target.checked)}
                        className="accent-[#3E4095]"
                      />
                      Resmi USY
                    </label>
                  )}
                </div>

                {/* Comfortable sticky Save/Cancel bar on mobile, inline on desktop */}
                <div className="sticky bottom-16 lg:static z-20 -mx-3.5 px-3.5 py-2.5 sm:mx-0 sm:px-0 sm:py-0 sm:pt-2 bg-[#F6F7FA]/95 dark:bg-[#0F121D]/95 backdrop-blur border-t border-[#E4E7F0] dark:border-[#262B3D] sm:border-t-0 flex items-center justify-end gap-2">
                  {isEditPageDirty && (
                    <span className="mr-auto text-[11px] font-semibold text-[#B47A12] dark:text-[#F6C86E]">
                      Belum disimpan
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => requestLeaveEdit(() => setShowEditPage(false))}
                    className="px-3.5 py-2 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] text-xs font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingPageEdit || photoBusy || bannerBusy}
                    className="px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {savingPageEdit ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {selectedPage.status === 'approved' && (
          !hasManagers ? (
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 flex items-center gap-3 text-xs text-[#585E75] dark:text-[#9AA1BA]">
              <Lock className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
              <span>
                Laman ini belum memiliki pengelola sehingga belum dapat diikuti atau menerima kiriman.
                {isAdmin
                  ? ' Silakan klik tombol Pengelola di atas untuk menunjuk pengelola agar Laman aktif.'
                  : ' Menunggu dev-01 menunjuk pengelola resmi.'}
              </span>
            </div>
          ) : selectedPage.managersOnly && !canManagePage ? (
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 flex items-center gap-3 text-xs text-[#585E75] dark:text-[#9AA1BA]">
              <Lock className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
              <span>
                Laman ini hanya menerima kiriman dari pengelola resmi. Anda tetap dapat mengikuti, menyukai, dan berkomentar pada kiriman di bawah.
              </span>
            </div>
          ) : (
            <form
              onSubmit={handlePostToPage}
              className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="page-composer-input"
                  className="inline-flex items-center gap-2 text-sm font-bold text-[#111322] dark:text-[#F1F3FA]"
                >
                  <PenLine className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7]" />
                  Buat kiriman baru
                </label>
                <span className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                  di {selectedPage.name}
                </span>
              </div>
              <div className="relative">
                <textarea
                  id="page-composer-input"
                  rows={4}
                  required
                  maxLength={VALIDATION_LIMITS.postContentMax}
                  value={postContent}
                  onChange={(e) => setPostContent(e.target.value)}
                  placeholder={
                    canManagePage
                      ? `Tulis info di ${selectedPage.name} (ketik @semua untuk beritahu pengikut)...`
                      : `Tulis info atau diskusi di ${selectedPage.name}...`
                  }
                  className="w-full min-h-[120px] sm:min-h-[96px] px-3.5 py-3 text-sm leading-relaxed rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/35 resize-y"
                />
                <MentionPopover
                  text={postContent}
                  currentUser={currentUser}
                  users={allUsers}
                  allowAllTag={canManagePage}
                  allTagHint="Beritahu semua pengikut Laman"
                  onSelect={setPostContent}
                />
              </div>
              <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                Kiriman tersimpan selama {POST_LIFETIME_DAYS} hari.
              </p>
              {(unitLabel || canManagePage) && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-[#585E75] dark:text-[#9AA1BA] shrink-0 whitespace-nowrap">
                    Kirim sebagai:
                  </span>
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F0F2F7] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] overflow-x-auto max-w-full">
                    <button
                      type="button"
                      onClick={() => setPostedAs('personal')}
                      className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        postedAs === 'personal'
                          ? 'bg-white dark:bg-[#1E2233] text-[#111322] dark:text-[#F1F3FA] shadow-xs'
                          : 'text-[#585E75] dark:text-[#9AA1BA]'
                      }`}
                    >
                      Pribadi
                    </button>
                    {canManagePage && (
                      <button
                        type="button"
                        onClick={() => setPostedAs('page')}
                        title={`Atas nama Laman: ${selectedPage.name}`}
                        className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          postedAs === 'page'
                            ? 'bg-pdti-gradient text-white shadow-xs'
                            : 'text-[#585E75] dark:text-[#9AA1BA]'
                        }`}
                      >
                        Admin
                      </button>
                    )}
                    {unitLabel && unitLabel !== selectedPage.name && (
                      <button
                        type="button"
                        onClick={() => setPostedAs('unit')}
                        title={`Atas nama Unit: ${unitLabel}`}
                        className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          postedAs === 'unit'
                            ? 'bg-pdti-gradient text-white shadow-xs'
                            : 'text-[#585E75] dark:text-[#9AA1BA]'
                        }`}
                      >
                        Unit
                      </button>
                    )}
                  </div>
                </div>
              )}
              {postImagePreview && (
                <div className="relative rounded-xl overflow-hidden border border-[#E4E7F0] dark:border-[#262B3D] bg-[#F6F7FA] dark:bg-[#0F121D]">
                  <img
                    src={postImagePreview}
                    alt="Pratinjau gambar kiriman"
                    className="w-full max-h-64 object-contain"
                  />
                  <button
                    type="button"
                    onClick={clearPagePostImage}
                    aria-label="Hapus gambar terpilih"
                    className="absolute top-2 right-2 p-1.5 rounded-full bg-black/65 text-white hover:bg-black/80 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              {postImageError && (
                <p className="text-xs font-medium text-[#C62C90]">{postImageError}</p>
              )}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 min-w-0">
                  <SelectDropdown
                    value={postCat}
                    onChange={(v) => setPostCat(v as PostCategory)}
                    ariaLabel="Kategori kiriman"
                    className="w-full sm:w-36 shrink-0"
                    buttonClassName="py-2 sm:py-1.5 px-3 sm:px-2.5 rounded-xl sm:rounded-lg"
                    options={POST_CATEGORIES.filter((c) => isAdmin || canManagePage || c !== 'Pengumuman').map((c) => ({
                      value: c,
                      label: c,
                    }))}
                  />
                  <input
                    ref={pagePostImageInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePickPagePostImage}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={posting || (!isAdmin && remainingPageImgQuota <= 0)}
                    onClick={() => pagePostImageInputRef.current?.click()}
                    title={
                      isAdmin
                        ? 'Lampirkan gambar (JPG/PNG/WebP, maks. 5 MB)'
                        : `Lampirkan gambar (sisa ${remainingPageImgQuota}/${MAX_DAILY_POST_IMAGE_UPLOADS} hari ini)`
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-2 sm:py-1.5 text-xs font-semibold rounded-xl sm:rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Gambar</span>
                    {!isAdmin && (
                      <span className="text-[10px] font-medium text-[#69708A] dark:text-[#8F96B2]">
                        {remainingPageImgQuota}/{MAX_DAILY_POST_IMAGE_UPLOADS}
                      </span>
                    )}
                  </button>
                  <input
                    type="url"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="Tautan (opsional)"
                    className="flex-1 min-w-0 px-3 sm:px-2.5 py-2 sm:py-1.5 text-xs rounded-xl sm:rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                  />
                </div>
                <div className="flex items-center justify-end gap-2.5 shrink-0">
                  <CharCountdown current={postContent.length} max={VALIDATION_LIMITS.postContentMax} />
                  <button
                    type="submit"
                    disabled={posting || !postContent.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {posting && postImageFile ? 'Mengunggah...' : 'Kirim'}
                  </button>
                </div>
              </div>
            </form>
          )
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
                pages={pages}
                presenceMap={presenceMap}
                isLiked={likedPostIds.has(post.id)}
                userReaction={userReactions?.[post.id] || null}
                isBookmarked={bookmarkedPostIds.has(post.id)}
                onToggleLike={onToggleLike}
                onReact={onReact}
                onToggleBookmark={onToggleBookmark}
                onDeleted={onPostDeleted}
                onUpdated={onPostUpdated}
                onStartDm={onStartDm}
                onOpenProfile={onOpenProfile}
              />
            ))
          )}
        </div>
        {cropState && (
          <ImageCropModal
            src={cropState.src}
            mode={cropState.mode}
            shape={cropState.mode === 'avatar' ? 'rounded' : 'rounded'}
            title={cropState.mode === 'avatar' ? 'Atur Logo Laman' : 'Atur Banner Laman'}
            onCancel={() => setCropState(null)}
            onConfirm={(dataUrl) => {
              if (cropState.mode === 'avatar') {
                setEditPagePhotoUrl(dataUrl);
                setEditPagePhotoLink('');
              } else {
                setEditPageBannerUrl(dataUrl);
                setEditPageBannerLink('');
              }
              setCropState(null);
            }}
          />
        )}

        {pendingLeaveAction && (
          <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] p-5 space-y-4 shadow-xl">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#111322] dark:text-[#F1F3FA]">
                  Perubahan belum disimpan
                </h3>
                <p className="text-xs text-[#585E75] dark:text-[#A4AAC2] leading-relaxed">
                  Perubahan belum disimpan. Yakin ingin keluar?
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingLeaveAction(null)}
                  className="px-3.5 py-2 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold cursor-pointer"
                >
                  Kembali Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fn = pendingLeaveAction;
                    setPendingLeaveAction(null);
                    fn();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#C62C90] text-white text-xs font-semibold cursor-pointer"
                >
                  Keluar Tanpa Simpan
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Laman Kampus</h1>
          <p className="text-xs sm:text-sm text-[#585E75] dark:text-[#9AA1BA]">
            Kanal resmi lembaga, prodi, unit, UKM, dan komunitas kampus yang disetujui Pangkalan Data USY.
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
            <SelectDropdown
              value={category}
              onChange={(v) => setCategory(v as PageCategory)}
              size="sm"
              ariaLabel="Kategori Laman"
              options={PAGE_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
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
              <label className="ml-1 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={managersOnly}
                  onChange={(e) => setManagersOnly(e.target.checked)}
                  className="accent-[#673A94]"
                />
                Hanya pengelola
              </label>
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
      <div className="flex flex-wrap items-center gap-1.5 pb-1">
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
            const hasManagers = hasPageManagers(pg);
            const isMineManaged = isDirectPageManager(pg);
            return (
              <div
                key={pg.id}
                className={`bg-white dark:bg-[#151824] border rounded-2xl overflow-hidden flex flex-col justify-between transition-colors ${
                  isMineManaged
                    ? 'border-[#673A94]/40 dark:border-[#9B6ED6]/45 hover:border-[#673A94]/65'
                    : 'border-[#E4E7F0] dark:border-[#262B3D] hover:border-[#673A94]/40'
                }`}
              >
                {pg.bannerUrl && (
                  <button
                    type="button"
                    onClick={() => onSelectPage(pg.id)}
                    className={`w-full h-24 ${sw.bg} overflow-hidden block cursor-pointer`}
                    aria-label={`Buka banner ${pg.name}`}
                  >
                    <img
                      src={pg.bannerUrl}
                      alt={`Banner ${pg.name}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                )}
                <div className="p-4 flex flex-col justify-between gap-3 flex-1">
                <button
                  type="button"
                  onClick={() => onSelectPage(pg.id)}
                  className="text-left space-y-2 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PageAvatar
                        name={pg.name}
                        accent={pg.accent}
                        photoUrl={pg.photoUrl}
                        className="w-10 h-10"
                        roundedClassName="rounded-xl"
                        textClassName="text-sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="font-bold text-sm truncate">{pg.name}</span>
                          {pg.isOfficial && (
                            <BadgeCheck className="w-4 h-4 shrink-0 text-[#3E4095] dark:text-[#9EA3F5]" />
                          )}
                          {pg.managersOnly && (
                            <Lock
                              className="w-3 h-3 shrink-0 text-[#673A94] dark:text-[#CFA6F7]"
                              aria-label="Hanya pengelola yang boleh membuat kiriman"
                            />
                          )}
                        </div>
                        <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                          {pg.category} &middot;{' '}
                          {hasManagers ? (
                            <span className="tabular-nums">{pg.followerCount} pengikut</span>
                          ) : (
                            <span>Menunggu pengelola</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  {isMineManaged && (
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#673A94] dark:text-[#CFA6F7]">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      Dikelola oleh Anda
                    </div>
                  )}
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
                    disabled={!hasManagers && !isFollowing}
                    onClick={() => onToggleFollow(pg)}
                    title={
                      !hasManagers && !isFollowing
                        ? 'Belum dapat diikuti sebelum dev-01 menunjuk pengelola Laman'
                        : undefined
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      !hasManagers && !isFollowing
                        ? 'bg-[#F0F2F7] dark:bg-[#1E2233] text-[#8F96B2] dark:text-[#6E758F] cursor-not-allowed'
                        : isFollowing
                        ? 'bg-[#F0F2F7] dark:bg-[#1E2233] text-[#454B63] dark:text-[#C7CCE0] cursor-pointer'
                        : 'bg-[#3E4095]/10 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#D5B8FF] cursor-pointer'
                    }`}
                  >
                    {isFollowing ? 'Mengikuti' : hasManagers ? 'Ikuti' : 'Belum aktif'}
                  </button>
                </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
