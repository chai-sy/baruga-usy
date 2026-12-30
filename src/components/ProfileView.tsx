import React, { useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  Bookmark,
  Camera,
  Check,
  Copy,
  Database,
  Download,
  Edit3,
  Image as ImageIcon,
  Link2,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  PenSquare,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clearDemoData, seedDemoData } from '../lib/demoData';
import {
  CLASS_GROUPS,
  DEFAULT_OFFICIAL_PAGES,
  DEV_DISPLAY_NAME,
  formatStudyProgramLabel,
  hasAdminAccess,
  HERO_CAMPUS_PHOTO,
  isClassRepAccount,
  isDevAccount,
  makeInviteToken,
  makeNimRegistryKey,
  makeSafeId,
  NON_PRODI_OPTION,
  roleLabel,
  STAFF_UNIT_SUGGESTIONS,
  STUDY_PROGRAMS,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { deleteCloudinaryAsset, isCloudinaryAssetUrl } from '../lib/cloudinary';
import { DEFAULT_USY_LECTURERS } from '../lib/lecturerPresets';
import {
  compressAvatarFile,
  readFileAsDataUrl,
  sanitizeAvatarUrl,
  sanitizeBannerUrl,
} from '../lib/imageUtils';
import { dispatchNotifications } from '../lib/notifications';
import { CampusPage, PostItem, ProfileInvite, ReactionEmoji, ReportItem, UserProfile } from '../types';
import { ImageCropModal } from './ImageCropModal';
import { PostCard } from './PostCard';
import { PageAvatar } from './PageAvatar';
import { UserAvatar } from './UserAvatar';
import { SelectDropdown } from './ui/SelectDropdown';

interface ProfileViewProps {
  currentUser: UserProfile;
  viewedUser?: UserProfile | null;
  viewedFallbackName?: string;
  initialEditOpen?: boolean;
  onBackFromMember?: () => void;
  allUsers: UserProfile[];
  allPages: CampusPage[];
  posts: PostItem[];
  reports: ReportItem[];
  bookmarkedPostIds: Set<string>;
  likedPostIds: Set<string>;
  userReactions?: Record<string, ReactionEmoji>;
  onToggleLike: (post: PostItem) => Promise<void>;
  onReact?: (post: PostItem, emoji: ReactionEmoji) => Promise<void>;
  onToggleBookmark: (post: PostItem) => Promise<void>;
  onPostDeleted: (postId: string) => void;
  onPostUpdated: (postId: string, patch: Partial<PostItem>) => void;
  onProfileUpdated: (patch: Partial<UserProfile>) => void;
  onUserCreated: (user: UserProfile) => void;
  onUserDeleted: (uid: string) => void;
  onUserReset: (uid: string, restoredPreset?: UserProfile) => void;
  onUserModerated: (uid: string, patch: Partial<UserProfile>) => void;
  onPageCreated: (page: CampusPage) => void;
  onPageModerated: (pageId: string, patch: Partial<CampusPage>) => void;
  onPageDeleted: (pageId: string) => void;
  onReportModerated: (reportId: string, patch: Partial<ReportItem>) => void;
  onStartDm: (uid: string, name: string) => void;
  onOpenPage: (pageId: string) => void;
  onOpenProfile: (uid: string, fallbackName?: string, openEdit?: boolean) => void;
  onOpenPost?: (post: PostItem) => void;
  onHashtagClick?: (tag: string) => void;
  onCreatePost?: () => void;
  adminOnly?: boolean;
  heroBannerUrl?: string;
  heroBannerReady?: boolean;
  onUpdateHeroBanner?: (url: string) => Promise<void>;
  isDark: boolean;
  onToggleTheme: () => void;
  onSignOut: () => Promise<void>;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onReloadData: () => Promise<void>;
}

export function ProfileView({
  currentUser,
  viewedUser,
  viewedFallbackName,
  initialEditOpen = false,
  onBackFromMember,
  allUsers,
  allPages,
  posts,
  reports,
  bookmarkedPostIds,
  likedPostIds,
  userReactions,
  onToggleLike,
  onReact,
  onToggleBookmark,
  onPostDeleted,
  onPostUpdated,
  onProfileUpdated,
  onUserCreated,
  onUserDeleted,
  onUserReset,
  onUserModerated,
  onPageCreated,
  onPageModerated,
  onPageDeleted,
  onReportModerated,
  onStartDm,
  onOpenPage,
  onOpenProfile,
  onOpenPost,
  onHashtagClick,
  onCreatePost,
  adminOnly = false,
  heroBannerUrl,
  heroBannerReady = true,
  onUpdateHeroBanner,
  isDark,
  onToggleTheme,
  onSignOut,
  canInstallPwa,
  onInstallPwa,
  onReloadData,
}: ProfileViewProps) {
  const isAdmin = hasAdminAccess(currentUser);
  const isSelf = adminOnly || !viewedUser || viewedUser.uid === currentUser.uid;
  const activeProfile: UserProfile = isSelf ? currentUser : viewedUser;
  const isDevProfile = isDevAccount(activeProfile);
  const displayName = isDevProfile
    ? DEV_DISPLAY_NAME
    : activeProfile.displayName || viewedFallbackName || 'Civitas USY';

  const idLabel = (role: string) =>
    role === 'dosen' ? 'NUPTK' : role === 'staf' ? 'ID Pegawai' : role === 'admin' ? 'ID' : 'NIM';

  const [section, setSection] = useState<'kiriman' | 'tersimpan' | 'direktori' | 'admin'>(
    adminOnly && isAdmin ? 'admin' : 'kiriman'
  );
  const [adminTab, setAdminTab] = useState<'civitas' | 'laman' | 'laporan'>('civitas');
  const [cropState, setCropState] = useState<{ mode: 'avatar' | 'banner' | 'hero'; src: string } | null>(null);

  // Bio editor (self only)
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState(currentUser.bio);
  const [savingBio, setSavingBio] = useState(false);

  // Student classGroup quick editor (self & mahasiswa only)
  const [savingClassGroup, setSavingClassGroup] = useState(false);

  // Avatar editor (self or Admin on non-dev profile)
  const canEditPhoto = isSelf || (isAdmin && !isDevProfile);
  const [showPhotoEditor, setShowPhotoEditor] = useState(false);
  const [photoLinkDraft, setPhotoLinkDraft] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Baruga hero banner editor (dev-01 only)
  const [bannerUrlDraft, setBannerUrlDraft] = useState('');
  const [bannerBusy, setBannerBusy] = useState(false);
  const [bannerMsg, setBannerMsg] = useState('');
  const bannerFileRef = useRef<HTMLInputElement | null>(null);

  // Profile banner editor (dosen, mahasiswa, tendik — dev-01 stays minimalist)
  const canShowProfileBanner = !isDevProfile;
  const canEditProfileBanner = canShowProfileBanner && (isSelf || isAdmin);
  const [showProfileBannerEditor, setShowProfileBannerEditor] = useState(false);
  const [profileBannerLinkDraft, setProfileBannerLinkDraft] = useState('');
  const [profileBannerBusy, setProfileBannerBusy] = useState(false);
  const [profileBannerMsg, setProfileBannerMsg] = useState('');
  const profileBannerFileRef = useRef<HTMLInputElement | null>(null);

  // Admin: inline Edit Profil form (ONLY for dev-01 editing OTHER non-admin users)
  const canAdminEditTarget = isAdmin && !isSelf && !isDevProfile;
  const [showAdminEdit, setShowAdminEdit] = useState(canAdminEditTarget && initialEditOpen);
  const isProfileEditMode = isSelf ? editingBio : canAdminEditTarget && showAdminEdit;
  const [editName, setEditName] = useState(activeProfile.displayName || '');
  const [editRole, setEditRole] = useState<UserProfile['role']>(activeProfile.role || 'mahasiswa');
  const [editIdNum, setEditIdNum] = useState(activeProfile.nimNidn || '');
  const [editProdi, setEditProdi] = useState(activeProfile.studyProgram || STUDY_PROGRAMS[0]);
  const [editBatch, setEditBatch] = useState(activeProfile.batchYear || '');
  const [editClassGroup, setEditClassGroup] = useState(activeProfile.classGroup || 'A');
  const [editUnit, setEditUnit] = useState(activeProfile.staffUnit || '');
  const [editBio, setEditBio] = useState(activeProfile.bio || '');
  const [editStatus, setEditStatus] = useState<UserProfile['verificationStatus']>(
    activeProfile.verificationStatus || 'verified'
  );
  const [editIsAdmin, setEditIsAdmin] = useState(Boolean(activeProfile.isAdmin));
  const canAssignClassRep = isDevAccount(currentUser);
  const [editIsClassRep, setEditIsClassRep] = useState(Boolean(activeProfile.isClassRep));
  const [editSaving, setEditSaving] = useState(false);
  const [editMsg, setEditMsg] = useState('');

  // Reset Profil state (dev-01 only, any non-admin claimed/registered user)
  const canResetProfile =
    isAdmin && !isSelf && !isDevProfile && activeProfile.claimStatus !== 'unclaimed';
  const [confirmResetProfile, setConfirmResetProfile] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  // Delete Laman inline confirmation (dev-01 only)
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(null);

  const openAdminEditForm = () => {
    setEditName(activeProfile.displayName || '');
    setEditRole(activeProfile.role === 'admin' ? 'staf' : activeProfile.role || 'mahasiswa');
    setEditIdNum(activeProfile.nimNidn || '');
    setEditProdi(activeProfile.studyProgram || STUDY_PROGRAMS[0]);
    setEditBatch(activeProfile.batchYear || '');
    setEditClassGroup(activeProfile.classGroup || 'A');
    setEditUnit(activeProfile.staffUnit || '');
    setEditBio(activeProfile.bio || '');
    setEditStatus(activeProfile.verificationStatus || 'verified');
    setEditIsAdmin(Boolean(activeProfile.isAdmin));
    setEditIsClassRep(Boolean(activeProfile.isClassRep));
    setEditMsg('');
    setShowAdminEdit(true);
  };

  const handleSaveAdminEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAdminEditTarget) return;
    setEditMsg('');
    const cleanName = editName.trim().slice(0, VALIDATION_LIMITS.displayNameMax);
    const cleanId = editIdNum.trim().slice(0, VALIDATION_LIMITS.nimNidnMax);
    const cleanProdi = editProdi.trim().slice(0, VALIDATION_LIMITS.studyProgramMax);
    const cleanBatch =
      editRole === 'mahasiswa' ? editBatch.trim().slice(0, VALIDATION_LIMITS.batchYearMax) : '';
    const cleanClassGroup = editRole === 'mahasiswa' ? editClassGroup : '';
    const cleanUnit =
      editRole === 'dosen' || editRole === 'staf' ? editUnit.trim().slice(0, 80) : '';
    const cleanBio = editBio.trim().slice(0, VALIDATION_LIMITS.bioMax);

    if (cleanName.length < 2) {
      setEditMsg('Nama lengkap minimal 2 karakter.');
      return;
    }
    if (cleanId.length < 3) {
      setEditMsg('NIM/NUPTK/ID Pegawai minimal 3 karakter.');
      return;
    }
    if (cleanProdi.length < 2) {
      setEditMsg('Pilih program studi atau unit kampus.');
      return;
    }

    setEditSaving(true);
    try {
      const nextIsClassRep = editRole === 'mahasiswa' ? editIsClassRep : false;
      const shouldWriteClassRep = canAssignClassRep && nextIsClassRep !== Boolean(activeProfile.isClassRep);
      const patch: Omit<Partial<UserProfile>, 'updatedAt'> & {
        updatedAt: ReturnType<typeof serverTimestamp>;
      } = {
        displayName: cleanName,
        role: editRole,
        nimNidn: cleanId,
        studyProgram: cleanProdi,
        batchYear: cleanBatch,
        classGroup: cleanClassGroup,
        staffUnit: cleanUnit,
        bio: cleanBio,
        verificationStatus: editStatus,
        ...(activeProfile.claimStatus !== 'unclaimed' ? { isAdmin: editIsAdmin } : {}),
        ...(shouldWriteClassRep ? { isClassRep: nextIsClassRep } : {}),
        updatedAt: serverTimestamp(),
      };

      await updateDoc(doc(db, 'users', activeProfile.uid), patch);
      const localPatch: Partial<UserProfile> = {
        displayName: cleanName,
        role: editRole,
        nimNidn: cleanId,
        studyProgram: cleanProdi,
        batchYear: cleanBatch,
        classGroup: cleanClassGroup,
        staffUnit: cleanUnit,
        bio: cleanBio,
        verificationStatus: editStatus,
        ...(activeProfile.claimStatus !== 'unclaimed' ? { isAdmin: editIsAdmin } : {}),
        ...(shouldWriteClassRep ? { isClassRep: nextIsClassRep } : {}),
      };
      onUserModerated(activeProfile.uid, localPatch);

      if (activeProfile.uid !== currentUser.uid && activeProfile.claimStatus !== 'unclaimed') {
        const statusText = (s: UserProfile['verificationStatus']) =>
          s === 'verified' ? 'Terverifikasi' : s === 'rejected' ? 'Ditolak' : 'Menunggu Verifikasi';
        const idLabel = editRole === 'mahasiswa' ? 'NIM' : 'NUPTK/ID';
        const changes: string[] = [];
        if (editStatus !== activeProfile.verificationStatus) {
          changes.push(`Status berubah menjadi ${statusText(editStatus)}`);
        }
        if (editRole !== activeProfile.role) {
          changes.push(`Peran berubah menjadi ${roleLabel(editRole)}`);
        }
        if (Boolean(editIsAdmin) !== Boolean(activeProfile.isAdmin)) {
          changes.push(editIsAdmin ? 'Akses Admin Panel diaktifkan' : 'Akses Admin Panel dinonaktifkan');
        }
        if (shouldWriteClassRep) {
          changes.push(nextIsClassRep ? 'Ditetapkan sebagai Ketua Tingkat' : 'Status Ketua Tingkat dicabut');
        }
        if (cleanName !== activeProfile.displayName) {
          changes.push(`Nama sekarang ${cleanName}`);
        }
        if (cleanId !== activeProfile.nimNidn) {
          changes.push(`${idLabel} Anda sekarang ${cleanId}`);
        }
        if (cleanProdi !== activeProfile.studyProgram) {
          changes.push(`Prodi/Unit menjadi ${cleanProdi}`);
        }
        if (cleanUnit !== (activeProfile.staffUnit || '')) {
          changes.push(cleanUnit ? `Unit kerja menjadi ${cleanUnit}` : 'Unit kerja dikosongkan');
        }
        if (cleanBatch !== (activeProfile.batchYear || '')) {
          changes.push(cleanBatch ? `Angkatan menjadi ${cleanBatch}` : 'Angkatan dikosongkan');
        }
        if (cleanClassGroup !== (activeProfile.classGroup || '')) {
          changes.push(cleanClassGroup ? `Kelas menjadi ${cleanClassGroup}` : 'Kelas dikosongkan');
        }
        if (cleanBio !== (activeProfile.bio || '')) {
          changes.push('Bio profil diperbarui');
        }
        if (changes.length > 0) {
          const title =
            changes.length === 1
              ? changes[0]
              : 'Data akun Anda diperbarui oleh admin';
          dispatchNotifications({
            recipientIds: [activeProfile.uid],
            sender: currentUser,
            type: 'system',
            title,
            body: changes.join(' · '),
            targetType: 'profile',
            targetId: activeProfile.uid,
          }).catch(() => {});
        }
      }

      setEditMsg('Perubahan profil berhasil disimpan.');
      setTimeout(() => {
        setShowAdminEdit(false);
        setEditMsg('');
      }, 900);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${activeProfile.uid}`);
    } finally {
      setEditSaving(false);
    }
  };

  // Admin: pre-create Dosen / Tendik profile form
  const [showPreCreate, setShowPreCreate] = useState(false);
  const [preName, setPreName] = useState('');
  const [preRole, setPreRole] = useState<'dosen' | 'staf'>('dosen');
  const [preProdi, setPreProdi] = useState<string>(STUDY_PROGRAMS[0]);
  const [preUnit, setPreUnit] = useState('');
  const [preIdNum, setPreIdNum] = useState('');
  const [preBio, setPreBio] = useState('');
  const [prePhoto, setPrePhoto] = useState('');
  const [preSaving, setPreSaving] = useState(false);
  const [preMsg, setPreMsg] = useState('');
  const preFileRef = useRef<HTMLInputElement | null>(null);

  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoMsg, setDemoMsg] = useState('');
  const [presetBusy, setPresetBusy] = useState(false);
  const [presetMsg, setPresetMsg] = useState('');
  const [confirmDeleteUnclaimed, setConfirmDeleteUnclaimed] = useState(false);

  const hasLoadedDemo = useMemo(
    () =>
      posts.some((p) => p.id.startsWith('demo_')) ||
      allUsers.some((u) => u.uid.startsWith('demo_')) ||
      allPages.some((pg) => pg.id.startsWith('demo_')),
    [posts, allUsers, allPages]
  );

  const handleSeedDemo = async () => {
    setDemoBusy(true);
    setDemoMsg('');
    try {
      const res = await seedDemoData(currentUser.uid);
      await onReloadData();
      setDemoMsg(
        res === 'seeded'
          ? 'Berhasil memuat 4 akun bot, 3 Laman, 5 kiriman, dan contoh komentar berbalas.'
          : 'Data demo sudah tersedia di database.'
      );
    } finally {
      setDemoBusy(false);
    }
  };

  const handleClearDemo = async () => {
    setDemoBusy(true);
    setDemoMsg('');
    try {
      await clearDemoData();
      await onReloadData();
      setDemoMsg('Seluruh data demo berhasil dibersihkan.');
    } finally {
      setDemoBusy(false);
    }
  };

  const targetPosts = useMemo(
    () => posts.filter((p) => p.authorId === activeProfile.uid),
    [posts, activeProfile.uid]
  );

  const targetLikesTotal = useMemo(
    () => targetPosts.reduce((sum, p) => sum + (p.likeCount || 0), 0),
    [targetPosts]
  );

  const savedPosts = useMemo(
    () => posts.filter((p) => bookmarkedPostIds.has(p.id)),
    [posts, bookmarkedPostIds]
  );

  const verifiedDirectory = useMemo(
    () => allUsers.filter((u) => u.verificationStatus === 'verified'),
    [allUsers]
  );

  const pendingUsers = useMemo(
    () => allUsers.filter((u) => u.verificationStatus === 'pending'),
    [allUsers]
  );

  const unclaimedStaff = useMemo(
    () => allUsers.filter((u) => u.claimStatus === 'unclaimed'),
    [allUsers]
  );

  const [bulkLectBusy, setBulkLectBusy] = useState(false);
  const [bulkLectMsg, setBulkLectMsg] = useState('');
  const [unclaimedQuery, setUnclaimedQuery] = useState('');

  // Single-use invite links state (dev-01 only)
  const [invites, setInvites] = useState<ProfileInvite[]>([]);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const [inviteBanner, setInviteBanner] = useState<{ presetId: string; name: string; url: string; token: string } | null>(null);
  const [inviteCopiedToken, setInviteCopiedToken] = useState<string | null>(null);
  const [inviteMsg, setInviteMsg] = useState('');
  const [pendingEmails, setPendingEmails] = useState<Record<string, string>>({});
  const invitesLoadedRef = useRef(false);
  const checkedPendingEmailIdsRef = useRef<Set<string>>(new Set());

  React.useEffect(() => {
    if (!isAdmin || section !== 'admin') return;
    if (invitesLoadedRef.current) return;
    invitesLoadedRef.current = true;
    let active = true;
    const loadInvites = async () => {
      try {
        const snap = await getDocs(query(collection(db, 'profile_invites'), limit(200)));
        if (!active) return;
        setInvites(snap.docs.map((d) => d.data() as ProfileInvite));
      } catch {
        invitesLoadedRef.current = false;
      }
    };
    loadInvites();
    return () => {
      active = false;
    };
  }, [isAdmin, section]);

  React.useEffect(() => {
    if (!isAdmin || section !== 'admin') return;
    const missing = allUsers
      .filter(
        (u) =>
          u.verificationStatus === 'pending' &&
          !checkedPendingEmailIdsRef.current.has(u.uid)
      )
      .slice(0, 30);
    if (missing.length === 0) return;
    missing.forEach((u) => checkedPendingEmailIdsRef.current.add(u.uid));
    let active = true;
    const loadEmails = async () => {
      const results = await Promise.all(
        missing.map(async (u) => {
          try {
            const snap = await getDoc(doc(db, 'users_private', u.uid));
            if (!snap.exists()) return null;
            const email = (snap.data() as { email?: string }).email;
            return email ? ([u.uid, email] as const) : null;
          } catch {
            return null;
          }
        })
      );
      if (!active) return;
      setPendingEmails((prev) => {
        const next = { ...prev };
        results.forEach((pair) => {
          if (pair) next[pair[0]] = pair[1];
        });
        return next;
      });
    };
    void loadEmails();
    return () => {
      active = false;
    };
  }, [isAdmin, section, allUsers]);

  const activeInviteByPreset = useMemo(() => {
    const map = new Map<string, ProfileInvite>();
    for (const inv of invites) {
      if (inv.status === 'active') map.set(inv.presetId, inv);
    }
    return map;
  }, [invites]);

  const usedInviteByPreset = useMemo(() => {
    const map = new Map<string, ProfileInvite>();
    for (const inv of invites) {
      if (inv.status === 'used') map.set(inv.presetId, inv);
    }
    return map;
  }, [invites]);

  const buildInviteUrl = (token: string) =>
    `${window.location.origin}/?invite=${encodeURIComponent(token)}`;

  const copyTextSafe = async (text: string, token: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setInviteCopiedToken(token);
      setTimeout(() => setInviteCopiedToken((cur) => (cur === token ? null : cur)), 1800);
    } catch {
      setInviteMsg('Tautan siap disalin secara manual dari kotak di atas.');
    }
  };

  const handleGenerateInvite = async (preset: UserProfile) => {
    if (!isAdmin) return;
    const isUnclaimedStaff =
      preset.claimStatus === 'unclaimed' && (preset.role === 'dosen' || preset.role === 'staf');
    const isPendingStudent =
      preset.role === 'mahasiswa' && preset.verificationStatus === 'pending';
    if (!isUnclaimedStaff && !isPendingStudent) return;
    setInviteBusyId(preset.uid);
    setInviteMsg('');
    try {
      const existingActive = activeInviteByPreset.get(preset.uid);
      if (existingActive) {
        const url = buildInviteUrl(existingActive.token);
        setInviteBanner({ presetId: preset.uid, name: preset.displayName, url, token: existingActive.token });
        await copyTextSafe(url, existingActive.token);
        setInviteMsg(`Tautan undangan aktif untuk ${preset.displayName} disalin.`);
        return;
      }

      const token = makeInviteToken();
      const data = {
        token,
        presetId: preset.uid,
        targetName: preset.displayName.slice(0, 80),
        targetRole: preset.role as ProfileInvite['targetRole'],
        targetStudyProgram: (preset.studyProgram || '').slice(0, 100),
        targetStaffUnit: (preset.staffUnit || '').slice(0, 80),
        status: 'active' as const,
        createdBy: currentUser.uid,
        usedBy: '',
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'profile_invites', token), data);
      const localInvite: ProfileInvite = { ...data, createdAt: null };
      setInvites((prev) => [localInvite, ...prev]);
      const url = buildInviteUrl(token);
      setInviteBanner({ presetId: preset.uid, name: preset.displayName, url, token });
      await copyTextSafe(url, token);
      setInviteMsg(`Link undangan sekali pakai untuk ${preset.displayName} berhasil dibuat & disalin.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'profile_invites');
    } finally {
      setInviteBusyId(null);
    }
  };

  const handleRevokeInvite = async (inv: ProfileInvite) => {
    if (!isAdmin) return;
    setInviteBusyId(inv.presetId);
    setInviteMsg('');
    try {
      await updateDoc(doc(db, 'profile_invites', inv.token), {
        status: 'revoked',
      });
      setInvites((prev) => prev.map((x) => (x.token === inv.token ? { ...x, status: 'revoked' } : x)));
      setInviteBanner((cur) => (cur && cur.token === inv.token ? null : cur));
      setInviteMsg(`Tautan undangan untuk ${inv.targetName} telah dicabut.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `profile_invites/${inv.token}`);
    } finally {
      setInviteBusyId(null);
    }
  };

  const missingLecturerPresets = useMemo(() => {
    const existingUids = new Set(allUsers.map((u) => u.uid));
    const existingNames = new Set(
      allUsers.map((u) => u.displayName.trim().toLowerCase())
    );
    const existingIds = new Set(
      allUsers.map((u) => (u.nimNidn || '').trim()).filter((x) => x.length >= 3)
    );
    return DEFAULT_USY_LECTURERS.filter(
      (p) =>
        !existingUids.has(p.id) &&
        !existingNames.has(p.displayName.trim().toLowerCase()) &&
        !existingIds.has(p.nimNidn.trim())
    );
  }, [allUsers]);

  const filteredUnclaimedStaff = useMemo(() => {
    const q = unclaimedQuery.trim().toLowerCase();
    if (!q) return unclaimedStaff;
    return unclaimedStaff.filter((u) =>
      `${u.displayName} ${u.studyProgram} ${u.staffUnit || ''} ${u.nimNidn}`
        .toLowerCase()
        .includes(q)
    );
  }, [unclaimedStaff, unclaimedQuery]);

  const handleImportDefaultLecturers = async () => {
    if (missingLecturerPresets.length === 0) {
      setBulkLectMsg(
        `Seluruh ${DEFAULT_USY_LECTURERS.length} profil dosen USY sudah tersedia.`
      );
      return;
    }
    setBulkLectBusy(true);
    setBulkLectMsg('');
    try {
      const batch = writeBatch(db);
      const created: UserProfile[] = [];
      for (const preset of missingLecturerPresets) {
        const data = {
          uid: preset.id,
          displayName: preset.displayName.slice(0, VALIDATION_LIMITS.displayNameMax),
          role: 'dosen' as const,
          faculty: '',
          studyProgram: preset.studyProgram.slice(0, VALIDATION_LIMITS.studyProgramMax),
          staffUnit: preset.staffUnit.slice(0, 80),
          nimNidn: preset.nimNidn.slice(0, VALIDATION_LIMITS.nimNidnMax),
          batchYear: '',
          bio: '',
          photoUrl: preset.photoUrl ? sanitizeAvatarUrl(preset.photoUrl) : '',
          verificationStatus: 'verified' as const,
          claimStatus: 'unclaimed' as const,
          verifiedBy: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(doc(db, 'users', preset.id), data);
        created.push({
          ...data,
          createdAt: null,
          updatedAt: null,
        });
      }
      await batch.commit();
      created.forEach((u) => onUserCreated(u));
      setBulkLectMsg(
        `Berhasil menambahkan ${created.length} profil dosen USY siap diklaim (tanpa email/telepon/alamat/NPWP).`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'users');
    } finally {
      setBulkLectBusy(false);
    }
  };

  const pendingPages = useMemo(
    () => allPages.filter((p) => p.status === 'pending'),
    [allPages]
  );

  const approvedPagesList = useMemo(
    () => allPages.filter((p) => p.status === 'approved'),
    [allPages]
  );

  const missingPresets = useMemo(() => {
    const existingHandles = new Set(allPages.map((p) => p.handle));
    const existingIds = new Set(allPages.map((p) => p.id));
    return DEFAULT_OFFICIAL_PAGES.filter(
      (preset) => !existingIds.has(preset.id) && !existingHandles.has(preset.handle)
    );
  }, [allPages]);

  const handleCreateDefaultPages = async () => {
    if (missingPresets.length === 0) {
      setPresetMsg(`Seluruh ${DEFAULT_OFFICIAL_PAGES.length} Laman resmi default sudah tersedia.`);
      return;
    }
    setPresetBusy(true);
    setPresetMsg('');
    try {
      const batch = writeBatch(db);
      const created: CampusPage[] = [];
      for (const preset of missingPresets) {
        const data = {
          name: preset.name,
          handle: preset.handle,
          category: preset.category,
          description: preset.description,
          creatorId: currentUser.uid,
          creatorName: currentUser.displayName,
          status: 'approved' as const,
          isOfficial: preset.isOfficial,
          managersOnly: Boolean(preset.managersOnly),
          photoUrl: '',
          followerCount: 0,
          postCount: 0,
          accent: preset.accent,
          managerIds: [] as string[],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(doc(db, 'pages', preset.id), data);
        created.push({
          id: preset.id,
          ...data,
          createdAt: null,
          updatedAt: null,
        });
      }
      await batch.commit();
      created.forEach((pg) => onPageCreated(pg));
      setPresetMsg(
        `Berhasil membuat ${created.length} Laman resmi (Rektorat, Lembaga, dan Prodi). Klik "Atur" untuk menyerahkan ke pengelolanya.`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'pages');
    } finally {
      setPresetBusy(false);
    }
  };

  const openReports = useMemo(
    () => reports.filter((r) => r.status === 'open'),
    [reports]
  );

  const saveAvatarToProfile = async (nextPhotoUrl: string) => {
    setPhotoBusy(true);
    setPhotoMsg('');
    try {
      const prevPhotoUrl = activeProfile.photoUrl || '';
      if (prevPhotoUrl !== nextPhotoUrl && isCloudinaryAssetUrl(prevPhotoUrl)) {
        await deleteCloudinaryAsset({
          imageUrl: prevPhotoUrl,
          kind: 'avatar',
          targetId: activeProfile.uid,
        });
      }
      await updateDoc(doc(db, 'users', activeProfile.uid), {
        photoUrl: nextPhotoUrl,
        updatedAt: serverTimestamp(),
      });
      if (isSelf) {
        onProfileUpdated({ photoUrl: nextPhotoUrl });
      }
      onUserModerated(activeProfile.uid, { photoUrl: nextPhotoUrl });
      setPhotoLinkDraft('');
      setPhotoMsg(nextPhotoUrl ? 'Foto profil berhasil diperbarui.' : 'Foto profil dihapus.');
      setTimeout(() => {
        setShowPhotoEditor(false);
        setPhotoMsg('');
      }, 900);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${activeProfile.uid}`);
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoMsg('');
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setCropState({ mode: 'avatar', src: dataUrl });
    } catch (err) {
      setPhotoMsg(err instanceof Error ? err.message : 'Gagal membaca foto.');
    }
  };

  const handleSavePhotoLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeAvatarUrl(photoLinkDraft);
    if (!clean) {
      setPhotoMsg('Tautan foto harus diawali https:// atau http://');
      return;
    }
    await saveAvatarToProfile(clean);
  };

  const saveBannerToProfile = async (nextBannerUrl: string) => {
    if (!canEditProfileBanner) return;
    setProfileBannerBusy(true);
    setProfileBannerMsg('');
    try {
      const prevBannerUrl = activeProfile.bannerUrl || '';
      if (prevBannerUrl !== nextBannerUrl && isCloudinaryAssetUrl(prevBannerUrl)) {
        await deleteCloudinaryAsset({
          imageUrl: prevBannerUrl,
          kind: 'banner',
          targetId: activeProfile.uid,
        });
      }
      await updateDoc(doc(db, 'users', activeProfile.uid), {
        bannerUrl: nextBannerUrl,
        updatedAt: serverTimestamp(),
      });
      if (isSelf) onProfileUpdated({ bannerUrl: nextBannerUrl });
      onUserModerated(activeProfile.uid, { bannerUrl: nextBannerUrl });
      setProfileBannerLinkDraft('');
      setProfileBannerMsg(nextBannerUrl ? 'Banner profil berhasil diperbarui.' : 'Banner profil dihapus.');
      setTimeout(() => {
        setShowProfileBannerEditor(false);
        setProfileBannerMsg('');
      }, 900);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${activeProfile.uid}`);
    } finally {
      setProfileBannerBusy(false);
    }
  };

  const handleProfileBannerFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileBannerMsg('');
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setCropState({ mode: 'banner', src: dataUrl });
    } catch (err) {
      setProfileBannerMsg(err instanceof Error ? err.message : 'Gagal membaca gambar banner.');
    }
  };

  const handleSaveProfileBannerLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeBannerUrl(profileBannerLinkDraft);
    if (!clean) {
      setProfileBannerMsg('Tautan banner harus diawali https:// atau http://');
      return;
    }
    await saveBannerToProfile(clean);
  };

  const handleSaveBio = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = bioDraft.trim().slice(0, VALIDATION_LIMITS.bioMax);
    setSavingBio(true);
    try {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        bio: clean,
        updatedAt: serverTimestamp(),
      });
      onProfileUpdated({ bio: clean });
      onUserModerated(currentUser.uid, { bio: clean });
      setEditingBio(false);
      setShowPhotoEditor(false);
      setShowProfileBannerEditor(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${currentUser.uid}`);
    } finally {
      setSavingBio(false);
    }
  };

  const handleSaveStudentClassGroup = async (nextClass: string) => {
    if (!isSelf || currentUser.role !== 'mahasiswa') return;
    setSavingClassGroup(true);
    try {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        classGroup: nextClass,
        updatedAt: serverTimestamp(),
      });
      onProfileUpdated({ classGroup: nextClass });
      onUserModerated(currentUser.uid, { classGroup: nextClass });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${currentUser.uid}`);
    } finally {
      setSavingClassGroup(false);
    }
  };

  const handleBannerFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUpdateHeroBanner) return;
    setBannerMsg('');
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setCropState({ mode: 'hero', src: dataUrl });
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Gagal membaca gambar banner.');
    }
  };

  const handleCropConfirm = async (croppedDataUrl: string) => {
    const target = cropState?.mode;
    setCropState(null);
    if (!target) return;
    if (target === 'avatar') {
      await saveAvatarToProfile(croppedDataUrl);
    } else if (target === 'banner') {
      await saveBannerToProfile(croppedDataUrl);
    } else if (target === 'hero' && onUpdateHeroBanner) {
      setBannerBusy(true);
      setBannerMsg('');
      try {
        await onUpdateHeroBanner(croppedDataUrl);
        setBannerUrlDraft('');
        setBannerMsg('Gambar utama Baruga berhasil diperbarui.');
      } catch {
        setBannerMsg('Gagal menyimpan gambar banner.');
      } finally {
        setBannerBusy(false);
      }
    }
  };

  const handleSaveBannerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateHeroBanner) return;
    const clean = sanitizeBannerUrl(bannerUrlDraft);
    if (!clean) {
      setBannerMsg('Tautan gambar harus diawali https:// atau http://');
      return;
    }
    setBannerBusy(true);
    setBannerMsg('');
    try {
      await onUpdateHeroBanner(clean);
      setBannerUrlDraft('');
      setBannerMsg('Gambar utama Baruga berhasil diperbarui.');
    } catch {
      setBannerMsg('Gagal menyimpan tautan banner.');
    } finally {
      setBannerBusy(false);
    }
  };

  const handleResetBanner = async () => {
    if (!onUpdateHeroBanner) return;
    setBannerBusy(true);
    setBannerMsg('');
    try {
      await onUpdateHeroBanner('');
      setBannerMsg('Gambar utama dikembalikan ke foto kampus bawaan.');
    } catch {
      setBannerMsg('Gagal mengembalikan gambar banner.');
    } finally {
      setBannerBusy(false);
    }
  };

  const handleResetUserProfile = async () => {
    if (!canResetProfile) return;
    setResetBusy(true);
    try {
      await deleteDoc(doc(db, 'users', activeProfile.uid));

      if (activeProfile.role === 'mahasiswa' && activeProfile.nimNidn) {
        const nimKey = makeNimRegistryKey(activeProfile.nimNidn);
        if (nimKey) {
          await deleteDoc(doc(db, 'nim_registry', nimKey)).catch(() => {});
        }
        onUserReset(activeProfile.uid);
      } else if (activeProfile.role === 'dosen' || activeProfile.role === 'staf') {
        const restoredId = makeSafeId('pre');
        const restoredData = {
          uid: restoredId,
          displayName: activeProfile.displayName,
          role: activeProfile.role,
          faculty: '',
          studyProgram: activeProfile.studyProgram || STUDY_PROGRAMS[0],
          staffUnit: activeProfile.staffUnit || '',
          isAdmin: false,
          nimNidn: activeProfile.nimNidn || '',
          batchYear: '',
          classGroup: '',
          bio: activeProfile.bio || '',
          photoUrl: activeProfile.photoUrl || '',
          verificationStatus: 'verified' as const,
          claimStatus: 'unclaimed' as const,
          verifiedBy: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'users', restoredId), restoredData);
        onUserReset(activeProfile.uid, {
          ...restoredData,
          createdAt: null,
          updatedAt: null,
        });
      } else {
        onUserReset(activeProfile.uid);
      }

      dispatchNotifications({
        recipientIds: [activeProfile.uid],
        sender: currentUser,
        type: 'system',
        title: 'Profil Anda baru saja direset',
        body: 'Data profil sebelumnya telah direset oleh admin. Silakan daftar ulang atau klaim kembali profil Anda saat masuk.',
        targetType: 'profile',
        targetId: activeProfile.uid,
      }).catch(() => {});

      setConfirmResetProfile(false);
      if (onBackFromMember) onBackFromMember();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${activeProfile.uid}`);
    } finally {
      setResetBusy(false);
    }
  };

  const handleAdminDeletePage = async (pageId: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'pages', pageId));
      onPageDeleted(pageId);
      setConfirmDeletePageId(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `pages/${pageId}`);
    }
  };

  const handlePreCreateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressAvatarFile(file);
      setPrePhoto(compressed);
      setPreMsg('');
    } catch (err) {
      setPreMsg(err instanceof Error ? err.message : 'Gagal memproses foto.');
    }
  };

  const handlePreCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setPreMsg('');
    const cleanName = preName.trim().slice(0, VALIDATION_LIMITS.displayNameMax);
    const cleanId = preIdNum.trim().slice(0, VALIDATION_LIMITS.nimNidnMax);
    const cleanProdi = preProdi.trim().slice(0, VALIDATION_LIMITS.studyProgramMax);
    const cleanUnit = preUnit.trim().slice(0, 80);
    const cleanBio = preBio.trim().slice(0, VALIDATION_LIMITS.bioMax);

    if (cleanName.length < 2 || cleanId.length < 3 || cleanProdi.length < 2) {
      setPreMsg('Isi nama lengkap, NUPTK/ID Pegawai, dan program studi/unit.');
      return;
    }

    setPreSaving(true);
    try {
      const preUid = makeSafeId('pre');
      const newData = {
        uid: preUid,
        displayName: cleanName,
        role: preRole,
        faculty: '',
        studyProgram: cleanProdi,
        staffUnit: preRole === 'staf' ? cleanUnit || 'Staf / Tendik' : cleanUnit,
        isAdmin: false,
        nimNidn: cleanId,
        batchYear: '',
        bio: cleanBio,
        photoUrl: prePhoto || '',
        verificationStatus: 'verified' as const,
        claimStatus: 'unclaimed' as const,
        verifiedBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users', preUid), newData);
      onUserCreated({
        ...newData,
        createdAt: null,
        updatedAt: null,
      });
      setPreName('');
      setPreIdNum('');
      setPreUnit('');
      setPreBio('');
      setPrePhoto('');
      setShowPreCreate(false);
      setPreMsg(`Profil ${cleanName} berhasil dibuat dan siap diklaim saat login.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'users');
    } finally {
      setPreSaving(false);
    }
  };

  const handleVerifyUser = async (user: UserProfile, status: 'verified' | 'rejected') => {
    try {
      const hadPreClaim =
        (user.role === 'dosen' || user.role === 'staf') &&
        Boolean(user.claimedProfileId && user.claimedProfileId.startsWith('pre_'));

      let claimSource = user.claimedProfileId
        ? allUsers.find((u) => u.uid === user.claimedProfileId && u.claimStatus === 'unclaimed') || null
        : null;

      if (status === 'verified' && !claimSource && hadPreClaim && user.claimedProfileId) {
        try {
          const sourceSnap = await getDoc(doc(db, 'users', user.claimedProfileId));
          if (sourceSnap.exists()) {
            const sourceData = sourceSnap.data() as UserProfile;
            if (sourceData.claimStatus === 'unclaimed') {
              claimSource = sourceData;
            }
          }
        } catch {
          // fall through to standard verify update if preset already deleted or unreadable
        }
      }

      if (status === 'verified' && claimSource) {
        const batch = writeBatch(db);
        const mergedPatch = {
          displayName: claimSource.displayName || user.displayName,
          role: claimSource.role === 'dosen' || claimSource.role === 'staf' ? claimSource.role : user.role,
          studyProgram: claimSource.studyProgram || user.studyProgram,
          staffUnit: claimSource.staffUnit || user.staffUnit || '',
          nimNidn: claimSource.nimNidn || user.nimNidn,
          bio: user.bio || claimSource.bio || '',
          photoUrl: user.photoUrl || claimSource.photoUrl || '',
          verificationStatus: 'verified' as const,
          claimStatus: 'claimed' as const,
          claimedProfileId: '',
          verifiedBy: currentUser.uid,
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        };
        batch.update(doc(db, 'users', user.uid), mergedPatch);
        batch.delete(doc(db, 'users', claimSource.uid));
        await batch.commit();

        onUserModerated(user.uid, {
          ...mergedPatch,
          updatedAt: null,
        });
        onUserDeleted(claimSource.uid);
        dispatchNotifications({
          recipientIds: [user.uid],
          sender: currentUser,
          type: 'system',
          title: 'Akun Anda telah terverifikasi & terhubung',
          body: `Klaim profil ${mergedPatch.displayName} disetujui. Selamat datang di Baruga USY.`,
          targetType: 'profile',
          targetId: user.uid,
        }).catch(() => {});
        return;
      }

      const patch = {
        verificationStatus: status,
        verifiedBy: currentUser.uid,
        rejectionReason: status === 'rejected' ? 'Data belum sesuai Pangkalan Data USY.' : '',
        ...(status === 'verified' && hadPreClaim
          ? { claimStatus: 'claimed' as const, claimedProfileId: '' }
          : {}),
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, 'users', user.uid), patch);
      onUserModerated(user.uid, {
        verificationStatus: status,
        verifiedBy: currentUser.uid,
        rejectionReason: patch.rejectionReason,
        ...(status === 'verified' && hadPreClaim
          ? { claimStatus: 'claimed' as const, claimedProfileId: '' }
          : {}),
      });
      dispatchNotifications({
        recipientIds: [user.uid],
        sender: currentUser,
        type: 'system',
        title:
          status === 'verified'
            ? 'Status akun Anda berubah menjadi Terverifikasi'
            : 'Status akun Anda berubah menjadi Ditolak',
        body:
          status === 'verified'
            ? 'Sekarang Anda dapat menggunakan seluruh fitur Baruga USY.'
            : patch.rejectionReason,
        targetType: 'profile',
        targetId: user.uid,
      }).catch(() => {});
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const handleDeleteUnclaimed = async (uid: string) => {
    try {
      await deleteDoc(doc(db, 'users', uid));
      onUserDeleted(uid);
      setConfirmDeleteUnclaimed(false);
      if (!isSelf && activeProfile.uid === uid && onBackFromMember) {
        onBackFromMember();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
    }
  };

  const handleModeratePage = async (page: CampusPage, status: 'approved' | 'rejected', makeOfficial = false) => {
    try {
      const rejectionReason = status === 'rejected' ? 'Pengajuan belum memenuhi ketentuan.' : '';
      await updateDoc(doc(db, 'pages', page.id), {
        status,
        isOfficial: makeOfficial ? true : page.isOfficial,
        rejectionReason,
        updatedAt: serverTimestamp(),
      });
      onPageModerated(page.id, {
        status,
        isOfficial: makeOfficial ? true : page.isOfficial,
      });
      if (page.creatorId && page.creatorId !== currentUser.uid) {
        dispatchNotifications({
          recipientIds: [page.creatorId],
          sender: currentUser,
          type: 'system',
          title:
            status === 'approved'
              ? `Pengajuan Laman ${page.name} disetujui`
              : `Pengajuan Laman ${page.name} ditolak`,
          body:
            status === 'approved'
              ? `Laman ${page.name} sudah aktif${makeOfficial ? ' sebagai Laman resmi' : ''}. Menunggu penunjukan pengelola bila belum ditetapkan.`
              : rejectionReason,
          targetType: 'page',
          targetId: page.id,
        }).catch(() => {});
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `pages/${page.id}`);
    }
  };

  const handleResolveReport = async (rep: ReportItem, status: 'resolved' | 'dismissed', removeTarget = false) => {
    try {
      if (removeTarget && rep.targetType === 'post') {
        const targetPost = posts.find((p) => p.id === rep.targetId);
        if (targetPost?.imageUrl && isCloudinaryAssetUrl(targetPost.imageUrl)) {
          await deleteCloudinaryAsset({
            imageUrl: targetPost.imageUrl,
            kind: 'post',
            targetId: rep.targetId,
          });
        }
        await deleteDoc(doc(db, 'posts', rep.targetId));
        onPostDeleted(rep.targetId);
      }
      await updateDoc(doc(db, 'reports', rep.id), {
        status,
        adminNote: removeTarget ? 'Konten dihapus oleh Admin.' : status === 'dismissed' ? 'Laporan diabaikan.' : 'Ditindaklanjuti.',
        updatedAt: serverTimestamp(),
      });
      onReportModerated(rep.id, { status });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reports/${rep.id}`);
    }
  };

  return (
    <div className="space-y-4">
      {adminOnly && isAdmin && (
        <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-pdti-gradient text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold tracking-tight">Admin Panel</h1>
              <p className="text-xs text-[#585E75] dark:text-[#9AA1BA]">
                Pusat kendali Baruga USY, verifikasi akun, undangan dosen &amp; tendik, Laman, dan laporan.
              </p>
            </div>
          </div>
          {pendingUsers.length + pendingPages.length + openReports.length > 0 && (
            <div className="text-xs font-semibold text-[#A8207A] dark:text-[#F4A6D6] bg-[#FDF0F8] dark:bg-[#C62C90]/15 px-3 py-1.5 rounded-xl tabular-nums shrink-0">
              {pendingUsers.length + pendingPages.length + openReports.length} menunggu tinjauan
            </div>
          )}
        </div>
      )}

      {/* Clean back button when inspecting another civitas' profile */}
      {!adminOnly && !isSelf && onBackFromMember && (
        <button
          type="button"
          onClick={onBackFromMember}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#585E75] dark:text-[#A4AAC2] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali
        </button>
      )}

      {/* Unified Full-Page Profile Card (hidden inside dedicated Admin Panel) */}
      {!adminOnly && (
      <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl overflow-hidden">
        {canShowProfileBanner && activeProfile.bannerUrl ? (
          <div className="relative h-36 sm:h-48 bg-pdti-gradient overflow-hidden">
            <img
              src={activeProfile.bannerUrl}
              alt={`Banner profil ${displayName}`}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-black/15 pointer-events-none" />
            {canEditProfileBanner && isProfileEditMode && (
              <button
                type="button"
                onClick={() => setShowProfileBannerEditor((v) => !v)}
                title="Ubah banner profil"
                aria-label="Ubah banner profil"
                className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/55 hover:bg-black/70 text-white text-xs font-semibold backdrop-blur-sm cursor-pointer transition-colors"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Banner
              </button>
            )}
          </div>
        ) : (
          <div className="relative h-24 bg-pdti-gradient">
            {canEditProfileBanner && isProfileEditMode && (
              <button
                type="button"
                onClick={() => setShowProfileBannerEditor((v) => !v)}
                title="Ubah banner profil"
                aria-label="Ubah banner profil"
                className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/35 hover:bg-black/50 text-white text-xs font-semibold backdrop-blur-sm cursor-pointer transition-colors"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Banner
              </button>
            )}
          </div>
        )}
        <div className="px-5 pb-5">
          <div className="flex flex-wrap items-end justify-between gap-3 -mt-10 relative z-10 mb-3">
            <div className="relative shrink-0">
              <div className="w-20 h-20 rounded-full ring-4 ring-white dark:ring-[#151824] overflow-hidden bg-white dark:bg-[#151824]">
                <UserAvatar
                  name={displayName}
                  role={activeProfile.role}
                  photoUrl={activeProfile.photoUrl}
                  className="w-full h-full"
                  textClassName="text-2xl"
                />
              </div>
              {canEditPhoto && isProfileEditMode && (
                <button
                  type="button"
                  onClick={() => setShowPhotoEditor((v) => !v)}
                  title="Ubah foto profil"
                  aria-label="Ubah foto profil"
                  className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#3E4095] dark:bg-[#673A94] text-white ring-2 ring-white dark:ring-[#151824] flex items-center justify-center hover:opacity-95 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 sm:pt-0">
              {isSelf ? null : (
                <>
                  {canAdminEditTarget && (
                    <button
                      type="button"
                      onClick={() => {
                        if (showAdminEdit) {
                          setShowAdminEdit(false);
                          setShowPhotoEditor(false);
                          setShowProfileBannerEditor(false);
                        } else {
                          openAdminEditForm();
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-[#3E4095] dark:text-[#D5B8FF] hover:bg-[#3E4095]/5 dark:hover:bg-[#673A94]/20 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {showAdminEdit ? 'Tutup Edit' : 'Edit Profil'}
                    </button>
                  )}
                  {canResetProfile && !confirmResetProfile && (
                    <button
                      type="button"
                      onClick={() => setConfirmResetProfile(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-[#C62C90] dark:text-[#F095CE] hover:bg-[#C62C90]/10 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Profil
                    </button>
                  )}
                  {isAdmin && activeProfile.claimStatus === 'unclaimed' && !confirmDeleteUnclaimed && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteUnclaimed(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-[#C62C90] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus
                    </button>
                  )}
                  {activeProfile.claimStatus !== 'unclaimed' && !activeProfile.uid.startsWith('pre_') && (
                    <button
                      type="button"
                      onClick={() => onStartDm(activeProfile.uid, displayName)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold hover:opacity-95 cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Kirim Pesan
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {confirmResetProfile && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#FDF0F8] dark:bg-[#C62C90]/15 border border-[#C62C90]/25 text-xs">
              <span className="font-medium text-[#8C1D64] dark:text-[#F4A6D6]">
                Reset profil <strong>{displayName}</strong>? Akun harus mendaftar atau mengklaim ulang dari awal.
                {activeProfile.role === 'dosen' || activeProfile.role === 'staf'
                  ? ' Data profil akan dikembalikan ke daftar siap diklaim.'
                  : ' Kunci NIM mahasiswa ini akan dibuka kembali.'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={() => setConfirmResetProfile(false)}
                  className="px-2.5 py-1 rounded-lg font-medium cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={handleResetUserProfile}
                  className="px-2.5 py-1 rounded-lg bg-[#C62C90] text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {resetBusy ? 'Mereset...' : 'Ya, Reset'}
                </button>
              </div>
            </div>
          )}

          {confirmDeleteUnclaimed && (
            <div className="mb-3 flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#FDF0F8] dark:bg-[#C62C90]/15 border border-[#C62C90]/25 text-xs">
              <span className="font-medium text-[#8C1D64] dark:text-[#F4A6D6]">
                Hapus profil yang belum diklaim ini?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteUnclaimed(false)}
                  className="px-2.5 py-1 rounded-lg font-medium cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteUnclaimed(activeProfile.uid)}
                  className="px-2.5 py-1 rounded-lg bg-[#C62C90] text-white font-semibold cursor-pointer"
                >
                  Ya, Hapus
                </button>
              </div>
            </div>
          )}

          {/* Profile Picture Editor (free client-side compressed upload OR external URL) */}
          {canEditPhoto && isProfileEditMode && showPhotoEditor && (
            <div className="mb-4 p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Ubah Foto Profil</span>
                <button
                  type="button"
                  onClick={() => setShowPhotoEditor(false)}
                  className="p-1 text-[#69708A] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={photoBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {photoBusy ? 'Memproses...' : 'Pilih dari Galeri'}
                </button>
                {activeProfile.photoUrl && (
                  <button
                    type="button"
                    disabled={photoBusy}
                    onClick={() => saveAvatarToProfile('')}
                    className="px-3 py-2 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#C62C90] disabled:opacity-50 cursor-pointer"
                  >
                    Hapus Foto
                  </button>
                )}
              </div>
              <form onSubmit={handleSavePhotoLink} className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Link2 className="w-3.5 h-3.5 text-[#69708A] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={photoLinkDraft}
                    onChange={(e) => setPhotoLinkDraft(e.target.value)}
                    placeholder="Atau tempel tautan foto https://..."
                    className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={photoBusy || !photoLinkDraft.trim()}
                  className="px-3 py-2 rounded-lg bg-[#3E4095] dark:bg-[#673A94] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                >
                  Simpan
                </button>
              </form>
              <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                Foto dari galeri otomatis dipotong persegi dan dikompresi ringan di perangkat Anda (gratis, tanpa penyimpanan berbayar).
              </p>
              {photoMsg && (
                <div className="text-xs font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                  {photoMsg}
                </div>
              )}
            </div>
          )}

          {/* Collapsible Profile Banner editor (dosen, mahasiswa, tendik) */}
          {canEditProfileBanner && isProfileEditMode && showProfileBannerEditor && (
            <div className="mb-4 p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Ubah Banner Profil</span>
                <button
                  type="button"
                  onClick={() => setShowProfileBannerEditor(false)}
                  className="p-1 text-[#69708A] cursor-pointer"
                  aria-label="Tutup editor banner"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={profileBannerFileRef}
                  type="file"
                  accept="image/*"
                  onChange={handleProfileBannerFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={profileBannerBusy}
                  onClick={() => profileBannerFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  {profileBannerBusy ? 'Memproses...' : 'Pilih dari Galeri'}
                </button>
                {activeProfile.bannerUrl && (
                  <button
                    type="button"
                    disabled={profileBannerBusy}
                    onClick={() => saveBannerToProfile('')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#C62C90] disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus Banner
                  </button>
                )}
              </div>
              <form onSubmit={handleSaveProfileBannerLink} className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Link2 className="w-3.5 h-3.5 text-[#69708A] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={profileBannerLinkDraft}
                    onChange={(e) => setProfileBannerLinkDraft(e.target.value)}
                    placeholder="Atau tempel tautan banner https://..."
                    className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={profileBannerBusy || !profileBannerLinkDraft.trim()}
                  className="px-3 py-2 rounded-lg bg-[#3E4095] dark:bg-[#673A94] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                >
                  Simpan
                </button>
              </form>
              <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                Rasio lanskap disarankan (sekitar 3:1). Gambar dari galeri otomatis dikompresi ringan di perangkat Anda.
              </p>
              {profileBannerMsg && (
                <div className="text-xs font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                  {profileBannerMsg}
                </div>
              )}
            </div>
          )}

          {/* Admin inline Edit Profil form (dev-01 editing another non-admin user; role-locked fields) */}
          {canAdminEditTarget && showAdminEdit && (
            <form
              onSubmit={handleSaveAdminEdit}
              className="mb-4 p-4 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#3E4095] dark:text-[#C7CCFF]">
                  <ShieldCheck className="w-4 h-4" />
                  Edit Profil Civitas ({DEV_DISPLAY_NAME})
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdminEdit(false)}
                  className="p-1 text-[#69708A] cursor-pointer"
                  aria-label="Tutup form edit"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                    Nama Lengkap &amp; Gelar
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={VALIDATION_LIMITS.displayNameMax}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                    Peran Utama
                  </span>
                  <SelectDropdown
                    value={editRole}
                    onChange={(v) => {
                      const next = v as UserProfile['role'];
                      setEditRole(next);
                      if (next !== 'staf' && editProdi === NON_PRODI_OPTION) {
                        setEditProdi(STUDY_PROGRAMS[0]);
                      }
                    }}
                    ariaLabel="Peran Utama"
                    buttonClassName="bg-white dark:bg-[#151824] rounded-lg"
                    options={[
                      { value: 'mahasiswa', label: 'Mahasiswa' },
                      { value: 'dosen', label: 'Dosen' },
                      { value: 'staf', label: 'Staf / Tendik' },
                    ]}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                    {idLabel(editRole)}
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={VALIDATION_LIMITS.nimNidnMax}
                    value={editIdNum}
                    onChange={(e) => setEditIdNum(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                    Program Studi
                  </span>
                  <SelectDropdown
                    value={editProdi}
                    onChange={setEditProdi}
                    ariaLabel="Program Studi"
                    buttonClassName="bg-white dark:bg-[#151824] rounded-lg"
                    options={[
                      ...STUDY_PROGRAMS.map((prodi) => ({ value: prodi, label: prodi })),
                      ...(editRole === 'staf'
                        ? [{ value: NON_PRODI_OPTION, label: NON_PRODI_OPTION }]
                        : []),
                      ...(!STUDY_PROGRAMS.includes(editProdi as (typeof STUDY_PROGRAMS)[number]) &&
                      editProdi !== NON_PRODI_OPTION &&
                      editProdi
                        ? [{ value: editProdi, label: editProdi }]
                        : []),
                    ]}
                  />
                </label>
              </div>

              {editRole === 'mahasiswa' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                      Angkatan
                    </span>
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.batchYearMax}
                      value={editBatch}
                      onChange={(e) => setEditBatch(e.target.value)}
                      placeholder="Contoh: 2024"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                      Kelas
                    </span>
                    <SelectDropdown
                      value={editClassGroup}
                      onChange={setEditClassGroup}
                      ariaLabel="Kelas"
                      buttonClassName="bg-white dark:bg-[#151824] rounded-lg"
                      options={CLASS_GROUPS.map((g) => ({ value: g, label: `Kelas ${g}` }))}
                    />
                  </label>
                  {canAssignClassRep && (
                    <label className="sm:col-span-2 flex items-center gap-2 text-xs font-medium text-[#4F556D] dark:text-[#AEB4CC] pt-0.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIsClassRep}
                        onChange={(e) => setEditIsClassRep(e.target.checked)}
                        className="rounded border-[#DCE0EC] text-[#3E4095] focus:ring-[#3E4095]"
                      />
                      Atur sebagai Ketua Tingkat (bisa kelola jadwal kelasnya sendiri)
                    </label>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5">
                  <label className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                        Jabatan / Unit Kerja
                      </span>
                      {editUnit && (
                        <button
                          type="button"
                          onClick={() => setEditUnit('')}
                          className="text-[11px] font-semibold text-[#C62C90] hover:opacity-80 transition-opacity cursor-pointer"
                        >
                          Kosongkan
                        </button>
                      )}
                    </div>
                    <input
                      list="edit-staff-units"
                      type="text"
                      maxLength={80}
                      value={editUnit}
                      onChange={(e) => setEditUnit(e.target.value)}
                      placeholder="Contoh: Rektor, Ketua Prodi, Staf PDTI"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                    />
                    <datalist id="edit-staff-units">
                      {STAFF_UNIT_SUGGESTIONS.map((u) => (
                        <option key={u} value={u} />
                      ))}
                    </datalist>
                  </label>
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                  Bio Singkat
                </span>
                <textarea
                  rows={2}
                  maxLength={VALIDATION_LIMITS.bioMax}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] resize-none"
                />
              </label>

              {!isSelf && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center pt-1">
                  <label className="space-y-1">
                    <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                      Status Verifikasi
                    </span>
                    <SelectDropdown
                      value={editStatus}
                      onChange={(v) => setEditStatus(v as UserProfile['verificationStatus'])}
                      ariaLabel="Status Verifikasi"
                      buttonClassName="bg-white dark:bg-[#151824] rounded-lg"
                      options={[
                        { value: 'verified', label: 'Terverifikasi' },
                        { value: 'pending', label: 'Menunggu Verifikasi' },
                        { value: 'rejected', label: 'Ditolak' },
                      ]}
                    />
                  </label>

                  {activeProfile.claimStatus !== 'unclaimed' && (
                    <label className="flex items-center gap-2 text-xs font-medium text-[#4F556D] dark:text-[#AEB4CC] sm:pt-5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIsAdmin}
                        onChange={(e) => setEditIsAdmin(e.target.checked)}
                        className="rounded border-[#DCE0EC] text-[#3E4095] focus:ring-[#3E4095]"
                      />
                      Beri akses Admin Panel
                    </label>
                  )}
                </div>
              )}

              {editMsg && (
                <div className="text-xs font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                  {editMsg}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAdminEdit(false)}
                  className="px-3 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-1.5 rounded-lg bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          )}

          {isSelf && showInstallHelp && !canInstallPwa && (
            <div className="mb-4 p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] text-xs text-[#4F556D] dark:text-[#AEB4CC] leading-relaxed">
              Untuk memasang <strong>Baruga USY</strong> tanpa APK: buka menu browser ponsel Anda (titik tiga di Chrome atau tombol Bagikan di Safari), lalu pilih <strong>Tambahkan ke Layar Utama</strong>.
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h1 className="text-xl font-extrabold tracking-tight">{displayName}</h1>
              {!isDevProfile && activeProfile.verificationStatus === 'verified' && (
                <BadgeCheck className="w-4 h-4 text-[#3E4095] dark:text-[#9EA3F5] shrink-0" />
              )}
            </div>
            {isDevProfile ? (
              <div className="text-xs font-medium text-[#673A94] dark:text-[#CFA6F7]">
                developer account
              </div>
            ) : (
              <>
                <div className="text-xs text-[#585E75] dark:text-[#9AA1BA]">
                  {roleLabel(activeProfile.role)}
                  {activeProfile.studyProgram ? ` · ${formatStudyProgramLabel(activeProfile.studyProgram)}` : ''}
                  {isSelf && activeProfile.nimNidn ? (
                    <>
                      {' · '}
                      {idLabel(activeProfile.role)}{' '}
                      <span className="font-mono tabular-nums">{activeProfile.nimNidn}</span>
                    </>
                  ) : null}
                  {!isSelf && isAdmin && activeProfile.nimNidn ? (
                    <>
                      {' · '}
                      {idLabel(activeProfile.role)}{' '}
                      <span className="font-mono tabular-nums">{activeProfile.nimNidn}</span>
                    </>
                  ) : null}
                  {activeProfile.role === 'mahasiswa' && activeProfile.batchYear
                    ? ` · Angkatan ${activeProfile.batchYear}`
                    : ''}
                  {activeProfile.role === 'mahasiswa' && activeProfile.classGroup
                    ? ` · Kelas ${activeProfile.classGroup}`
                    : ''}
                </div>
                {(activeProfile.staffUnit ||
                  isClassRepAccount(activeProfile) ||
                  hasAdminAccess(activeProfile) ||
                  activeProfile.claimStatus === 'unclaimed') && (
                  <div className="text-xs font-medium text-[#673A94] dark:text-[#CFA6F7]">
                    {[
                      activeProfile.staffUnit?.trim(),
                      isClassRepAccount(activeProfile) ? 'Ketua Tingkat' : '',
                      hasAdminAccess(activeProfile) ? 'Admin Panel' : '',
                      activeProfile.claimStatus === 'unclaimed' ? 'Belum diklaim pemilik akun' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
                {isSelf && activeProfile.role === 'mahasiswa' && !isClassRepAccount(activeProfile) && (
                  <div className="pt-1.5 flex items-center gap-2 max-w-[220px]">
                    <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA] shrink-0">
                      Kelas Anda:
                    </span>
                    <SelectDropdown
                      value={currentUser.classGroup || 'A'}
                      onChange={handleSaveStudentClassGroup}
                      ariaLabel="Pilih Kelas Mahasiswa"
                      buttonClassName="bg-[#F6F7FA] dark:bg-[#0F121D] rounded-lg py-1 text-xs"
                      options={CLASS_GROUPS.map((g) => ({ value: g, label: `Kelas ${g}` }))}
                    />
                    {savingClassGroup && (
                      <span className="text-[11px] text-[#69708A] shrink-0">Menyimpan...</span>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="mt-3">
            {isSelf && editingBio ? (
              <form onSubmit={handleSaveBio} className="space-y-2">
                <textarea
                  rows={2}
                  maxLength={VALIDATION_LIMITS.bioMax}
                  value={bioDraft}
                  onChange={(e) => setBioDraft(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] resize-none"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={savingBio}
                    className="px-3 py-1.5 rounded-lg bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
                  >
                    Simpan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingBio(false);
                      setShowPhotoEditor(false);
                      setShowProfileBannerEditor(false);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-medium cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm text-[#4F556D] dark:text-[#AEB4CC] leading-relaxed">
                  {activeProfile.bio || (isSelf ? 'Belum ada bio singkat.' : 'Belum menambahkan bio.')}
                </p>
                {isSelf && (
                  <button
                    type="button"
                    onClick={() => {
                      setBioDraft(currentUser.bio);
                      setEditingBio(true);
                    }}
                    className="p-1.5 rounded-lg text-[#69708A] hover:text-[#3E4095] cursor-pointer shrink-0"
                    title="Edit profil, foto & banner"
                    aria-label="Edit profil, foto & banner"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-3 border-t border-[#EFF1F6] dark:border-[#212638]">
            <div className="flex items-center gap-5 text-xs text-[#69708A] dark:text-[#8F96B2]">
              <span>
                <strong className="font-mono text-[#111322] dark:text-[#F1F3FA] tabular-nums">
                  {targetPosts.length}
                </strong>{' '}
                kiriman
              </span>
              <span>
                <strong className="font-mono text-[#111322] dark:text-[#F1F3FA] tabular-nums">
                  {targetLikesTotal}
                </strong>{' '}
                suka
              </span>
            </div>
            {isSelf && onCreatePost && (
              <button
                type="button"
                onClick={onCreatePost}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-pdti-gradient text-white text-xs font-semibold hover:opacity-95 transition-opacity cursor-pointer shrink-0"
              >
                <PenSquare className="w-3.5 h-3.5" />
                Buat Kiriman
              </button>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Section Tabs (only on normal Profil view; Admin Panel lives in its own sidebar tab) */}
      {!adminOnly && (isSelf ? (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible pb-1">
          <button
            type="button"
            onClick={() => setSection('kiriman')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'kiriman'
                ? 'bg-[#3E4095] dark:bg-[#673A94] text-white'
                : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC]'
            }`}
          >
            Kiriman ({targetPosts.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('tersimpan')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'tersimpan'
                ? 'bg-[#3E4095] dark:bg-[#673A94] text-white'
                : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            Tersimpan ({savedPosts.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('direktori')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'direktori'
                ? 'bg-[#3E4095] dark:bg-[#673A94] text-white'
                : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC]'
            }`}
          >
            Direktori ({verifiedDirectory.length})
          </button>
        </div>
      ) : (
        <div className="text-sm font-bold text-[#111322] dark:text-[#F1F3FA] px-1">
          Kiriman oleh {displayName}
        </div>
      ))}

      {/* Admin Moderation Panel (dedicated Admin Panel tab) */}
      {adminOnly && isAdmin && (
        <div className="space-y-4">
          {/* Baruga Hero Banner Image Editor (dev-01 only) */}
          {onUpdateHeroBanner && (
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <ImageIcon className="w-4 h-4 mt-0.5 shrink-0 text-[#3E4095] dark:text-[#A8ADF7]" />
                  <div className="min-w-0">
                    <div className="text-sm font-bold">Gambar Utama Baruga</div>
                    <div className="text-xs text-[#585E75] dark:text-[#9AA1BA]">
                      Foto latar yang tampil di beranda publik dan layar masuk Baruga USY.
                    </div>
                  </div>
                </div>
                {heroBannerUrl && (
                  <button
                    type="button"
                    disabled={bannerBusy}
                    onClick={handleResetBanner}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#585E75] dark:text-[#AEB4CC] hover:text-[#C62C90] disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Kembalikan Bawaan
                  </button>
                )}
              </div>

              <div className="rounded-xl overflow-hidden border border-[#E4E7F0] dark:border-[#262B3D] h-32 bg-[#0F121D]">
                {!heroBannerReady ? (
                  <div className="w-full h-full bg-[#1E2235] animate-pulse" aria-hidden="true" />
                ) : (
                  <img
                    src={heroBannerUrl || HERO_CAMPUS_PHOTO}
                    alt="Pratinjau banner Baruga USY"
                    className="w-full h-full object-cover"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={bannerFileRef}
                  type="file"
                  accept="image/*"
                  onChange={handleBannerFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={bannerBusy}
                  onClick={() => bannerFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {bannerBusy ? 'Memproses...' : 'Unggah Gambar'}
                </button>
                <form onSubmit={handleSaveBannerUrl} className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <div className="relative flex-1 min-w-0">
                    <Link2 className="w-3.5 h-3.5 text-[#69708A] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="url"
                      value={bannerUrlDraft}
                      onChange={(e) => setBannerUrlDraft(e.target.value)}
                      placeholder="Atau tempel tautan https://..."
                      className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={bannerBusy || !bannerUrlDraft.trim()}
                    className="px-3 py-2 rounded-lg bg-[#3E4095] dark:bg-[#673A94] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    Simpan
                  </button>
                </form>
              </div>
              {bannerMsg && (
                <div className="text-xs font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                  {bannerMsg}
                </div>
              )}
            </div>
          )}

          {/* One-click Demo Data Seeder / Cleaner */}
          <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Database className="w-4 h-4 mt-0.5 shrink-0 text-[#673A94] dark:text-[#CFA6F7]" />
                <div className="min-w-0">
                  <div className="text-sm font-bold">Data Uji Coba (Demo)</div>
                  <div className="text-xs text-[#585E75] dark:text-[#9AA1BA]">
                    4 akun bot (1 menunggu verifikasi), 3 Laman (1 pengajuan), 5 kiriman, serta contoh komentar berbalas.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {hasLoadedDemo ? (
                  <button
                    type="button"
                    disabled={demoBusy}
                    onClick={handleClearDemo}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#C62C90] dark:text-[#F095CE] hover:bg-[#C62C90]/10 disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {demoBusy ? 'Membersihkan...' : 'Hapus Data Demo'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={demoBusy}
                    onClick={handleSeedDemo}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    {demoBusy ? 'Memuat...' : 'Muat Data Demo'}
                  </button>
                )}
              </div>
            </div>
            {demoMsg && (
              <div className="text-xs font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                {demoMsg}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 space-y-4">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F0F2F7] dark:bg-[#0F121D]">
              <button
                type="button"
                onClick={() => setAdminTab('civitas')}
                className={`py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  adminTab === 'civitas'
                    ? 'bg-white dark:bg-[#1E2233] text-[#3E4095] dark:text-[#C7CCFF] shadow-xs'
                    : 'text-[#585E75] dark:text-[#9AA1BA]'
                }`}
              >
                Civitas ({pendingUsers.length})
              </button>
              <button
                type="button"
                onClick={() => setAdminTab('laman')}
                className={`py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  adminTab === 'laman'
                    ? 'bg-white dark:bg-[#1E2233] text-[#673A94] dark:text-[#E2C2FF] shadow-xs'
                    : 'text-[#585E75] dark:text-[#9AA1BA]'
                }`}
              >
                Laman ({pendingPages.length})
              </button>
              <button
                type="button"
                onClick={() => setAdminTab('laporan')}
                className={`py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  adminTab === 'laporan'
                    ? 'bg-white dark:bg-[#1E2233] text-[#C62C90] dark:text-[#F4A6D6] shadow-xs'
                    : 'text-[#585E75] dark:text-[#9AA1BA]'
                }`}
              >
                Laporan ({openReports.length})
              </button>
            </div>

            {adminTab === 'civitas' && (
              <div className="space-y-4">
                {/* Pre-create Dosen / Tendik profile button & form */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#111322] dark:text-[#F1F3FA]">
                        Profil Dosen &amp; Tendik (Siap Diklaim)
                      </div>
                      <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                        Buat profil lebih dulu agar dosen/tendik tinggal memilih dan mengklaim saat masuk.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPreMsg('');
                        setShowPreCreate((v) => !v);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3E4095] dark:bg-[#673A94] text-white text-xs font-semibold cursor-pointer shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {showPreCreate ? 'Tutup' : 'Tambah Profil'}
                    </button>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#111322] dark:text-[#F1F3FA]">
                          Impor Database Dosen USY ({DEFAULT_USY_LECTURERS.length} Dosen)
                        </div>
                        <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                          Siapkan seluruh profil dosen (nama, prodi, jabatan, NUPTK, dan pasfoto) sekali klik tanpa menyimpan data sensitif.
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={bulkLectBusy || missingLecturerPresets.length === 0}
                        onClick={handleImportDefaultLecturers}
                        className="px-3 py-1.5 rounded-lg bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {bulkLectBusy
                          ? 'Mengimpor...'
                          : missingLecturerPresets.length === 0
                          ? 'Semua Sudah Diimpor'
                          : `Impor ${missingLecturerPresets.length} Profil Dosen`}
                      </button>
                    </div>
                    {bulkLectMsg && (
                      <div className="text-xs font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                        {bulkLectMsg}
                      </div>
                    )}
                  </div>

                  {preMsg && (
                    <div className="text-xs font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                      {preMsg}
                    </div>
                  )}

                  {showPreCreate && (
                    <form
                      onSubmit={handlePreCreateStaff}
                      className="p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2.5"
                    >
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D]">
                        {([
                          ['dosen', 'Dosen'],
                          ['staf', 'Staf / Tendik'],
                        ] as const).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              setPreRole(key);
                              if (key !== 'staf' && preProdi === NON_PRODI_OPTION) {
                                setPreProdi(STUDY_PROGRAMS[0]);
                              }
                            }}
                            className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                              preRole === key
                                ? 'bg-[#3E4095] dark:bg-[#673A94] text-white'
                                : 'text-[#585E75] dark:text-[#9AA1BA]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          required
                          maxLength={VALIDATION_LIMITS.displayNameMax}
                          value={preName}
                          onChange={(e) => setPreName(e.target.value)}
                          placeholder="Nama lengkap & gelar"
                          className="px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                        />
                        <input
                          type="text"
                          required
                          maxLength={VALIDATION_LIMITS.nimNidnMax}
                          value={preIdNum}
                          onChange={(e) => setPreIdNum(e.target.value)}
                          placeholder={preRole === 'dosen' ? 'NUPTK' : 'ID Pegawai / NIP'}
                          className="px-3 py-2 text-xs font-mono rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <SelectDropdown
                          value={preProdi}
                          onChange={setPreProdi}
                          ariaLabel="Program Studi atau Unit"
                          buttonClassName="bg-white dark:bg-[#151824] rounded-lg"
                          options={[
                            ...STUDY_PROGRAMS.map((prodi) => ({ value: prodi, label: prodi })),
                            ...(preRole === 'staf'
                              ? [{ value: NON_PRODI_OPTION, label: NON_PRODI_OPTION }]
                              : []),
                          ]}
                        />
                        <input
                          list="pre-staff-units"
                          type="text"
                          maxLength={80}
                          value={preUnit}
                          onChange={(e) => setPreUnit(e.target.value)}
                          placeholder="Jabatan / Unit (opsional)"
                          className="px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                        />
                        <datalist id="pre-staff-units">
                          {STAFF_UNIT_SUGGESTIONS.map((u) => (
                            <option key={u} value={u} />
                          ))}
                        </datalist>
                      </div>

                      <textarea
                        rows={2}
                        maxLength={VALIDATION_LIMITS.bioMax}
                        value={preBio}
                        onChange={(e) => setPreBio(e.target.value)}
                        placeholder="Bio singkat atau bidang keahlian (opsional)"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] resize-none"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            ref={preFileRef}
                            type="file"
                            accept="image/*"
                            onChange={handlePreCreateFile}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => preFileRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] text-xs font-medium cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            {prePhoto ? 'Ganti Foto' : 'Foto (Opsional)'}
                          </button>
                          {prePhoto && (
                            <UserAvatar name={preName || 'U'} role={preRole} photoUrl={prePhoto} className="w-7 h-7" />
                          )}
                        </div>
                        <button
                          type="submit"
                          disabled={preSaving}
                          className="px-3.5 py-1.5 rounded-lg bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          {preSaving ? 'Menyimpan...' : 'Simpan Profil'}
                        </button>
                      </div>
                    </form>
                  )}

                  {unclaimedStaff.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-semibold text-[#69708A] dark:text-[#8F96B2]">
                            Menunggu Diklaim ({unclaimedStaff.length})
                          </div>
                          <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                            Klik ikon tautan untuk membuat link undangan sekali pakai bagi pemilik profil.
                          </div>
                        </div>
                        {unclaimedStaff.length > 5 && (
                          <input
                            type="search"
                            value={unclaimedQuery}
                            onChange={(e) => setUnclaimedQuery(e.target.value)}
                            placeholder="Cari nama, prodi, NUPTK..."
                            className="px-2.5 py-1 text-[11px] rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] w-48 focus:outline-none focus:ring-1 focus:ring-[#673A94]/40"
                          />
                        )}
                      </div>

                      {inviteBanner && (
                        <div className="p-3 rounded-xl border border-[#673A94]/30 bg-[#673A94]/8 dark:bg-[#673A94]/18 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#4B2770] dark:text-[#E2C2FF] truncate">
                              Link Undangan: {inviteBanner.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => setInviteBanner(null)}
                              className="p-1 text-[#69708A] cursor-pointer shrink-0"
                              aria-label="Tutup banner undangan"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              readOnly
                              value={inviteBanner.url}
                              onFocus={(e) => e.currentTarget.select()}
                              className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                            />
                            <button
                              type="button"
                              onClick={() => copyTextSafe(inviteBanner.url, inviteBanner.token)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#3E4095] dark:bg-[#673A94] text-white text-[11px] font-semibold cursor-pointer shrink-0"
                            >
                              {inviteCopiedToken === inviteBanner.token ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  Disalin
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  Salin
                                </>
                              )}
                            </button>
                          </div>
                          <p className="text-[11px] text-[#585E75] dark:text-[#A4AAC2]">
                            Berlaku sekali pakai untuk satu akun Google. Kirim langsung ke pemilik profil yang bersangkutan.
                          </p>
                        </div>
                      )}

                      {inviteMsg && (
                        <div className="text-xs font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                          {inviteMsg}
                        </div>
                      )}

                      <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1 custom-scrollbar">
                        {filteredUnclaimedStaff.length === 0 ? (
                          <div className="text-xs text-[#69708A] py-3 text-center">
                            Tidak ada profil yang cocok.
                          </div>
                        ) : (
                          filteredUnclaimedStaff.map((u) => {
                            const activeInv = activeInviteByPreset.get(u.uid);
                            const usedInv = usedInviteByPreset.get(u.uid);
                            const isBusyInv = inviteBusyId === u.uid;
                            return (
                              <div
                                key={u.uid}
                                className="p-2.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] flex items-center justify-between gap-2"
                              >
                                <button
                                  type="button"
                                  onClick={() => onOpenProfile(u.uid, u.displayName)}
                                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <UserAvatar name={u.displayName} role={u.role} photoUrl={u.photoUrl} className="w-8 h-8" />
                                  <div className="min-w-0">
                                    <div className="text-xs font-bold truncate">{u.displayName}</div>
                                    <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                                      {roleLabel(u.role)} &middot; <span className="font-mono">{u.nimNidn}</span>
                                      {u.studyProgram ? ` · ${formatStudyProgramLabel(u.studyProgram)}` : ''}
                                      {activeInv ? ' · Link aktif' : usedInv ? ' · Link terpakai' : ''}
                                    </div>
                                  </div>
                                </button>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={isBusyInv}
                                    onClick={() => handleGenerateInvite(u)}
                                    title={activeInv ? 'Salin link undangan aktif' : 'Buat link undangan sekali pakai'}
                                    aria-label={`Buat link undangan untuk ${u.displayName}`}
                                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                                      activeInv
                                        ? 'bg-[#673A94]/15 text-[#673A94] dark:text-[#CFA6F7]'
                                        : 'bg-white dark:bg-[#151824] border border-[#DCE0EC] dark:border-[#2C3247] text-[#3E4095] dark:text-[#C7CCFF] hover:border-[#673A94]/50'
                                    }`}
                                  >
                                    {inviteCopiedToken && activeInv?.token === inviteCopiedToken ? (
                                      <Check className="w-3.5 h-3.5" />
                                    ) : (
                                      <Link2 className="w-3.5 h-3.5" />
                                    )}
                                    <span className="hidden sm:inline">
                                      {activeInv ? 'Salin' : 'Undang'}
                                    </span>
                                  </button>
                                  {activeInv && (
                                    <button
                                      type="button"
                                      disabled={isBusyInv}
                                      onClick={() => handleRevokeInvite(activeInv)}
                                      title="Cabut link undangan"
                                      aria-label={`Cabut link undangan ${u.displayName}`}
                                      className="p-1.5 text-[#69708A] hover:text-[#C62C90] rounded-lg cursor-pointer disabled:opacity-50"
                                    >
                                      <Ban className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onOpenProfile(u.uid, u.displayName, true)}
                                    title="Edit profil"
                                    className="p-1.5 text-[#3E4095] dark:text-[#C7CCFF] hover:bg-[#3E4095]/10 rounded-lg cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteUnclaimed(u.uid)}
                                    title="Hapus profil"
                                    className="p-1.5 text-[#69708A] hover:text-[#C62C90] rounded-lg cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[#EFF1F6] dark:border-[#212638] space-y-2.5">
                  <div className="text-xs font-bold text-[#111322] dark:text-[#F1F3FA]">
                    Antrean Verifikasi &amp; Klaim ({pendingUsers.length})
                  </div>
                  {inviteBanner && pendingUsers.some((u) => u.uid === inviteBanner.presetId) && (
                    <div className="p-3 rounded-xl bg-[#673A94]/8 dark:bg-[#673A94]/20 border border-[#673A94]/30 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-bold text-[#4B2770] dark:text-[#E2C2FF] flex items-center gap-1.5 min-w-0">
                          <Link2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Link Undangan Mahasiswa: {inviteBanner.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setInviteBanner(null)}
                          className="p-0.5 text-[#69708A] hover:text-[#111322] dark:hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={inviteBanner.url}
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824]"
                        />
                        <button
                          type="button"
                          onClick={() => copyTextSafe(inviteBanner.url, inviteBanner.token)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#3E4095] dark:bg-[#673A94] text-white text-[11px] font-semibold cursor-pointer shrink-0"
                        >
                          {inviteCopiedToken === inviteBanner.token ? (
                            <>
                              <Check className="w-3 h-3" />
                              Disalin
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Salin
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] text-[#585E75] dark:text-[#A4AAC2]">
                        Berlaku sekali pakai khusus untuk email Google mahasiswa tersebut.
                      </p>
                    </div>
                  )}
                  {pendingUsers.length === 0 ? (
                    <div className="text-sm text-[#585E75] dark:text-[#9AA1BA] py-3 text-center">
                      Tidak ada antrean verifikasi civitas saat ini.
                    </div>
                  ) : (
                    pendingUsers.map((u) => {
                      const claimedTarget = u.claimedProfileId
                        ? allUsers.find((x) => x.uid === u.claimedProfileId)
                        : null;
                      const activeInv = activeInviteByPreset.get(u.uid);
                      const studentEmail = pendingEmails[u.uid];
                      const isBusyInv = inviteBusyId === u.uid;
                      return (
                        <div
                          key={u.uid}
                          className="p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <UserAvatar name={u.displayName} role={u.role} photoUrl={u.photoUrl} className="w-9 h-9 mt-0.5" />
                            <div className="min-w-0">
                              <div className="text-sm font-bold">{u.displayName}</div>
                              <div className="text-xs text-[#585E75] dark:text-[#9AA1BA]">
                                {roleLabel(u.role)} &middot; {idLabel(u.role)}{' '}
                                <span className="font-mono">{u.nimNidn}</span>
                                {u.studyProgram ? ` · ${formatStudyProgramLabel(u.studyProgram)}` : ''}
                                {u.batchYear ? ` · ${u.batchYear}` : ''}
                                {u.classGroup ? ` · ${u.classGroup}` : ''}
                              </div>
                              {studentEmail && (
                                <div className="text-[11px] font-mono text-[#3E4095] dark:text-[#A8ADF7] truncate mt-0.5">
                                  {studentEmail}
                                </div>
                              )}
                              {(u.staffUnit || u.faculty) && (
                                <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                                  {[u.staffUnit?.trim(), u.faculty?.trim()].filter(Boolean).join(' · ')}
                                </div>
                              )}
                              {claimedTarget && (() => {
                                const idMatches =
                                  claimedTarget.nimNidn.trim().toLowerCase() ===
                                  u.nimNidn.trim().toLowerCase();
                                return (
                                  <div className="mt-1 space-y-0.5">
                                    <div className="text-xs font-semibold text-[#673A94] dark:text-[#CFA6F7]">
                                      Meminta klaim profil: {claimedTarget.displayName}
                                    </div>
                                    <div
                                      className={`text-[11px] font-semibold ${
                                        idMatches
                                          ? 'text-[#1D7A58] dark:text-[#7CD7B3]'
                                          : 'text-[#C62C90] dark:text-[#F095CE]'
                                      }`}
                                    >
                                      {idMatches
                                        ? 'NUPTK/ID cocok dengan data kampus'
                                        : `NUPTK/ID tidak cocok (data: ${claimedTarget.nimNidn})`}
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {u.role === 'mahasiswa' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusyInv}
                                  onClick={() => handleGenerateInvite(u)}
                                  title={activeInv ? 'Salin link undangan aktif' : 'Buat link undangan sekali pakai'}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                                    activeInv
                                      ? 'bg-[#673A94]/15 text-[#673A94] dark:text-[#CFA6F7]'
                                      : 'bg-white dark:bg-[#151824] border border-[#DCE0EC] dark:border-[#2C3247] text-[#3E4095] dark:text-[#C7CCFF]'
                                  }`}
                                >
                                  <Link2 className="w-3.5 h-3.5" />
                                  {activeInv ? 'Salin Link' : 'Link Undangan'}
                                </button>
                                {activeInv && (
                                  <button
                                    type="button"
                                    disabled={isBusyInv}
                                    onClick={() => handleRevokeInvite(activeInv)}
                                    title="Cabut link undangan"
                                    className="p-1.5 rounded-lg text-[#69708A] hover:text-[#C62C90] cursor-pointer disabled:opacity-50"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => handleVerifyUser(u, 'rejected')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#C62C90] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              Tolak
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVerifyUser(u, 'verified')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1D7A58] text-white text-xs font-semibold cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              {claimedTarget ? 'Setujui Klaim' : 'Verifikasi'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {adminTab === 'laman' && (
              <div className="space-y-4">
                {/* 1-click Prebuilt Official Laman Generator */}
                <div className="p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#111322] dark:text-[#F1F3FA]">
                        Laman Resmi Default USY (Siap Serah Terima)
                      </div>
                      <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                        Buat otomatis 14 Laman resmi: Rektorat, 5 Lembaga/Pusat, dan 8 Prodi sekaligus.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={presetBusy || missingPresets.length === 0}
                      onClick={handleCreateDefaultPages}
                      className="px-3 py-1.5 rounded-lg bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {presetBusy
                        ? 'Membuat...'
                        : missingPresets.length === 0
                        ? 'Semua Sudah Dibuat'
                        : `Buat ${missingPresets.length} Laman Default`}
                    </button>
                  </div>
                  {presetMsg && (
                    <div className="text-xs font-medium text-[#3E4095] dark:text-[#A8ADF7]">
                      {presetMsg}
                    </div>
                  )}
                </div>

                {/* Pending Page Proposals */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[#111322] dark:text-[#F1F3FA]">
                    Pengajuan Laman Baru ({pendingPages.length})
                  </div>
                  {pendingPages.length === 0 ? (
                    <div className="text-xs text-[#585E75] dark:text-[#9AA1BA] py-2 text-center">
                      Tidak ada pengajuan Laman baru.
                    </div>
                  ) : (
                    pendingPages.map((pg) => (
                      <div
                        key={pg.id}
                        className="p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] space-y-2"
                      >
                        <div>
                          <div className="text-sm font-bold">{pg.name}</div>
                          <div className="text-xs text-[#585E75] dark:text-[#9AA1BA]">
                            {pg.category} &middot; diajukan oleh {pg.creatorName}
                          </div>
                          <p className="text-xs text-[#4F556D] dark:text-[#AEB4CC] mt-1">{pg.description}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleModeratePage(pg, 'approved', false)}
                            className="px-3 py-1.5 rounded-lg bg-[#1D7A58] text-white text-xs font-semibold cursor-pointer"
                          >
                            Setujui
                          </button>
                          <button
                            type="button"
                            onClick={() => handleModeratePage(pg, 'approved', true)}
                            className="px-3 py-1.5 rounded-lg bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
                          >
                            Setujui Resmi
                          </button>
                          <button
                            type="button"
                            onClick={() => handleModeratePage(pg, 'rejected', false)}
                            className="px-3 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#C62C90] cursor-pointer"
                          >
                            Tolak
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Active Laman & Quick Manager Handover */}
                <div className="pt-3 border-t border-[#EFF1F6] dark:border-[#212638] space-y-2">
                  <div className="text-xs font-bold text-[#111322] dark:text-[#F1F3FA]">
                    Laman Aktif &amp; Pengelola ({approvedPagesList.length})
                  </div>
                  {approvedPagesList.length === 0 ? (
                    <div className="text-xs text-[#585E75] dark:text-[#9AA1BA] py-2 text-center">
                      Belum ada Laman aktif.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {approvedPagesList.map((pg) => {
                        const count = Array.isArray(pg.managerIds) ? pg.managerIds.length : 0;
                        return (
                          <div
                            key={pg.id}
                            className="p-2.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <PageAvatar
                                name={pg.name}
                                accent={pg.accent}
                                photoUrl={pg.photoUrl}
                                className="w-8 h-8"
                                roundedClassName="rounded-lg"
                                textClassName="text-[11px]"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold flex items-center gap-1 truncate">
                                  <span className="truncate">{pg.name}</span>
                                  {pg.isOfficial && (
                                    <BadgeCheck className="w-3.5 h-3.5 text-[#3E4095] dark:text-[#9EA3F5] shrink-0" />
                                  )}
                                  {pg.managersOnly && (
                                    <Lock
                                      className="w-3 h-3 text-[#673A94] dark:text-[#CFA6F7] shrink-0"
                                      aria-label="Hanya pengelola"
                                    />
                                  )}
                                </div>
                                <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                                  {pg.category} &middot; {pg.managersOnly ? 'Hanya pengelola' : 'Terbuka'} &middot; {count > 0 ? `${count} pengelola` : 'Menunggu diklaim pengelola'}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onOpenPage(pg.id)}
                                className="px-3 py-1.5 rounded-lg bg-[#3E4095]/10 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#D5B8FF] text-xs font-semibold shrink-0 cursor-pointer"
                              >
                                Atur
                              </button>
                              {confirmDeletePageId === pg.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleAdminDeletePage(pg.id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#C62C90] text-white text-xs font-semibold cursor-pointer"
                                  >
                                    Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePageId(null)}
                                    className="px-2 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-medium cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePageId(pg.id)}
                                  title="Hapus Laman"
                                  aria-label={`Hapus Laman ${pg.name}`}
                                  className="p-1.5 rounded-lg text-[#69708A] hover:text-[#C62C90] hover:bg-[#C62C90]/10 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {adminTab === 'laporan' && (
              <div className="space-y-2.5">
                {openReports.length === 0 ? (
                  <div className="text-sm text-[#585E75] dark:text-[#9AA1BA] py-4 text-center">
                    Tidak ada laporan konten terbuka.
                  </div>
                ) : (
                  openReports.map((rep) => (
                    <div
                      key={rep.id}
                      className="p-3.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] space-y-2"
                    >
                      <div className="text-xs text-[#585E75] dark:text-[#9AA1BA]">
                        Pelapor: <strong>{rep.reporterName}</strong> &middot; Jenis:{' '}
                        {rep.targetType === 'user' ? 'Penyalahgunaan Akun' : rep.targetType}
                      </div>
                      <div className="text-sm font-medium">Alasan: {rep.reason}</div>
                      <div className="text-xs text-[#69708A] dark:text-[#8F96B2] italic">
                        &ldquo;{rep.targetPreview}&rdquo;
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {rep.targetType === 'post' && (
                          <button
                            type="button"
                            onClick={() => handleResolveReport(rep, 'resolved', true)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#C62C90] text-white text-xs font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus Kiriman
                          </button>
                        )}
                        {rep.targetType === 'user' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenProfile(rep.targetId, rep.targetPreview)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Buka Profil
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResolveReport(rep, 'resolved', false)}
                              className="px-3 py-1.5 rounded-lg bg-[#1D7A58] text-white text-xs font-semibold cursor-pointer"
                            >
                              Tandai Selesai
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleResolveReport(rep, 'dismissed', false)}
                          className="px-3 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold cursor-pointer"
                        >
                          Abaikan
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Member Directory (normal Profil view, self only) */}
      {!adminOnly && isSelf && section === 'direktori' && (
        <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl divide-y divide-[#EFF1F6] dark:divide-[#212638]">
          {verifiedDirectory.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#585E75] dark:text-[#9AA1BA]">
              Belum ada civitas terverifikasi lainnya.
            </div>
          ) : (
            verifiedDirectory.map((member) => {
              const memberIsDev = isDevAccount(member);
              const memberName = memberIsDev ? DEV_DISPLAY_NAME : member.displayName;
              return (
                <div key={member.uid} className="p-4 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(member.uid, memberName)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left hover:opacity-85 transition-opacity cursor-pointer"
                  >
                    <UserAvatar
                      name={memberName}
                      role={member.role}
                      photoUrl={member.photoUrl}
                      className="w-10 h-10"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate hover:text-[#3E4095] dark:hover:text-[#A8ADF7]">
                        {memberName}
                      </div>
                      {memberIsDev ? (
                        <div className="text-xs font-medium text-[#673A94] dark:text-[#CFA6F7] truncate">
                          developer account
                        </div>
                      ) : (
                        <div className="text-xs text-[#69708A] dark:text-[#8F96B2] truncate">
                          {roleLabel(member.role)}
                          {member.studyProgram ? ` · ${formatStudyProgramLabel(member.studyProgram)}` : ''}
                          {member.staffUnit ? ` · ${member.staffUnit}` : ''}
                          {member.claimStatus === 'unclaimed' ? ' · Belum diklaim' : ''}
                        </div>
                      )}
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isAdmin && !memberIsDev && (
                      <button
                        type="button"
                        onClick={() => onOpenProfile(member.uid, memberName, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-[#3E4095] dark:text-[#D5B8FF] text-xs font-semibold cursor-pointer"
                        title="Edit profil"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    )}
                    {member.uid !== currentUser.uid &&
                      member.claimStatus !== 'unclaimed' &&
                      !member.uid.startsWith('pre_') && (
                      <button
                        type="button"
                        onClick={() => onStartDm(member.uid, memberName)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3E4095]/10 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#D5B8FF] text-xs font-semibold cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Pesan
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Kiriman / Tersimpan (normal Profil view) */}
      {!adminOnly && (!isSelf || section === 'kiriman' || section === 'tersimpan') && (
        <div className="space-y-3">
          {((!isSelf || section === 'kiriman') ? targetPosts : savedPosts).length === 0 ? (
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-6 text-center text-sm text-[#585E75] dark:text-[#9AA1BA]">
              {!isSelf
                ? 'Belum ada kiriman dari civitas ini.'
                : section === 'kiriman'
                ? 'Anda belum membuat kiriman.'
                : 'Belum ada kiriman yang disimpan.'}
            </div>
          ) : (
            ((!isSelf || section === 'kiriman') ? targetPosts : savedPosts).map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentUser={currentUser}
                allUsers={allUsers}
                pages={allPages}
                isLiked={likedPostIds.has(post.id)}
                userReaction={userReactions?.[post.id]}
                isBookmarked={bookmarkedPostIds.has(post.id)}
                onToggleLike={onToggleLike}
                onReact={onReact}
                onToggleBookmark={onToggleBookmark}
                onDeleted={onPostDeleted}
                onUpdated={onPostUpdated}
                onOpenPage={onOpenPage}
                onStartDm={onStartDm}
                onOpenProfile={onOpenProfile}
                onOpenPost={onOpenPost}
                onHashtagClick={onHashtagClick}
              />
            ))
          )}
        </div>
      )}

      {cropState && (
        <ImageCropModal
          src={cropState.src}
          mode={cropState.mode === 'avatar' ? 'avatar' : 'banner'}
          shape={cropState.mode === 'avatar' ? 'circle' : 'rounded'}
          title={
            cropState.mode === 'avatar'
              ? 'Atur Foto Profil'
              : cropState.mode === 'hero'
              ? 'Atur Gambar Utama Baruga'
              : 'Atur Banner Profil'
          }
          onCancel={() => setCropState(null)}
          onConfirm={handleCropConfirm}
        />
      )}
    </div>
  );
}
