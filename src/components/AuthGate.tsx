import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Flag,
  Link2,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  Sun,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ADMIN_EMAIL,
  CLASS_GROUPS,
  DEV_DEFAULT_ID,
  DEV_DISPLAY_NAME,
  formatStudyProgramLabel,
  HERO_CAMPUS_PHOTO,
  LOGO_BARUGA,
  LOGO_USY,
  makeNimRegistryKey,
  NON_PRODI_OPTION,
  roleLabel,
  STUDENT_BATCH_YEARS,
  STUDY_PROGRAMS,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { ProfileInvite, UserProfile, UserRole } from '../types';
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
  heroBannerReady?: boolean;
  inviteToken?: string;
  onClearInvite?: () => void;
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
  heroBannerReady = true,
  inviteToken,
  onClearInvite,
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
  const [batchYear, setBatchYear] = useState(() => {
    const fallback = String(new Date().getFullYear());
    const valid = (STUDENT_BATCH_YEARS as readonly string[]).includes(fallback) ? fallback : '2024';
    return profile?.batchYear && (STUDENT_BATCH_YEARS as readonly string[]).includes(profile.batchYear)
      ? profile.batchYear
      : valid;
  });
  const [classGroup, setClassGroup] = useState(profile?.classGroup || 'A');
  const [bio, setBio] = useState(profile?.bio || '');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [showAbuseReport, setShowAbuseReport] = useState(false);
  const [abuseCopied, setAbuseCopied] = useState(false);

  // Single-use invite claim / activation state
  const [inviteStatus, setInviteStatus] = useState<'idle' | 'loading' | 'valid' | 'invalid'>('idle');
  const [inviteError, setInviteError] = useState('');
  const [activeInvite, setActiveInvite] = useState<ProfileInvite | null>(null);
  const [selectedClaim, setSelectedClaim] = useState<UserProfile | null>(null);
  const [activatingStudentInvite, setActivatingStudentInvite] = useState(false);
  const [studentInviteMsg, setStudentInviteMsg] = useState('');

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

  React.useEffect(() => {
    let cancelled = false;

    const loadInvitePreset = async () => {
      const token = (inviteToken || '').trim();
      const isPendingStudent = Boolean(
        profile && profile.role === 'mahasiswa' && profile.verificationStatus === 'pending' && !editingRejected
      );
      if (!authUser || (profile && !editingRejected && !isPendingStudent) || isBootstrappedAdmin || !token) {
        if (!token) {
          setInviteStatus('idle');
          setInviteError('');
          setActiveInvite(null);
        }
        return;
      }

      setInviteStatus('loading');
      setInviteError('');
      try {
        const invSnap = await getDoc(doc(db, 'profile_invites', token));
        if (cancelled) return;
        if (!invSnap.exists()) {
          setActiveInvite(null);
          setSelectedClaim(null);
          setInviteStatus('invalid');
          setInviteError(
            'Tautan undangan ini sudah digunakan, dicabut, atau tidak valid. Silakan minta tautan baru kepada dev-01 / PDTI.'
          );
          return;
        }
        const inv = invSnap.data() as ProfileInvite;
        if (inv.status !== 'active' || !inv.presetId) {
          setActiveInvite(null);
          setSelectedClaim(null);
          setInviteStatus('invalid');
          setInviteError(
            'Tautan undangan ini sudah digunakan, dicabut, atau tidak valid. Silakan minta tautan baru kepada dev-01 / PDTI.'
          );
          return;
        }

        // Direct single-use activation link for a pending student account
        if (inv.targetRole === 'mahasiswa') {
          if (inv.presetId !== authUser.uid) {
            setActiveInvite(null);
            setSelectedClaim(null);
            setInviteStatus('invalid');
            setInviteError(
              'Tautan undangan ini ditujukan untuk akun Google mahasiswa lain. Pastikan Anda masuk dengan email Google yang digunakan saat mendaftar.'
            );
            return;
          }
          setActiveInvite(inv);
          setSelectedClaim(null);
          setInviteStatus('valid');
          return;
        }

        const presetSnap = await getDoc(doc(db, 'users', inv.presetId));
        if (cancelled) return;
        if (!presetSnap.exists()) {
          setActiveInvite(null);
          setSelectedClaim(null);
          setInviteStatus('invalid');
          setInviteError(
            'Profil yang ditautkan pada undangan ini tidak ditemukan. Silakan hubungi dev-01 / PDTI.'
          );
          return;
        }
        const preset = presetSnap.data() as UserProfile;
        if (preset.claimStatus !== 'unclaimed') {
          setActiveInvite(null);
          setSelectedClaim(null);
          setInviteStatus('invalid');
          setInviteError(
            'Profil ini sudah diklaim sebelumnya. Jika ini bukan Anda, segera laporkan ke dev-01 / PDTI.'
          );
          return;
        }

        setActiveInvite(inv);
        setSelectedClaim(preset);
        setRole(inv.targetRole === 'staf' ? 'staf' : 'dosen');
        setDisplayName(preset.displayName);
        setStudyProgram(preset.studyProgram || NON_PRODI_OPTION);
        setStaffUnit(preset.staffUnit || '');
        setNimNidn('');
        setBio(preset.bio || '');
        setInviteStatus('valid');
      } catch {
        if (cancelled) return;
        setActiveInvite(null);
        setSelectedClaim(null);
        setInviteStatus('invalid');
        setInviteError(
          'Gagal memeriksa tautan undangan. Pastikan koneksi stabil atau minta tautan baru kepada dev-01 / PDTI.'
        );
      }
    };

    void loadInvitePreset();
    return () => {
      cancelled = true;
    };
  }, [authUser?.uid, Boolean(profile), profile?.role, profile?.verificationStatus, editingRejected, isBootstrappedAdmin, inviteToken]);

  const handleActivateStudentInvite = async () => {
    if (!authUser || !profile || !activeInvite || activeInvite.targetRole !== 'mahasiswa') return;
    setActivatingStudentInvite(true);
    setStudentInviteMsg('');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'profile_invites', activeInvite.token), {
        status: 'used',
        usedBy: authUser.uid,
        usedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', authUser.uid), {
        verificationStatus: 'verified',
        claimedProfileId: activeInvite.token,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      onClearInvite?.();
      await onRefreshProfile();
    } catch (error) {
      setStudentInviteMsg(
        'Gagal mengaktifkan akun dengan tautan ini. Tautan mungkin sudah digunakan atau kuota server sedang penuh.'
      );
      handleFirestoreError(error, OperationType.UPDATE, `profile_invites/${activeInvite.token}`);
    } finally {
      setActivatingStudentInvite(false);
    }
  };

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
      if (inviteStatus !== 'valid' || !activeInvite || !selectedClaim) {
        setFormError(
          `Klaim profil ${role === 'dosen' ? 'Dosen' : 'Staf / Tendik'} hanya dapat dilakukan melalui tautan undangan sekali pakai dari ${DEV_DISPLAY_NAME} / PDTI.`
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
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', authUser.uid), {
          displayName: cleanName,
          faculty: '',
          studyProgram: cleanProdi,
          nimNidn: cleanNim,
          batchYear: role === 'mahasiswa' ? cleanBatch : '',
          classGroup: cleanClassGroup,
          bio: cleanBio,
          photoUrl: selectedClaim?.photoUrl || profile.photoUrl || '',
          claimedProfileId: selectedClaim?.uid || profile.claimedProfileId || '',
          verificationStatus: 'pending',
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        });
        if (isClaimRole && activeInvite) {
          batch.update(doc(db, 'profile_invites', activeInvite.token), {
            status: 'used',
            usedBy: authUser.uid,
            usedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        if (isClaimRole && activeInvite) {
          onClearInvite?.();
        }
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
        if (isClaimRole && activeInvite) {
          batch.update(doc(db, 'profile_invites', activeInvite.token), {
            status: 'used',
            usedBy: authUser.uid,
            usedAt: serverTimestamp(),
          });
        }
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
        if (isClaimRole && activeInvite) {
          onClearInvite?.();
        }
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
        <header className="w-full max-w-6xl mx-auto px-5 pt-3 pb-1 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Kembali ke linimasa"
                title="Kembali ke linimasa"
                className="p-2.5 rounded-xl border border-[#E4E7F0] dark:border-[#262B3D] bg-white dark:bg-[#151824] text-[#454B63] dark:text-[#C7CCE0] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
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

        <main className="flex-1 w-full max-w-6xl mx-auto px-5 pt-2 pb-6 lg:pt-4 lg:pb-10 grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-12 items-start lg:items-center">
          <div className="lg:col-span-6 space-y-4 lg:space-y-5">
            {inviteToken ? (
              <div className="px-4 py-2.5 rounded-xl bg-[#673A94]/10 dark:bg-[#673A94]/25 border border-[#673A94]/25 flex items-start gap-2.5 text-xs font-semibold text-[#4B2770] dark:text-[#E2C2FF]">
                <Link2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Anda membuka tautan undangan aktivasi profil Baruga USY. Silakan masuk dengan Akun Google Anda untuk memverifikasi dan mengklaim profil.
                </span>
              </div>
            ) : wallReason ? (
              <div className="inline-block max-w-full px-3.5 py-2 rounded-xl bg-[#673A94]/10 dark:bg-[#673A94]/25 border border-[#673A94]/20 text-xs font-semibold text-[#4B2770] dark:text-[#E2C2FF]">
                Gunakan akun Google untuk masuk ke Baruga USY
              </div>
            ) : null}

            <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
              <img
                src={LOGO_USY}
                alt="Logo Universitas Syekh Yusuf Al Makassari Gowa"
                className="w-12 h-12 sm:w-14 sm:h-14 object-contain shrink-0"
              />
              <span
                className="h-9 sm:h-10 w-px bg-[#DCE0EC] dark:bg-[#2C3247] shrink-0"
                aria-hidden="true"
              />
              <div className="flex items-center gap-2.5 sm:gap-3">
                <img
                  src={LOGO_BARUGA}
                  alt="Logo Baruga USY"
                  className="w-12 h-12 sm:w-14 sm:h-14 object-contain shrink-0 rounded-xl"
                />
                <span className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-none whitespace-nowrap">
                  <span className="text-pdti-gradient">Baruga</span> USY
                </span>
              </div>
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-[1.12] [text-wrap:balance]">
              Ruang interaksi <span className="text-pdti-gradient">digital</span> kampus terpadu untuk civitas akademika USY.
            </h1>

            <p className="text-base text-[#4F556D] dark:text-[#AEB4CC] leading-relaxed max-w-xl">
              Platform interaksi digital bagi sesama warga Universitas Syekh Yusuf Al Makassari Gowa. Dikembangkan oleh tim Pusat Data dan Teknologi Informasi USY.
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
              <p className="text-xs text-[#69708A] dark:text-[#8F96B2] leading-relaxed">
                Ajuan klaim profil dosen/tendik dan registrasi akun bagi mahasiswa akan diverifikasi dulu oleh Tim PDTI. Platform ini sepenuhnya gratis.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowAbuseReport((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A8207A] dark:text-[#F095CE] hover:opacity-80 transition-opacity cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                  Laporkan Penyalahgunaan Akun
                </button>
                {showAbuseReport && (
                  <div className="mt-2.5 p-3.5 rounded-xl bg-[#FDF0F8]/80 dark:bg-[#C62C90]/12 border border-[#C62C90]/25 space-y-2 text-xs text-[#454B63] dark:text-[#D1D5E8] leading-relaxed">
                    <div className="font-bold text-[#6E1750] dark:text-[#F7B6DF]">
                      Akun disalahgunakan atau NIM sudah dipakai orang lain?
                    </div>
                    <p>
                      Segera hubungi Tim PDTI / <strong>{DEV_DISPLAY_NAME}</strong> dengan melampirkan bukti KTM, KRS, atau tangkapan layar Siakad agar akun dapat diverifikasi dan direset.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] px-2 py-1 rounded-lg bg-white dark:bg-[#151824] border border-[#C62C90]/25 text-[#111322] dark:text-[#F1F3FA]">
                        {ADMIN_EMAIL}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(ADMIN_EMAIL);
                            setAbuseCopied(true);
                            window.setTimeout(() => setAbuseCopied(false), 1800);
                          } catch {
                            // ignore clipboard error
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#A8207A] dark:bg-[#C62C90] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        {abuseCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {abuseCopied ? 'Disalin' : 'Salin Email'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative rounded-2xl overflow-hidden border border-[#E4E7F0] dark:border-[#262B3D] bg-[#1D2033] aspect-[16/11] lg:aspect-[4/3]">
              {!heroBannerReady ? (
                <div className="w-full h-full bg-[#1E2235] animate-pulse" aria-hidden="true" />
              ) : !heroError ? (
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

            {!isBootstrappedAdmin && inviteToken && inviteStatus === 'loading' && (
              <div className="rounded-xl border border-[#673A94]/25 bg-[#673A94]/6 dark:bg-[#673A94]/18 p-3.5 text-xs text-[#4B2770] dark:text-[#E2C2FF] flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                Memeriksa tautan undangan profil...
              </div>
            )}

            {!isBootstrappedAdmin && inviteToken && inviteStatus === 'invalid' && (
              <div className="rounded-xl border border-[#C62C90]/35 bg-[#FDF0F8] dark:bg-[#C62C90]/15 p-3.5 space-y-2">
                <div className="flex items-start gap-2 text-xs text-[#911A68] dark:text-[#F4A4D6] leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{inviteError}</span>
                </div>
                {onClearInvite && (
                  <button
                    type="button"
                    onClick={onClearInvite}
                    className="text-[11px] font-semibold text-[#673A94] dark:text-[#CFA6F7] hover:opacity-80 transition-opacity cursor-pointer"
                  >
                    Tutup pemberitahuan undangan
                  </button>
                )}
              </div>
            )}

            {!isBootstrappedAdmin && inviteStatus === 'valid' && activeInvite && selectedClaim && (
              <div className="rounded-xl border border-[#673A94]/30 bg-[#673A94]/8 dark:bg-[#673A94]/20 p-3.5 flex items-center gap-3">
                <UserCheck className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
                <div className="min-w-0 text-xs leading-snug">
                  <div className="font-bold text-[#4B2770] dark:text-[#E2C2FF]">
                    Undangan sekali pakai terverifikasi
                  </div>
                  <div className="text-[11px] text-[#585E75] dark:text-[#A4AAC2]">
                    Tautan ini khusus untuk aktivasi profil <strong>{selectedClaim.displayName}</strong>.
                  </div>
                </div>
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
                            if (key === 'dosen' || key === 'staf') {
                              if (activeInvite && activeInvite.targetRole === key && selectedClaim) {
                                setDisplayName(selectedClaim.displayName);
                                setStudyProgram(selectedClaim.studyProgram || NON_PRODI_OPTION);
                                setStaffUnit(selectedClaim.staffUnit || '');
                              } else {
                                setDisplayName('');
                                setNimNidn('');
                                setStaffUnit('');
                              }
                            } else {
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
                    inviteStatus === 'valid' && activeInvite && activeInvite.targetRole === role && selectedClaim ? (
                      <>
                        <div className="space-y-1.5">
                          <label className="block text-xs font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                            Profil {role === 'dosen' ? 'Dosen' : 'Staf / Tendik'} Terundang
                          </label>
                          <div className="rounded-xl border border-[#673A94]/30 bg-[#673A94]/6 dark:bg-[#673A94]/18 p-3 space-y-2.5">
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
                                    ? ` · ${formatStudyProgramLabel(selectedClaim.studyProgram)}`
                                    : ''}
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-1.5 pt-2 border-t border-[#673A94]/15 text-[11px]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[#585E75] dark:text-[#A4AAC2]">Program Studi</span>
                                <span className="font-semibold text-right inline-flex items-center gap-1">
                                  <Lock className="w-3 h-3 opacity-60" />
                                  {formatStudyProgramLabel(selectedClaim.studyProgram) || NON_PRODI_OPTION}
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
                          <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                            Nama, prodi, dan jabatan dikunci sesuai pangkalan data kampus. Perubahan hanya dapat dilakukan oleh {DEV_DISPLAY_NAME}.
                          </p>
                        </div>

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
                            Demi keamanan, nomor identitas harus cocok dengan profil undangan. Setelah dikirim, {DEV_DISPLAY_NAME} akan menyelesaikan persetujuan akhir.
                          </p>
                        </div>
                      </>
                    ) : (
                      <div className="rounded-xl border border-[#E4E7F0] dark:border-[#262B3D] bg-[#F6F7FA] dark:bg-[#0F121D] p-4 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-[#111322] dark:text-[#F1F3FA]">
                          <Lock className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
                          Aktivasi {role === 'dosen' ? 'Dosen' : 'Staf / Tendik'} Melalui Undangan
                        </div>
                        <p className="text-xs text-[#585E75] dark:text-[#A4AAC2] leading-relaxed">
                          Untuk mencegah penyamaran akun, klaim profil {role === 'dosen' ? 'Dosen' : 'Staf / Tendik'} tidak dibuka secara umum dan hanya bisa diakses lewat <strong>tautan undangan sekali pakai</strong> dari {DEV_DISPLAY_NAME} / PDTI.
                        </p>
                        <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2] leading-relaxed">
                          Silakan minta tautan undangan pribadi Anda melalui PDTI / {DEV_DISPLAY_NAME}, lalu buka kembali tautan tersebut dengan Akun Google ini.
                        </p>
                      </div>
                    )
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
                          <SelectDropdown
                            value={batchYear}
                            onChange={setBatchYear}
                            size="sm"
                            ariaLabel="Angkatan"
                            buttonClassName="bg-[#FAFBFD] dark:bg-[#0F121D] font-mono tabular-nums"
                            options={STUDENT_BATCH_YEARS.map((yr) => ({ value: yr, label: yr }))}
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

                      <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2] leading-relaxed">
                        Satu NIM hanya dapat terhubung dengan satu akun Google. Jika NIM Anda sudah dipakai akun lain, segera laporkan ke PDTI / {DEV_DISPLAY_NAME} dengan bukti KTM atau Siakad agar akun dapat direset.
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
                  disabled={
                    submitting ||
                    (!isBootstrappedAdmin &&
                      (role === 'dosen' || role === 'staf') &&
                      (inviteStatus !== 'valid' || !activeInvite || activeInvite.targetRole !== role || !selectedClaim))
                  }
                  className="flex-1 py-3 px-4 rounded-xl bg-pdti-gradient text-white text-sm font-semibold hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : isBootstrappedAdmin
                    ? 'Aktifkan Akun dev-01'
                    : role === 'dosen' || role === 'staf'
                    ? 'Kirim Aktivasi Undangan'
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
              : profile.role === 'mahasiswa'
              ? 'Silakan cek email Anda, link undangan akan dikirimkan dalam 1 hingga 2 hari.'
              : 'Terima kasih telah mendaftar. Demi menjaga keamanan komunitas Baruga USY, fitur interaksi dibuka setelah akun Anda disetujui Admin Pangkalan Data USY.'}
          </p>
        </div>

        {!isRejected && profile.role === 'mahasiswa' && inviteToken && inviteStatus === 'valid' && activeInvite?.targetRole === 'mahasiswa' && (
          <div className="rounded-xl border border-[#1D7A58]/35 bg-[#1D7A58]/8 dark:bg-[#1D7A58]/20 p-3.5 space-y-2.5">
            <div className="flex items-start gap-2 text-xs text-[#166246] dark:text-[#9CE8CA] leading-relaxed">
              <UserCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Tautan undangan sekali pakai Anda valid! Klik tombol di bawah untuk langsung mengaktifkan akun <strong>{profile.displayName}</strong>.
              </span>
            </div>
            <button
              type="button"
              disabled={activatingStudentInvite}
              onClick={handleActivateStudentInvite}
              className="w-full py-2.5 px-4 rounded-xl bg-[#1D7A58] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {activatingStudentInvite ? 'Mengaktifkan akun...' : 'Aktifkan Akun Sekarang'}
            </button>
          </div>
        )}

        {!isRejected && profile.role === 'mahasiswa' && inviteToken && inviteStatus === 'invalid' && (
          <div className="rounded-xl border border-[#C62C90]/35 bg-[#FDF0F8] dark:bg-[#C62C90]/15 p-3 text-xs text-[#911A68] dark:text-[#F4A4D6] leading-relaxed">
            {inviteError}
          </div>
        )}

        {studentInviteMsg && (
          <div className="text-xs font-medium text-[#C02652] dark:text-[#FF85A6] text-center">
            {studentInviteMsg}
          </div>
        )}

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
