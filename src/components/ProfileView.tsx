import React, { useMemo, useRef, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  Camera,
  Check,
  Database,
  Download,
  Edit3,
  Link2,
  LogOut,
  MessageSquare,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clearDemoData, seedDemoData } from '../lib/demoData';
import {
  DEFAULT_OFFICIAL_PAGES,
  hasAdminAccess,
  makeSafeId,
  NON_PRODI_OPTION,
  roleLabel,
  STAFF_UNIT_SUGGESTIONS,
  STUDY_PROGRAMS,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { compressAvatarFile, sanitizeAvatarUrl } from '../lib/imageUtils';
import { CampusPage, PostItem, ReportItem, UserProfile } from '../types';
import { PostCard } from './PostCard';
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
  onToggleLike: (post: PostItem) => Promise<void>;
  onToggleBookmark: (post: PostItem) => Promise<void>;
  onPostDeleted: (postId: string) => void;
  onPostUpdated: (postId: string, patch: Partial<PostItem>) => void;
  onProfileUpdated: (patch: Partial<UserProfile>) => void;
  onUserCreated: (user: UserProfile) => void;
  onUserDeleted: (uid: string) => void;
  onUserModerated: (uid: string, patch: Partial<UserProfile>) => void;
  onPageCreated: (page: CampusPage) => void;
  onPageModerated: (pageId: string, patch: Partial<CampusPage>) => void;
  onReportModerated: (reportId: string, patch: Partial<ReportItem>) => void;
  onStartDm: (uid: string, name: string) => void;
  onOpenPage: (pageId: string) => void;
  onOpenProfile: (uid: string, fallbackName?: string, openEdit?: boolean) => void;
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
  onToggleLike,
  onToggleBookmark,
  onPostDeleted,
  onPostUpdated,
  onProfileUpdated,
  onUserCreated,
  onUserDeleted,
  onUserModerated,
  onPageCreated,
  onPageModerated,
  onReportModerated,
  onStartDm,
  onOpenPage,
  onOpenProfile,
  isDark,
  onToggleTheme,
  onSignOut,
  canInstallPwa,
  onInstallPwa,
  onReloadData,
}: ProfileViewProps) {
  const isAdmin = hasAdminAccess(currentUser);
  const isSelf = !viewedUser || viewedUser.uid === currentUser.uid;
  const activeProfile: UserProfile = isSelf ? currentUser : viewedUser;
  const displayName = activeProfile.displayName || viewedFallbackName || 'Civitas USY';

  const idLabel = (role: string) =>
    role === 'dosen' ? 'NUPTK' : role === 'staf' ? 'ID Pegawai' : role === 'admin' ? 'ID' : 'NIM';

  const [section, setSection] = useState<'kiriman' | 'tersimpan' | 'direktori' | 'admin'>(
    isSelf && isAdmin ? 'admin' : 'kiriman'
  );
  const [adminTab, setAdminTab] = useState<'civitas' | 'laman' | 'laporan'>('civitas');

  React.useEffect(() => {
    if (isSelf && isAdmin) {
      setSection((prev) => (prev === 'kiriman' ? 'admin' : prev));
    }
  }, [isSelf, isAdmin]);

  // Bio editor (self only)
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState(currentUser.bio);
  const [savingBio, setSavingBio] = useState(false);

  // Avatar editor (self or Admin on any profile)
  const canEditPhoto = isSelf || isAdmin;
  const [showPhotoEditor, setShowPhotoEditor] = useState(false);
  const [photoLinkDraft, setPhotoLinkDraft] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Admin: inline Edit Profil form (e.g., changing Rektor title, prodi, role, ID, status)
  const [showAdminEdit, setShowAdminEdit] = useState(isAdmin && initialEditOpen);
  const [editName, setEditName] = useState(activeProfile.displayName || '');
  const [editRole, setEditRole] = useState<UserProfile['role']>(activeProfile.role || 'mahasiswa');
  const [editIdNum, setEditIdNum] = useState(activeProfile.nimNidn || '');
  const [editProdi, setEditProdi] = useState(activeProfile.studyProgram || STUDY_PROGRAMS[0]);
  const [editBatch, setEditBatch] = useState(activeProfile.batchYear || '');
  const [editUnit, setEditUnit] = useState(activeProfile.staffUnit || '');
  const [editBio, setEditBio] = useState(activeProfile.bio || '');
  const [editStatus, setEditStatus] = useState<UserProfile['verificationStatus']>(
    activeProfile.verificationStatus || 'verified'
  );
  const [editIsAdmin, setEditIsAdmin] = useState(Boolean(activeProfile.isAdmin));
  const [editSaving, setEditSaving] = useState(false);
  const [editMsg, setEditMsg] = useState('');

  const openAdminEditForm = () => {
    setEditName(activeProfile.displayName || '');
    setEditRole(activeProfile.role || 'mahasiswa');
    setEditIdNum(activeProfile.nimNidn || '');
    setEditProdi(activeProfile.studyProgram || STUDY_PROGRAMS[0]);
    setEditBatch(activeProfile.batchYear || '');
    setEditUnit(activeProfile.staffUnit || '');
    setEditBio(activeProfile.bio || '');
    setEditStatus(activeProfile.verificationStatus || 'verified');
    setEditIsAdmin(Boolean(activeProfile.isAdmin));
    setEditMsg('');
    setShowAdminEdit(true);
  };

  const handleSaveAdminEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditMsg('');
    const cleanName = editName.trim().slice(0, VALIDATION_LIMITS.displayNameMax);
    const cleanId = editIdNum.trim().slice(0, VALIDATION_LIMITS.nimNidnMax);
    const cleanProdi = editProdi.trim().slice(0, VALIDATION_LIMITS.studyProgramMax);
    const cleanBatch = editBatch.trim().slice(0, VALIDATION_LIMITS.batchYearMax);
    const cleanUnit = editUnit.trim().slice(0, 80);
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
      const patch: Omit<Partial<UserProfile>, 'updatedAt'> & {
        updatedAt: ReturnType<typeof serverTimestamp>;
      } = {
        displayName: cleanName,
        role: editRole,
        nimNidn: cleanId,
        studyProgram: cleanProdi,
        batchYear: cleanBatch,
        staffUnit: cleanUnit,
        bio: cleanBio,
        updatedAt: serverTimestamp(),
      };
      if (!isSelf) {
        patch.verificationStatus = editStatus;
        if (activeProfile.claimStatus !== 'unclaimed') {
          patch.isAdmin = editIsAdmin;
        }
      }

      await updateDoc(doc(db, 'users', activeProfile.uid), patch);
      const localPatch: Partial<UserProfile> = {
        displayName: cleanName,
        role: editRole,
        nimNidn: cleanId,
        studyProgram: cleanProdi,
        batchYear: cleanBatch,
        staffUnit: cleanUnit,
        bio: cleanBio,
        ...(!isSelf
          ? {
              verificationStatus: editStatus,
              ...(activeProfile.claimStatus !== 'unclaimed' ? { isAdmin: editIsAdmin } : {}),
            }
          : {}),
      };
      if (isSelf) {
        onProfileUpdated(localPatch);
      }
      onUserModerated(activeProfile.uid, localPatch);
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
      setPresetMsg('Seluruh 11 Laman resmi default sudah tersedia.');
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
        `Berhasil membuat ${created.length} Laman resmi (Rektorat, PDTI, BEM, dan HMJ Prodi). Klik "Atur" untuk menyerahkan ke pengelolanya.`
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
    setPhotoBusy(true);
    setPhotoMsg('');
    try {
      const compressed = await compressAvatarFile(file);
      await saveAvatarToProfile(compressed);
    } catch (err) {
      setPhotoMsg(err instanceof Error ? err.message : 'Gagal memproses foto.');
      setPhotoBusy(false);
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
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${currentUser.uid}`);
    } finally {
      setSavingBio(false);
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
      const claimSource = user.claimedProfileId
        ? allUsers.find((u) => u.uid === user.claimedProfileId && u.claimStatus === 'unclaimed')
        : null;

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
        return;
      }

      const patch = {
        verificationStatus: status,
        verifiedBy: currentUser.uid,
        rejectionReason: status === 'rejected' ? 'Data belum sesuai Pangkalan Data USY.' : '',
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, 'users', user.uid), patch);
      onUserModerated(user.uid, {
        verificationStatus: status,
        verifiedBy: currentUser.uid,
        rejectionReason: patch.rejectionReason,
      });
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
      await updateDoc(doc(db, 'pages', page.id), {
        status,
        isOfficial: makeOfficial ? true : page.isOfficial,
        rejectionReason: status === 'rejected' ? 'Pengajuan belum memenuhi ketentuan.' : '',
        updatedAt: serverTimestamp(),
      });
      onPageModerated(page.id, {
        status,
        isOfficial: makeOfficial ? true : page.isOfficial,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `pages/${page.id}`);
    }
  };

  const handleResolveReport = async (rep: ReportItem, status: 'resolved' | 'dismissed', removeTarget = false) => {
    try {
      if (removeTarget && rep.targetType === 'post') {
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
      {/* Clean back button when inspecting another civitas' profile */}
      {!isSelf && onBackFromMember && (
        <button
          type="button"
          onClick={onBackFromMember}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#585E75] dark:text-[#A4AAC2] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali
        </button>
      )}

      {/* Unified Full-Page Profile Card (identical for self & other civitas, zero clipping) */}
      <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl overflow-hidden">
        <div className="h-24 bg-pdti-gradient" />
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
              {canEditPhoto && (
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
              {isSelf ? (
                <>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => (showAdminEdit ? setShowAdminEdit(false) : openAdminEditForm())}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#3E4095]/10 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#D5B8FF] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {showAdminEdit ? 'Tutup Edit' : 'Edit Profil'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] cursor-pointer"
                  >
                    {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                    {isDark ? 'Terang' : 'Gelap'}
                  </button>
                  <button
                    type="button"
                    onClick={() => (canInstallPwa ? onInstallPwa() : setShowInstallHelp((v) => !v))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Pasang
                  </button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-[#C62C90] dark:text-[#F095CE] cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Keluar
                  </button>
                </>
              ) : (
                <>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => (showAdminEdit ? setShowAdminEdit(false) : openAdminEditForm())}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-[#3E4095] dark:text-[#D5B8FF] hover:bg-[#3E4095]/5 dark:hover:bg-[#673A94]/20 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {showAdminEdit ? 'Tutup Edit' : 'Edit Profil'}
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
                  <button
                    type="button"
                    onClick={() => onStartDm(activeProfile.uid, displayName)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold hover:opacity-95 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Kirim DM
                  </button>
                </>
              )}
            </div>
          </div>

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
          {canEditPhoto && showPhotoEditor && (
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

          {/* Admin inline Edit Profil form */}
          {isAdmin && showAdminEdit && (
            <form
              onSubmit={handleSaveAdminEdit}
              className="mb-4 p-4 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#3E4095] dark:text-[#C7CCFF]">
                  <ShieldCheck className="w-4 h-4" />
                  Edit Profil Civitas (Admin PDTI)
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
                      if (next !== 'staf' && editProdi === NON_PRODI_OPTION && next !== 'admin') {
                        setEditProdi(STUDY_PROGRAMS[0]);
                      }
                    }}
                    ariaLabel="Peran Utama"
                    buttonClassName="bg-white dark:bg-[#151824] rounded-lg"
                    options={[
                      { value: 'mahasiswa', label: 'Mahasiswa' },
                      { value: 'dosen', label: 'Dosen' },
                      { value: 'staf', label: 'Staf / Tendik' },
                      ...(activeProfile.role === 'admin'
                        ? [{ value: 'admin', label: 'Admin Pangkalan Data' }]
                        : []),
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
                      { value: NON_PRODI_OPTION, label: NON_PRODI_OPTION },
                      ...(!STUDY_PROGRAMS.includes(editProdi as (typeof STUDY_PROGRAMS)[number]) &&
                      editProdi !== NON_PRODI_OPTION &&
                      editProdi
                        ? [{ value: editProdi, label: editProdi }]
                        : []),
                    ]}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                      Jabatan / Unit Kerja
                    </span>
                    {editUnit && (
                      <button
                        type="button"
                        onClick={() => setEditUnit('')}
                        className="text-[11px] font-semibold text-[#C62C90] hover:underline cursor-pointer"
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
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
                    Angkatan (opsional)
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
              </div>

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
                      Beri akses Admin PDTI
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
              {activeProfile.verificationStatus === 'verified' && (
                <BadgeCheck className="w-4 h-4 text-[#3E4095] dark:text-[#9EA3F5] shrink-0" />
              )}
            </div>
            <div className="text-xs text-[#585E75] dark:text-[#9AA1BA]">
              {roleLabel(activeProfile.role)}
              {activeProfile.studyProgram ? ` · ${activeProfile.studyProgram}` : ''}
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
              {activeProfile.batchYear ? ` · Angkatan ${activeProfile.batchYear}` : ''}
            </div>
            {(activeProfile.staffUnit || hasAdminAccess(activeProfile) || activeProfile.claimStatus === 'unclaimed') && (
              <div className="text-xs font-medium text-[#673A94] dark:text-[#CFA6F7]">
                {[
                  activeProfile.staffUnit?.trim(),
                  hasAdminAccess(activeProfile) ? 'Admin PDTI' : '',
                  activeProfile.claimStatus === 'unclaimed' ? 'Belum diklaim pemilik akun' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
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
                    onClick={() => setEditingBio(false)}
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
                    title="Ubah bio"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-5 mt-4 pt-3 border-t border-[#EFF1F6] dark:border-[#212638] text-xs text-[#69708A] dark:text-[#8F96B2]">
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
        </div>
      </div>

      {/* Section Tabs (when viewing self, show full controls; when viewing someone else, show their Kiriman cleanly) */}
      {isSelf ? (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible pb-1">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setSection('admin')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                section === 'admin'
                  ? 'bg-pdti-gradient text-white'
                  : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin PDTI
              {pendingUsers.length + pendingPages.length + openReports.length > 0 && (
                <span className="font-mono tabular-nums">
                  ({pendingUsers.length + pendingPages.length + openReports.length})
                </span>
              )}
            </button>
          )}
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
      )}

      {/* Admin Moderation Panel (self & admin only) */}
      {isSelf && isAdmin && section === 'admin' && (
        <div className="space-y-4">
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
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-[#69708A] dark:text-[#8F96B2]">
                        Menunggu Diklaim ({unclaimedStaff.length})
                      </div>
                      {unclaimedStaff.map((u) => (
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
                                {u.studyProgram ? ` · ${u.studyProgram}` : ''}
                              </div>
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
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
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[#EFF1F6] dark:border-[#212638] space-y-2.5">
                  <div className="text-xs font-bold text-[#111322] dark:text-[#F1F3FA]">
                    Antrean Verifikasi &amp; Klaim ({pendingUsers.length})
                  </div>
                  {pendingUsers.length === 0 ? (
                    <div className="text-sm text-[#585E75] dark:text-[#9AA1BA] py-3 text-center">
                      Tidak ada antrean verifikasi civitas saat ini.
                    </div>
                  ) : (
                    pendingUsers.map((u) => {
                      const claimedTarget = u.claimedProfileId
                        ? allUsers.find((x) => x.uid === u.claimedProfileId)
                        : null;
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
                                {u.studyProgram ? ` · ${u.studyProgram}` : ''}
                              </div>
                              {(u.staffUnit || u.faculty) && (
                                <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                                  {[u.staffUnit?.trim(), u.faculty?.trim()].filter(Boolean).join(' · ')}
                                </div>
                              )}
                              {claimedTarget && (
                                <div className="text-xs font-semibold text-[#673A94] dark:text-[#CFA6F7] mt-0.5">
                                  Meminta klaim profil: {claimedTarget.displayName}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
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
                        Buat otomatis Rektorat USY, PDTI USY, BEM USY, dan 8 HMJ Prodi sekaligus.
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
                            <div className="min-w-0">
                              <div className="text-xs font-bold flex items-center gap-1 truncate">
                                <span className="truncate">{pg.name}</span>
                                {pg.isOfficial && (
                                  <BadgeCheck className="w-3.5 h-3.5 text-[#3E4095] dark:text-[#9EA3F5] shrink-0" />
                                )}
                              </div>
                              <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                                {pg.category} &middot; {count > 0 ? `${count} pengelola` : 'Belum ada pengelola'}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenPage(pg.id)}
                              className="px-3 py-1.5 rounded-lg bg-[#3E4095]/10 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#D5B8FF] text-xs font-semibold shrink-0 cursor-pointer"
                            >
                              Atur
                            </button>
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
                        Pelapor: <strong>{rep.reporterName}</strong> &middot; Jenis: {rep.targetType}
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

      {/* Member Directory (self only) */}
      {isSelf && section === 'direktori' && (
        <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl divide-y divide-[#EFF1F6] dark:divide-[#212638]">
          {verifiedDirectory.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#585E75] dark:text-[#9AA1BA]">
              Belum ada civitas terverifikasi lainnya.
            </div>
          ) : (
            verifiedDirectory.map((member) => (
              <div key={member.uid} className="p-4 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onOpenProfile(member.uid, member.displayName)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left hover:opacity-85 transition-opacity cursor-pointer"
                >
                  <UserAvatar
                    name={member.displayName}
                    role={member.role}
                    photoUrl={member.photoUrl}
                    className="w-10 h-10"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate hover:text-[#3E4095] dark:hover:text-[#A8ADF7]">
                      {member.displayName}
                    </div>
                    <div className="text-xs text-[#69708A] dark:text-[#8F96B2] truncate">
                      {roleLabel(member.role)}
                      {member.studyProgram ? ` · ${member.studyProgram}` : ''}
                      {member.staffUnit ? ` · ${member.staffUnit}` : ''}
                      {member.claimStatus === 'unclaimed' ? ' · Belum diklaim' : ''}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => onOpenProfile(member.uid, member.displayName, true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-[#3E4095] dark:text-[#D5B8FF] text-xs font-semibold cursor-pointer"
                      title="Edit profil"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                  )}
                  {member.uid !== currentUser.uid && (
                    <button
                      type="button"
                      onClick={() => onStartDm(member.uid, member.displayName)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3E4095]/10 dark:bg-[#673A94]/25 text-[#3E4095] dark:text-[#D5B8FF] text-xs font-semibold cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      DM
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Kiriman / Tersimpan (always shown for other members; tab-controlled for self) */}
      {(!isSelf || section === 'kiriman' || section === 'tersimpan') && (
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
            ))
          )}
        </div>
      )}
    </div>
  );
}
