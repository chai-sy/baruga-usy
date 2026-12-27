import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  Sun,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ADMIN_EMAIL,
  CLASS_GROUPS,
  DEV_DEFAULT_ID,
  DEV_DISPLAY_NAME,
  HERO_CAMPUS_PHOTO,
  LOGO_BARUGA,
  LOGO_USY,
  makeNimRegistryKey,
  NON_PRODI_OPTION,
  roleLabel,
  STUDY_PROGRAMS,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { UserProfile, UserRole } from '../types';
import { UserAvatar } from './UserAvatar';
import { SelectDropdown } from './ui/SelectDropdown';

interface AuthGateProps {
  authUser: User | null;
  profile: UserProfile | null;
  authLoading: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRefreshProfile: () => Promise<void>;
  isDark: boolean;
  onToggleTheme: () => void;
  authError: string;
  wallReason?: string;
  heroBannerUrl?: string;
  onClose?: () => void;
}

export function AuthGate({
  authUser,
  profile,
  authLoading,
  onSignIn,
  onSignOut,
  onRefreshProfile,
  isDark,
  onToggleTheme,
  authError,
  wallReason,
  heroBannerUrl,
  onClose,
}: AuthGateProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [heroError, setHeroError] = useState(false);
  const [editingRejected, setEditingRejected] = useState(false);

  const isBootstrappedAdmin = Boolean(
    authUser?.emailVerified && authUser?.email === ADMIN_EMAIL
  );

  const [displayName, setDisplayName] = useState(
    isBootstrappedAdmin ? DEV_DISPLAY_NAME : profile?.displayName || authUser?.displayName || ''
  );
  const [role, setRole] = useState<'mahasiswa' | 'dosen' | 'staf' | 'admin'>(
    profile?.role === 'dosen' || profile?.role === 'staf' || profile?.role === 'mahasiswa' || profile?.role === 'admin'
      ? profile.role
      : isBootstrappedAdmin
      ? 'admin'
      : 'mahasiswa'
  );
  const [studyProgram, setStudyProgram] = useState<string>(
    profile?.studyProgram || (isBootstrappedAdmin ? NON_PRODI_OPTION : STUDY_PROGRAMS[0])
  );
  const [staffUnit, setStaffUnit] = useState<string>(
    isBootstrappedAdmin ? '' : profile?.staffUnit || ''
  );
  const [nimNidn, setNimNidn] = useState(
    isBootstrappedAdmin ? DEV_DEFAULT_ID : profile?.nimNidn || ''
  );
  const [batchYear, setBatchYear] = useState(profile?.batchYear || String(new Date().getFullYear()));
  const [classGroup, setClassGroup] = useState(profile?.classGroup || 'A');
  const [bio, setBio] = useState(profile?.bio || '');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Claim pre-created Dosen / Tendik profile state
  const [showClaimPicker, setShowClaimPicker] = useState(false);
  const [unclaimedProfiles, setUnclaimedProfiles] = useState<UserProfile[]>([]);
  const [loadingUnclaimed, setLoadingUnclaimed] = useState(false);
  const [claimSearch, setClaimSearch] = useState('');
  const [selectedClaim, setSelectedClaim] = useState<UserProfile | null>(null);

  React.useEffect(() => {
    if (isBootstrappedAdmin) {
      setDisplayName(DEV_DISPLAY_NAME);
      setRole('admin');
      setStudyProgram(NON_PRODI_OPTION);
      setStaffUnit('');
      setNimNidn(DEV_DEFAULT_ID);
      if (profile) setBio(profile.bio || '');
      return;
    }
    if (profile) {
      setDisplayName(profile.displayName);
      if (profile.role === 'dosen' || profile.role === 'staf' || profile.role === 'mahasiswa') {
        setRole(profile.role);
      }
      setStudyProgram(profile.studyProgram || STUDY_PROGRAMS[0]);
      setStaffUnit(profile.staffUnit || '');
      setNimNidn(profile.nimNidn);
      setBatchYear(profile.batchYear);
      setClassGroup(profile.classGroup || 'A');
      setBio(profile.bio);
    } else if (authUser?.displayName && role === 'mahasiswa') {
      setDisplayName((prev) => prev || authUser.displayName || '');
    }
  }, [profile, authUser, isBootstrappedAdmin]);

  React.useEffect(() => {
    setHeroError(false);
  }, [heroBannerUrl]);

  const loadUnclaimedProfiles = async () => {
    if (!authUser) return;
    setLoadingUnclaimed(true);
    try {
      const q = query(
        collection(db, 'users'),
        where('claimStatus', '==', 'unclaimed'),
        limit(150)
      );
      const snap = await getDocs(q);
      setUnclaimedProfiles(snap.docs.map((d) => d.data() as UserProfile));
    } catch {
      setUnclaimedProfiles([]);
    } finally {
      setLoadingUnclaimed(false);
    }
  };

  React.useEffect(() => {
    if (authUser && (!profile || editingRejected) && !isBootstrappedAdmin) {
      loadUnclaimedProfiles();
    }
  }, [authUser?.uid, Boolean(profile), editingRejected, isBootstrappedAdmin]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) return;
    setFormError('');

    const isClaimRole = !isBootstrappedAdmin && (role === 'dosen' || role === 'staf');
    const normalizeId = (val: string) => val.replace(/\s+/g, '').toLowerCase();

    let cleanName = displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMax);
    let cleanProdi = studyProgram.trim().slice(0, VALIDATION_LIMITS.studyProgramMax);
    let cleanUnit = staffUnit.trim().slice(0, 80);
    let cleanNim = nimNidn.trim().slice(0, VALIDATION_LIMITS.nimNidnMax);
    const cleanBatch = batchYear.trim().slice(0, VALIDATION_LIMITS.batchYearMax);
    const cleanClassGroup = role === 'mahasiswa' ? classGroup.trim().slice(0, 20) || 'A' : '';
    const cleanBio = bio.trim().slice(0, VALIDATION_LIMITS.bioMax);

    if (isBootstrappedAdmin) {
      cleanName = DEV_DISPLAY_NAME;
      cleanProdi = NON_PRODI_OPTION;
      cleanUnit = '';
      cleanNim = DEV_DEFAULT_ID;
    } else if (isClaimRole) {
      if (!selectedClaim) {
        setFormError(
          `Pilih nama Anda dari daftar profil ${role === 'dosen' ? 'Dosen' : 'Staf / Tendik'} terlebih dahulu untuk mengklaim akun.`
        );
        return;
      }
      if (!cleanNim) {
        setFormError(`Masukkan ${role === 'dosen' ? 'NUPTK' : 'ID Pegawai / NIP'} Anda untuk memverifikasi klaim profil.`);
        return;
      }
      const expectedId = normalizeId(selectedClaim.nimNidn || '');
      if (expectedId && expectedId !== '-' && normalizeId(cleanNim) !== expectedId) {
        setFormError(
          `${role === 'dosen' ? 'NUPTK' : 'ID Pegawai'} yang Anda masukkan tidak sesuai dengan profil terpilih. Silakan periksa kembali atau hubungi dev-01.`
        );
        return;
      }
      cleanName = selectedClaim.displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMax);
      cleanProdi = (selectedClaim.studyProgram || NON_PRODI_OPTION).trim().slice(0, VALIDATION_LIMITS.studyProgramMax);
      cleanUnit = (selectedClaim.staffUnit || '').trim().slice(0, 80);
      cleanNim = selectedClaim.nimNidn && selectedClaim.nimNidn !== '-' ? selectedClaim.nimNidn : cleanNim;
    } else {
      if (cleanName.length < 2 || cleanProdi.length < 2 || cleanNim.length < 3) {
        setFormError('Mohon lengkapi nama lengkap, program studi, dan NIM.');
        return;
      }
      if (!/^\d{4}$/.test(cleanBatch)) {
        setFormError('Angkatan harus terdiri dari 4 digit tahun (contoh: 2024).');
        return;
      }
    }

    setSubmitting(true);
    try {
      // Anti-duplikasi & anti-akses akun teman untuk Mahasiswa lewat nim_registry
      if (!isBootstrappedAdmin && role === 'mahasiswa') {
        const nimKey = makeNimRegistryKey(cleanNim);
        if (nimKey.length < 3) {
          setFormError('NIM tidak valid. Gunakan huruf/angka tanpa simbol khusus.');
          setSubmitting(false);
          return;
        }
        try {
          const nimSnap = await getDoc(doc(db, 'nim_registry', nimKey));
          if (nimSnap.exists()) {
            const ownerUid = nimSnap.data()?.uid as string | undefined;
            if (ownerUid && ownerUid !== authUser.uid) {
              setFormError(
                'NIM ini sudah terdaftar pada akun Google lain. Jika Anda pemilik sah NIM ini, silakan hubungi dev-01 untuk reset akun.'
              );
              setSubmitting(false);
              return;
            }
          }
        } catch (err) {
          console.error('NIM registry check error:', err);
          setFormError('Gagal memverifikasi ketersediaan NIM. Pastikan koneksi stabil lalu coba lagi.');
          setSubmitting(false);
          return;
        }
      }

      if (profile && profile.verificationStatus === 'rejected') {
        await updateDoc(doc(db, 'users', authUser.uid), {
          displayName: cleanName,
          faculty: '',
          studyProgram: cleanProdi,
          nimNidn: cleanNim,
          batchYear: role === 'mahasiswa' ? cleanBatch : '',
          classGroup: cleanClassGroup,
          bio: cleanBio,
          claimedProfileId: selectedClaim?.uid || profile.claimedProfileId || '',
          verificationStatus: 'pending',
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        });
        setEditingRejected(false);
      } else {
        const assignedRole: UserRole = isBootstrappedAdmin ? 'admin' : role;
        const batch = writeBatch(db);
        batch.set(doc(db, 'users', authUser.uid), {
          uid: authUser.uid,
          displayName: cleanName,
          role: assignedRole,
          faculty: '',
          studyProgram: isBootstrappedAdmin ? NON_PRODI_OPTION : cleanProdi,
          staffUnit: isBootstrappedAdmin ? '' : cleanUnit,
          isAdmin: isBootstrappedAdmin,
          nimNidn: cleanNim,
          batchYear: assignedRole === 'mahasiswa' ? cleanBatch : '',
          classGroup: assignedRole === 'mahasiswa' ? cleanClassGroup : '',
          bio: cleanBio,
          photoUrl: isBootstrappedAdmin ? '' : selectedClaim?.photoUrl || '',
          claimedProfileId: selectedClaim?.uid || '',
          verificationStatus: isBootstrappedAdmin ? 'verified' : 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (!isBootstrappedAdmin && assignedRole === 'mahasiswa') {
          const nimKey = makeNimRegistryKey(cleanNim);
          batch.set(doc(db, 'nim_registry', nimKey), {
            uid: authUser.uid,
            createdAt: serverTimestamp(),
          });
        }
        if (authUser.email) {
          batch.set(doc(db, 'users_private', authUser.uid), {
            uid: authUser.uid,
            email: authUser.email,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await onRefreshProfile();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${authUser.uid}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F7FA] dark:bg-[#0C0E17]">
        <div className="flex flex-col items-center gap-4">
          <img src={LOGO_BARUGA} alt="Baruga USY" className="w-12 h-12 object-contain rounded-xl" />
          <div className="text-sm font-medium text-[#585E75] dark:text-[#A4AAC2]">
            Menyiapkan Baruga USY...
          </div>
        </div>
      </div>
    );
  }

  // State 1: Signed out -> Clean editorial welcome & Google Sign-In
  if (!authUser) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F6F7FA] dark:bg-[#0C0E17] text-[#111322] dark:text-[#F1F3FA]">
        <header className="w-full max-w-6xl mx-auto px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E7F0] dark:border-[#262B3D] bg-white dark:bg-[#151824] text-xs font-semibold hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Linimasa
              </button>
            )}
            <div className="flex items-center gap-2">
              <img src={LOGO_BARUGA} alt="Logo Baruga USY" className="w-8 h-8 object-contain rounded-lg" />
              <span className="text-lg font-extrabold tracking-tight whitespace-nowrap">
                <span className="text-pdti-gradient">Baruga</span> USY
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Ubah mode tampilan"
            className="p-2.5 rounded-xl border border-[#E4E7F0] dark:border-[#262B3D] bg-white dark:bg-[#151824] text-[#454B63] dark:text-[#C7CCE0] hover:border-[#673A94]/40 transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-5 py-6 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            {wallReason && (
              <div className="px-4 py-3 rounded-xl bg-[#673A94]/10 dark:bg-[#673A94]/25 border border-[#673A94]/20 text-xs font-semibold text-[#4B2770] dark:text-[#E2C2FF]">
                Masuk atau aktifkan akun civitas USY untuk {wallReason}.
              </div>
            )}

            <div className="flex items-center gap-3">
              <img
                src={LOGO_USY}
                alt="Logo Universitas Syekh Yusuf Al Makassari Gowa"
                className="w-14 h-14 object-contain shrink-0"
              />
              <div className="text-xs leading-snug text-[#585E75] dark:text-[#A4AAC2]">
                <div className="font-semibold text-[#111322] dark:text-[#F1F3FA]">
                  Universitas Syekh Yusuf Al Makassari Gowa
                </div>
                <div>Inisiatif Jejaring Internal &middot; Didukung identitas PDTI USY</div>
              </div>
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-[1.12] [text-wrap:balance]">
              Ruang kampus <span className="text-pdti-gradient">terpadu</span> untuk civitas USY.
            </h1>

            <p className="text-base text-[#4F556D] dark:text-[#AEB4CC] leading-relaxed max-w-xl">
              Terhubung lewat linimasa civitas, Laman prodi dan UKM, diskusi kelas, pesan langsung, jadwal kuliah mingguan, serta kalkulator IPK—ringan dibuka dari browser ponsel.
            </p>

            <div className="space-y-3 pt-1">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-3 px-6 py-3.5 rounded-xl bg-pdti-gradient text-white text-sm font-semibold shadow-sm hover:opacity-95 active:scale-[0.99] transition-all disabled:opacity-60 cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1H12v2.9h5.35c-.23 1.5-1.74 4.4-5.35 4.4-3.22 0-5.85-2.67-5.85-5.95S8.78 6.5 12 6.5c1.83 0 3.06.78 3.76 1.45l2.57-2.48C16.68 3.93 14.55 3 12 3 7.03 3 3 7.03 3 12s4.03 9 9 9c5.2 0 8.64-3.65 8.64-8.8 0-.59-.06-1.04-.29-1.1z"
                  />
                </svg>
                {signingIn ? 'Menghubungkan...' : 'Masuk dengan Akun Google'}
              </button>
              {authError && (
                <p className="text-sm text-[#C02652] dark:text-[#FF85A6] font-medium">
                  {authError}
                </p>
              )}
              <p className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                Akses interaksi dibuka setelah verifikasi identitas oleh Pangkalan Data USY. Gratis &amp; tanpa APK.
              </p>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative rounded-2xl overflow-hidden border border-[#E4E7F0] dark:border-[#262B3D] bg-[#1D2033] aspect-[16/11] lg:aspect-[4/3]">
              {!heroError ? (
                <img
                  src={heroBannerUrl || HERO_CAMPUS_PHOTO}
                  alt="Suasana halaman kampus Universitas Syekh Yusuf Al Makassari Gowa"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-pdti-gradient flex items-center justify-center p-8 text-white">
                  <img src={LOGO_BARUGA} alt="Baruga USY" className="w-24 h-24 object-contain opacity-95 rounded-2xl" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0C0E17]/85 via-[#0C0E17]/20 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 text-white space-y-1">
                <div className="text-xs font-medium text-white/80">
                  8 Program Studi &middot; Dosen, Staf &amp; Mahasiswa
                </div>
                <div className="text-lg sm:text-xl font-bold tracking-tight">
                  Satu tautan untuk keseharian kampus USY
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // State 2: Signed in, no profile yet (or editing a rejected submission)
  if (!profile || (profile.verificationStatus === 'rejected' && editingRejected)) {
    const idFieldLabel =
      role === 'admin' ? 'ID Developer' : role === 'dosen' ? 'NUPTK' : role === 'staf' ? 'ID Pegawai / NIP' : 'NIM';
    const idFieldPlaceholder =
      role === 'admin' ? 'DEV-BARUGA' : role === 'dosen' ? '16 digit NUPTK' : role === 'staf' ? 'ID / NIP pegawai' : '220xxxxxxx';

    return (
      <div className="min-h-screen bg-[#F6F7FA] dark:bg-[#0C0E17] text-[#111322] dark:text-[#F1F3FA] py-8 px-4">
        <div className="max-w-lg mx-auto space-y-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {onClose && editingRejected && (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E7F0] dark:border-[#262B3D] bg-white dark:bg-[#151824] text-xs font-semibold cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Linimasa
                </button>
              )}
              <img src={LOGO_BARUGA} alt="Baruga USY" className="w-8 h-8 object-contain rounded-lg" />
              <span className="font-extrabold text-base tracking-tight">
                <span className="text-pdti-gradient">Baruga</span> USY
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label="Ubah tema"
                className="p-2 rounded-lg border border-[#E4E7F0] dark:border-[#262B3D] bg-white dark:bg-[#151824] cursor-pointer"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E4E7F0] dark:border-[#262B3D] bg-white dark:bg-[#151824] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-6 space-y-5">
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold tracking-tight">
                {isBootstrappedAdmin
                  ? 'Aktifkan Profil Developer & Superuser'
                  : editingRejected
                  ? 'Perbarui Data Verifikasi Civitas'
                  : 'Lengkapi Identitas Civitas USY'}
              </h1>
              <p className="text-sm text-[#585E75] dark:text-[#A4AAC2]">
                {isBootstrappedAdmin
                  ? 'Akun ini ditetapkan khusus sebagai Developer dengan hak akses superuser penuh untuk mengelola sistem, verifikasi akun, dan serah terima Laman.'
                  : 'Data ini digunakan oleh Pangkalan Data USY untuk memverifikasi keanggotaan Anda sebelum membuka fitur interaksi.'}
              </p>
            </div>

            {!isBootstrappedAdmin && unclaimedProfiles.length > 0 && (
              <div className="rounded-xl border border-[#673A94]/25 bg-[#673A94]/6 dark:bg-[#673A94]/18 p-3.5 space-y-2.5">
                {selectedClaim ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar
                        name={selectedClaim.displayName}
                        role={selectedClaim.role}
                        photoUrl={selectedClaim.photoUrl}
                        className="w-9 h-9"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#4B2770] dark:text-[#E2C2FF] truncate">
                          Mengklaim: {selectedClaim.displayName}
                        </div>
                        <div className="text-[11px] text-[#585E75] dark:text-[#A4AAC2] truncate">
                          {roleLabel(selectedClaim.role)} &middot; {selectedClaim.studyProgram}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedClaim(null)}
                      className="p-1.5 rounded-lg text-[#585E75] hover:bg-white/60 dark:hover:bg-[#1E2233] cursor-pointer shrink-0"
                      title="Batalkan klaim"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowClaimPicker((v) => !v)}
                      className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <UserCheck className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#4B2770] dark:text-[#E2C2FF]">
                            Dosen atau Staf / Tendik? Klaim Profil Anda
                          </div>
                          <div className="text-[11px] text-[#585E75] dark:text-[#A4AAC2]">
                            {unclaimedProfiles.length} profil sudah disiapkan Pangkalan Data USY.
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-[#673A94] dark:text-[#CFA6F7] shrink-0">
                        {showClaimPicker ? 'Tutup' : 'Cari'}
                      </span>
                    </button>

                    {showClaimPicker && (
                      <div className="space-y-2 pt-1">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-[#69708A] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={claimSearch}
                            onChange={(e) => setClaimSearch(e.target.value)}
                            placeholder="Cari nama, prodi, atau jabatan..."
                            className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] focus:outline-none"
                          />
                        </div>
                        <div className="max-h-48 overflow-y-auto space-y-1.5">
                          {loadingUnclaimed ? (
                            <div className="text-xs text-[#69708A] py-2 text-center">Memuat...</div>
                          ) : (
                            unclaimedProfiles
                              .filter((p) => {
                                const q = claimSearch.trim().toLowerCase();
                                if (!q) return true;
                                return `${p.displayName} ${p.studyProgram} ${p.staffUnit || ''}`
                                  .toLowerCase()
                                  .includes(q);
                              })
                              .map((p) => (
                                <button
                                  key={p.uid}
                                  type="button"
                                  onClick={() => {
                                    setSelectedClaim(p);
                                    if (p.role === 'dosen' || p.role === 'staf') setRole(p.role);
                                    setDisplayName(p.displayName);
                                    setStudyProgram(p.studyProgram || STUDY_PROGRAMS[0]);
                                    setStaffUnit(p.staffUnit || '');
                                    setNimNidn('');
                                    setBio(p.bio || '');
                                    setShowClaimPicker(false);
                                  }}
                                  className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] hover:border-[#673A94]/50 text-left cursor-pointer"
                                >
                                  <UserAvatar
                                    name={p.displayName}
                                    role={p.role}
                                    photoUrl={p.photoUrl}
                                    className="w-8 h-8"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-bold truncate">{p.displayName}</div>
                                    <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                                      {roleLabel(p.role)}
                                      {p.studyProgram ? ` · ${p.studyProgram}` : ''}
                                      {p.staffUnit ? ` · ${p.staffUnit}` : ''}
                                    </div>
                                  </div>
                                  <span className="text-[11px] font-semibold text-[#673A94] dark:text-[#CFA6F7] shrink-0">
                                    Pilih
                                  </span>
                                </button>
                              ))
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              {isBootstrappedAdmin ? (
                <>
                  <div className="px-4 py-3 rounded-xl border border-[#673A94]/25 bg-[#673A94]/6 dark:bg-[#673A94]/18 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-[#585E75] dark:text-[#A4AAC2]">Nama Permanen</div>
                      <div className="text-sm font-extrabold text-[#111322] dark:text-[#F1F3FA]">
                        {DEV_DISPLAY_NAME}
                      </div>
                    </div>
                    <Lock className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7]" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                      Bio Singkat (Opsional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={VALIDATION_LIMITS.bioMax}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="Pengelola teknis Baruga USY..."
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#FAFBFD] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40 resize-none"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                      Peran Utama
                    </label>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F0F2F7] dark:bg-[#0F121D]">
                      {([
                        ['mahasiswa', 'Mahasiswa'],
                        ['dosen', 'Dosen'],
                        ['staf', 'Staf / Tendik'],
                      ] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setRole(key);
                            setFormError('');
                            setClaimSearch('');
                            if (key === 'dosen' || key === 'staf') {
                              setSelectedClaim(null);
                              setDisplayName('');
                              setNimNidn('');
                              setStaffUnit('');
                              setShowClaimPicker(true);
                              if (unclaimedProfiles.length === 0) {
                                loadUnclaimedProfiles();
                              }
                            } else {
                              setSelectedClaim(null);
                              setShowClaimPicker(false);
                              setDisplayName(authUser.displayName || '');
                              if (studyProgram === NON_PRODI_OPTION) {
                                setStudyProgram(STUDY_PROGRAMS[0]);
                              }
                            }
                          }}
                          className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                            role === key
                              ? 'bg-white dark:bg-[#1E2233] text-[#3E4095] dark:text-[#C9CEFF] shadow-xs'
                              : 'text-[#585E75] dark:text-[#9AA1BA]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {role === 'dosen' || role === 'staf' ? (
                    (() => {
                      const roleClaims = unclaimedProfiles.filter((p) => p.role === role);
                      const filteredClaims = roleClaims.filter((p) => {
                        const q = claimSearch.trim().toLowerCase();
                        if (!q) return true;
                        return `${p.displayName} ${p.studyProgram} ${p.staffUnit || ''}`
                          .toLowerCase()
                          .includes(q);
                      });

                      return (
                        <>
                          <div className="space-y-1.5">
                            <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                              Klaim Profil {role === 'dosen' ? 'Dosen' : 'Staf / Tendik'}
                            </label>

                            {selectedClaim ? (
                              <div className="rounded-xl border border-[#673A94]/30 bg-[#673A94]/6 dark:bg-[#673A94]/18 p-3 space-y-2.5">
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <UserAvatar
                                      name={selectedClaim.displayName}
                                      role={selectedClaim.role}
                                      photoUrl={selectedClaim.photoUrl}
                                      className="w-10 h-10"
                                    />
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold text-[#4B2770] dark:text-[#E2C2FF] truncate">
                                        {selectedClaim.displayName}
                                      </div>
                                      <div className="text-[11px] text-[#585E75] dark:text-[#A4AAC2] truncate">
                                        {roleLabel(selectedClaim.role)}
                                        {selectedClaim.studyProgram && selectedClaim.studyProgram !== NON_PRODI_OPTION
                                          ? ` · ${selectedClaim.studyProgram}`
                                          : ''}
                                      </div>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedClaim(null);
                                      setDisplayName('');
                                      setNimNidn('');
                                      setShowClaimPicker(true);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-[#1E2233] text-[11px] font-semibold text-[#673A94] dark:text-[#CFA6F7] hover:bg-white cursor-pointer shrink-0"
                                  >
                                    Ganti
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 gap-1.5 pt-2 border-t border-[#673A94]/15 text-[11px]">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[#585E75] dark:text-[#A4AAC2]">Program Studi</span>
                                    <span className="font-semibold text-right inline-flex items-center gap-1">
                                      <Lock className="w-3 h-3 opacity-60" />
                                      {selectedClaim.studyProgram || NON_PRODI_OPTION}
                                    </span>
                                  </div>
                                  {selectedClaim.staffUnit && (
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[#585E75] dark:text-[#A4AAC2]">Jabatan / Unit</span>
                                      <span className="font-semibold text-right inline-flex items-center gap-1">
                                        <Lock className="w-3 h-3 opacity-60" />
                                        {selectedClaim.staffUnit}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowClaimPicker((v) => !v);
                                    if (!showClaimPicker && unclaimedProfiles.length === 0) {
                                      loadUnclaimedProfiles();
                                    }
                                  }}
                                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#FAFBFD] dark:bg-[#0F121D] text-sm text-left cursor-pointer hover:border-[#673A94]/40"
                                >
                                  <span className="flex items-center gap-2 text-[#585E75] dark:text-[#9AA1BA] min-w-0 truncate">
                                    <UserCheck className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
                                    {loadingUnclaimed
                                      ? 'Memuat daftar profil...'
                                      : `Pilih nama Anda (${roleClaims.length} tersedia)`}
                                  </span>
                                  <ChevronDown
                                    className={`w-4 h-4 text-[#69708A] shrink-0 transition-transform ${
                                      showClaimPicker ? 'rotate-180' : ''
                                    }`}
                                  />
                                </button>

                                {showClaimPicker && (
                                  <div className="rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#121520] p-2.5 space-y-2 shadow-sm">
                                    <div className="relative">
                                      <Search className="w-3.5 h-3.5 text-[#69708A] absolute left-3 top-1/2 -translate-y-1/2" />
                                      <input
                                        type="text"
                                        value={claimSearch}
                                        onChange={(e) => setClaimSearch(e.target.value)}
                                        placeholder="Ketik nama, prodi, atau jabatan..."
                                        className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#E4E7F0] dark:border-[#262B3D] bg-[#FAFBFD] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/30"
                                      />
                                    </div>

                                    {loadingUnclaimed ? (
                                      <div className="py-4 text-center text-xs text-[#69708A]">
                                        Memuat profil {role === 'dosen' ? 'Dosen' : 'Staf / Tendik'}...
                                      </div>
                                    ) : filteredClaims.length === 0 ? (
                                      <div className="p-3 rounded-lg bg-[#F6F7FA] dark:bg-[#0F121D] text-xs text-[#585E75] dark:text-[#A4AAC2] flex items-start gap-2 leading-relaxed">
                                        <AlertCircle className="w-4 h-4 shrink-0 text-[#673A94] mt-0.5" />
                                        <span>
                                          {roleClaims.length === 0
                                            ? `Belum ada profil ${role === 'dosen' ? 'Dosen' : 'Staf / Tendik'} yang siap diklaim. Silakan hubungi dev-01 untuk menambahkan profil Anda.`
                                            : 'Nama tidak ditemukan. Coba kata kunci lain.'}
                                        </span>
                                      </div>
                                    ) : (
                                      <div className="max-h-52 overflow-y-auto space-y-1 pr-0.5">
                                        {filteredClaims.map((p) => (
                                          <button
                                            key={p.uid}
                                            type="button"
                                            onClick={() => {
                                              setSelectedClaim(p);
                                              setDisplayName(p.displayName);
                                              setStudyProgram(p.studyProgram || NON_PRODI_OPTION);
                                              setStaffUnit(p.staffUnit || '');
                                              setNimNidn('');
                                              setBio(p.bio || '');
                                              setShowClaimPicker(false);
                                              setFormError('');
                                            }}
                                            className="w-full flex items-center gap-2.5 p-2 rounded-lg border border-transparent hover:border-[#673A94]/30 hover:bg-[#673A94]/5 dark:hover:bg-[#673A94]/15 text-left cursor-pointer"
                                          >
                                            <UserAvatar
                                              name={p.displayName}
                                              role={p.role}
                                              photoUrl={p.photoUrl}
                                              className="w-8 h-8"
                                            />
                                            <div className="min-w-0 flex-1">
                                              <div className="text-xs font-bold truncate">{p.displayName}</div>
                                              <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                                                {p.studyProgram && p.studyProgram !== NON_PRODI_OPTION
                                                  ? p.studyProgram
                                                  : roleLabel(p.role)}
                                                {p.staffUnit ? ` · ${p.staffUnit}` : ''}
                                              </div>
                                            </div>
                                            <span className="text-[11px] font-semibold text-[#673A94] dark:text-[#CFA6F7] shrink-0">
                                              Klaim
                                            </span>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                              Nama, prodi, dan jabatan dikunci sesuai pangkalan data kampus. Perubahan hanya dapat dilakukan oleh {DEV_DISPLAY_NAME}.
                            </p>
                          </div>

                          {selectedClaim && (
                            <div className="space-y-1.5">
                              <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                                Konfirmasi {idFieldLabel}
                              </label>
                              <input
                                type="text"
                                required
                                maxLength={VALIDATION_LIMITS.nimNidnMax}
                                value={nimNidn}
                                onChange={(e) => setNimNidn(e.target.value)}
                                placeholder={`Masukkan ${idFieldLabel} untuk verifikasi`}
                                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#FAFBFD] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40"
                              />
                              <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                                Demi keamanan, nomor identitas harus cocok dengan profil yang dipilih.
                              </p>
                            </div>
                          )}
                        </>
                      );
                    })()
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                          Nama Lengkap
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={VALIDATION_LIMITS.displayNameMax}
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Contoh: Muhammad Fajar Hidayat"
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#FAFBFD] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40"
                        />
                        <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                          Gunakan nama asli. Nama tidak dapat diubah setelah akun dibuat.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1.5 sm:col-span-1">
                          <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                            NIM
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={VALIDATION_LIMITS.nimNidnMax}
                            value={nimNidn}
                            onChange={(e) => setNimNidn(e.target.value)}
                            placeholder="220xxxxxxx"
                            className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#FAFBFD] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                            Angkatan
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={VALIDATION_LIMITS.batchYearMax}
                            value={batchYear}
                            onChange={(e) => setBatchYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
                            placeholder="2024"
                            className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#FAFBFD] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                            Kelas
                          </label>
                          <SelectDropdown
                            value={classGroup}
                            onChange={setClassGroup}
                            size="sm"
                            ariaLabel="Kelas"
                            buttonClassName="bg-[#FAFBFD] dark:bg-[#0F121D]"
                            options={CLASS_GROUPS.map((g) => ({ value: g, label: `Kelas ${g}` }))}
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                          Program Studi
                        </label>
                        <SelectDropdown
                          value={studyProgram}
                          onChange={setStudyProgram}
                          size="sm"
                          ariaLabel="Program Studi"
                          buttonClassName="bg-[#FAFBFD] dark:bg-[#0F121D]"
                          options={STUDY_PROGRAMS.map((prodi) => ({ value: prodi, label: prodi }))}
                        />
                      </div>

                      <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                        Satu NIM hanya dapat terhubung dengan satu akun Google untuk mencegah penyalahgunaan akun mahasiswa.
                      </p>
                    </>
                  )}

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                      Bio Singkat (Opsional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={VALIDATION_LIMITS.bioMax}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="Minat riset, organisasi, atau hal yang sedang ditekuni..."
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#FAFBFD] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40 resize-none"
                    />
                  </div>
                </>
              )}

              {formError && (
                <p className="text-xs font-medium text-[#C02652] dark:text-[#FF85A6] leading-relaxed">
                  {formError}
                </p>
              )}

              <div className="flex items-center gap-2 pt-1">
                {editingRejected && (
                  <button
                    type="button"
                    onClick={() => setEditingRejected(false)}
                    className="px-4 py-2.5 text-sm font-semibold rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] cursor-pointer"
                  >
                    Batal
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting || (!isBootstrappedAdmin && (role === 'dosen' || role === 'staf') && !selectedClaim)}
                  className="flex-1 py-3 px-4 rounded-xl bg-pdti-gradient text-white text-sm font-semibold hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : isBootstrappedAdmin
                    ? 'Aktifkan Akun dev-01'
                    : role === 'dosen' || role === 'staf'
                    ? 'Ajukan Klaim Profil'
                    : 'Kirim untuk Verifikasi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // State 3: Pending or Rejected verification screen
  const isRejected = profile.verificationStatus === 'rejected';

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F6F7FA] dark:bg-[#0C0E17] text-[#111322] dark:text-[#F1F3FA] p-5">
      <div className="w-full max-w-md bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E7F0] dark:border-[#262B3D] text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Linimasa
              </button>
            )}
            <img src={LOGO_BARUGA} alt="Baruga USY" className="w-7 h-7 object-contain rounded-lg" />
            <span className="font-extrabold text-sm">
              <span className="text-pdti-gradient">Baruga</span> USY
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Ubah tema"
            className="p-2 rounded-lg border border-[#E4E7F0] dark:border-[#262B3D] cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="space-y-3 text-center py-2">
          <div
            className={`mx-auto w-12 h-12 rounded-2xl flex items-center justify-center ${
              isRejected
                ? 'bg-[#C62C90]/12 text-[#C62C90] dark:text-[#F095CE]'
                : 'bg-[#3E4095]/12 text-[#3E4095] dark:text-[#A8ADF7]'
            }`}
          >
            {isRejected ? <XCircle className="w-6 h-6" /> : <Clock3 className="w-6 h-6" />}
          </div>
          <h1 className="text-xl font-bold tracking-tight">
            {isRejected ? 'Verifikasi Perlu Diperbaiki' : 'Menunggu Verifikasi Pangkalan Data'}
          </h1>
          <p className="text-sm text-[#585E75] dark:text-[#A4AAC2] leading-relaxed">
            {isRejected
              ? profile.rejectionReason ||
                'Data yang Anda kirim belum sesuai dengan data civitas USY. Silakan periksa dan kirim ulang.'
              : 'Terima kasih telah mendaftar. Demi menjaga keamanan komunitas Baruga USY, fitur interaksi dibuka setelah akun Anda disetujui Admin Pangkalan Data USY.'}
          </p>
        </div>

        <div className="rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E8EAF2] dark:border-[#24293B] p-4 space-y-2 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-[#69708A] dark:text-[#8F96B2]">Nama</span>
            <span className="font-semibold text-right">{profile.displayName}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-[#69708A] dark:text-[#8F96B2]">Peran</span>
            <span className="font-medium text-right">
              {roleLabel(profile.role)}
              {profile.staffUnit ? ` · ${profile.staffUnit}` : ''}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-[#69708A] dark:text-[#8F96B2]">
              {profile.role === 'dosen' ? 'NUPTK' : profile.role === 'staf' ? 'ID Pegawai' : 'NIM'}
            </span>
            <span className="font-mono tabular-nums font-medium">{profile.nimNidn}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-[#69708A] dark:text-[#8F96B2]">Program Studi</span>
            <span className="font-medium text-right">{profile.studyProgram}</span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {isRejected ? (
            <button
              type="button"
              onClick={() => setEditingRejected(true)}
              className="w-full py-2.5 px-4 rounded-xl bg-pdti-gradient text-white text-sm font-semibold cursor-pointer"
            >
              Perbaiki &amp; Kirim Ulang
            </button>
          ) : (
            <button
              type="button"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await onRefreshProfile();
                } finally {
                  setRefreshing(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-pdti-gradient text-white text-sm font-semibold hover:opacity-95 transition-opacity disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              Cek Status Verifikasi
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-sm font-medium text-[#454B63] dark:text-[#C7CCE0] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Keluar Akun
          </button>
        </div>

        <div className="flex items-center justify-center gap-1.5 text-xs text-[#69708A] dark:text-[#8F96B2]">
          <CheckCircle2 className="w-3.5 h-3.5 text-[#3E4095] dark:text-[#9EA3F5]" />
          Dikelola oleh Pangkalan Data USY Gowa
        </div>
      </div>
    </div>
  );
}
