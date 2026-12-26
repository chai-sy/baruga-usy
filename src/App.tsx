import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  increment,
  limit,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  where,
  writeBatch,
  query,
} from 'firebase/firestore';
import {
  BadgeCheck,
  CalendarDays,
  Home,
  LayoutGrid,
  MessageCircle,
  Moon,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  ACCENT_SWATCHES,
  ADMIN_EMAIL,
  hasAdminAccess,
  LOGO_BARUGA,
  LOGO_USY,
  makeDmChatId,
  roleLabel,
} from './lib/constants';
import {
  AppTab,
  CampusPage,
  ChatRoom,
  PostItem,
  ReportItem,
  UserProfile,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { PublicTimelineView } from './components/PublicTimelineView';
import { TimelineView } from './components/TimelineView';
import { AcademicView } from './components/AcademicView';
import { PagesView } from './components/PagesView';
import { ChatView } from './components/ChatView';
import { ProfileView } from './components/ProfileView';
import { UserAvatar } from './components/UserAvatar';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const POST_PAGE_SIZE = 20;

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return document.documentElement.classList.contains('dark');
    } catch {
      return false;
    }
  });

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [authWallReason, setAuthWallReason] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('beranda');
  const [returnTab, setReturnTab] = useState<AppTab>('beranda');
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [viewedMember, setViewedMember] = useState<{ uid: string; fallbackName?: string; openEdit?: boolean } | null>(null);

  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [lastPostDoc, setLastPostDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMorePosts, setHasMorePosts] = useState(false);

  const [pages, setPages] = useState<CampusPage[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [chats, setChats] = useState<ChatRoom[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);

  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [bookmarkedPostIds, setBookmarkedPostIds] = useState<Set<string>>(new Set());
  const [followedPageIds, setFollowedPageIds] = useState<Set<string>>(new Set());

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  // Sync dark mode class cleanly
  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('usy-link-theme', next ? 'dark' : 'light');
      } catch {
        // ignore storage error
      }
      return next;
    });
  }, []);

  // Capture PWA install prompt (Android/Chrome free install without APK/Play Store)
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    setInstallPrompt(null);
  };

  const fetchProfile = useCallback(async (user: User): Promise<UserProfile | null> => {
    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      if (!snap.exists()) return null;
      const data = snap.data() as UserProfile;
      if (user.emailVerified && user.email === ADMIN_EMAIL) {
        return { ...data, isAdmin: true, verificationStatus: 'verified' };
      }
      return data;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthError('');
      setAuthUser(user);
      if (!user) {
        setProfile(null);
        setPosts([]);
        setPages([]);
        setUsers([]);
        setChats([]);
        setReports([]);
        setAuthLoading(false);
        return;
      }
      try {
        const prof = await fetchProfile(user);
        setProfile(prof);
      } finally {
        setAuthLoading(false);
      }
    });
    return unsubscribe;
  }, [fetchProfile]);

  const toMillis = (ts?: { toMillis?: () => number } | null): number => {
    if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
    return 0;
  };

  // Load verified workspace data ONCE on verification (quota-efficient getDocs, no idle listeners!)
  const loadWorkspaceData = useCallback(async (prof: UserProfile) => {
    const isAdmin = hasAdminAccess(prof);
    if (prof.verificationStatus !== 'verified' && !isAdmin) return;
    setLoadingData(true);
    try {
      // 1. Posts (active for everyone; sorted client-side to avoid composite index requirements)
      const postsQuery = isAdmin
        ? query(collection(db, 'posts'), limit(POST_PAGE_SIZE))
        : query(collection(db, 'posts'), where('status', '==', 'active'), limit(POST_PAGE_SIZE));
      const postSnap = await getDocs(postsQuery);
      const loadedPosts = postSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<PostItem, 'id'>) }))
        .filter((p) => isAdmin || p.status === 'active')
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      setPosts(loadedPosts);
      setLastPostDoc(postSnap.docs[postSnap.docs.length - 1] || null);
      setHasMorePosts(postSnap.docs.length >= POST_PAGE_SIZE);

      // 2. Pages (Admin reads all; verified civitas reads approved + own proposals)
      const pageMap = new Map<string, CampusPage>();
      if (isAdmin) {
        const pSnap = await getDocs(query(collection(db, 'pages'), limit(60)));
        pSnap.docs.forEach((d) => pageMap.set(d.id, { id: d.id, ...(d.data() as Omit<CampusPage, 'id'>) }));
      } else {
        const [approvedSnap, mineSnap] = await Promise.all([
          getDocs(query(collection(db, 'pages'), where('status', '==', 'approved'), limit(50))),
          getDocs(query(collection(db, 'pages'), where('creatorId', '==', prof.uid), limit(15))),
        ]);
        approvedSnap.docs.forEach((d) =>
          pageMap.set(d.id, { id: d.id, ...(d.data() as Omit<CampusPage, 'id'>) })
        );
        mineSnap.docs.forEach((d) =>
          pageMap.set(d.id, { id: d.id, ...(d.data() as Omit<CampusPage, 'id'>) })
        );
      }
      const loadedPages = Array.from(pageMap.values()).sort(
        (a, b) => (b.followerCount || 0) - (a.followerCount || 0)
      );
      setPages(loadedPages);

      // 3. Members directory (Admin reads all for verification queue; civitas reads verified)
      const usersQuery = isAdmin
        ? query(collection(db, 'users'), limit(100))
        : query(collection(db, 'users'), where('verificationStatus', '==', 'verified'), limit(80));
      const userSnap = await getDocs(usersQuery);
      setUsers(userSnap.docs.map((d) => d.data() as UserProfile));

      // 4. Chats belonging to current user
      const chatSnap = await getDocs(
        query(collection(db, 'chats'), where('participantIds', 'array-contains', prof.uid), limit(30))
      );
      setChats(
        chatSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatRoom, 'id'>) }))
          .sort((a, b) => toMillis(b.lastMessageAt) - toMillis(a.lastMessageAt))
      );

      // 5. Bookmarks for current user
      const bmSnap = await getDocs(query(collection(db, 'users', prof.uid, 'bookmarks'), limit(50)));
      setBookmarkedPostIds(new Set(bmSnap.docs.map((d) => d.id)));

      // 6. Admin moderation reports
      if (isAdmin) {
        const repSnap = await getDocs(query(collection(db, 'reports'), limit(50)));
        setReports(repSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReportItem, 'id'>) })));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'workspace_initial_load');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (profile && (profile.verificationStatus === 'verified' || hasAdminAccess(profile))) {
      loadWorkspaceData(profile);
    }
  }, [profile?.uid, profile?.verificationStatus, profile?.role, profile?.isAdmin, loadWorkspaceData]);

  // Check liked state lazily for visible posts (capped once per batch to preserve quota)
  useEffect(() => {
    if (!profile || profile.verificationStatus !== 'verified') return;
    if (posts.length === 0) return;
    let active = true;
    const syncLikes = async () => {
      const checks = posts.slice(0, 20).map(async (p) => {
        try {
          const snap = await getDoc(doc(db, 'posts', p.id, 'likes', profile.uid));
          return snap.exists() ? p.id : null;
        } catch {
          return null;
        }
      });
      const res = await Promise.all(checks);
      if (active) {
        setLikedPostIds((prev) => {
          const next = new Set(prev);
          res.forEach((id) => {
            if (id) next.add(id);
          });
          return next;
        });
      }
    };
    syncLikes();
    return () => {
      active = false;
    };
  }, [profile?.uid, profile?.verificationStatus, posts.length]);

  // Check followed state lazily for approved pages
  useEffect(() => {
    if (!profile || profile.verificationStatus !== 'verified') return;
    const approved = pages.filter((p) => p.status === 'approved').slice(0, 20);
    if (approved.length === 0) return;
    let active = true;
    const syncFollows = async () => {
      const checks = approved.map(async (pg) => {
        try {
          const snap = await getDoc(doc(db, 'pages', pg.id, 'followers', profile.uid));
          return snap.exists() ? pg.id : null;
        } catch {
          return null;
        }
      });
      const res = await Promise.all(checks);
      if (active) {
        setFollowedPageIds(new Set(res.filter((id): id is string => Boolean(id))));
      }
    };
    syncFollows();
    return () => {
      active = false;
    };
  }, [profile?.uid, profile?.verificationStatus, pages.length]);

  const handleLoadMorePosts = async () => {
    if (!profile || !lastPostDoc) return;
    const isAdmin = hasAdminAccess(profile);
    try {
      const q = isAdmin
        ? query(collection(db, 'posts'), startAfter(lastPostDoc), limit(POST_PAGE_SIZE))
        : query(
            collection(db, 'posts'),
            where('status', '==', 'active'),
            startAfter(lastPostDoc),
            limit(POST_PAGE_SIZE)
          );
      const snap = await getDocs(q);
      const more = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<PostItem, 'id'>) }))
        .filter((p) => isAdmin || p.status === 'active');
      setPosts((prev) => {
        const ids = new Set(prev.map((x) => x.id));
        return [...prev, ...more.filter((x) => !ids.has(x.id))].sort(
          (a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)
        );
      });
      setLastPostDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMorePosts(snap.docs.length >= POST_PAGE_SIZE);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'posts');
    }
  };

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      if (msg.includes('popup-closed')) {
        setAuthError('Jendela login ditutup sebelum selesai.');
      } else {
        setAuthError('Gagal masuk dengan akun Google. Silakan coba lagi.');
      }
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleRefreshProfile = async () => {
    if (!authUser) return;
    const prof = await fetchProfile(authUser);
    setProfile(prof);
  };

  const handleToggleLike = async (post: PostItem) => {
    if (!profile) return;
    const currentlyLiked = likedPostIds.has(post.id);
    // Optimistic UI update
    setLikedPostIds((prev) => {
      const next = new Set(prev);
      if (currentlyLiked) next.delete(post.id);
      else next.add(post.id);
      return next;
    });
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? { ...p, likeCount: Math.max(0, p.likeCount + (currentlyLiked ? -1 : 1)) }
          : p
      )
    );
    try {
      const batch = writeBatch(db);
      const likeRef = doc(db, 'posts', post.id, 'likes', profile.uid);
      const postRef = doc(db, 'posts', post.id);
      if (currentlyLiked) {
        batch.delete(likeRef);
        batch.update(postRef, { likeCount: increment(-1), updatedAt: serverTimestamp() });
      } else {
        batch.set(likeRef, { uid: profile.uid, createdAt: serverTimestamp() });
        batch.update(postRef, { likeCount: increment(1), updatedAt: serverTimestamp() });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `posts/${post.id}/likes/${profile.uid}`);
    }
  };

  const handleToggleBookmark = async (post: PostItem) => {
    if (!profile) return;
    const currentlySaved = bookmarkedPostIds.has(post.id);
    setBookmarkedPostIds((prev) => {
      const next = new Set(prev);
      if (currentlySaved) next.delete(post.id);
      else next.add(post.id);
      return next;
    });
    try {
      const bmRef = doc(db, 'users', profile.uid, 'bookmarks', post.id);
      if (currentlySaved) {
        await deleteDoc(bmRef);
      } else {
        await setDoc(bmRef, { postId: post.id, createdAt: serverTimestamp() });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${profile.uid}/bookmarks/${post.id}`);
    }
  };

  const handleToggleFollowPage = async (page: CampusPage) => {
    if (!profile || page.status !== 'approved') return;
    const following = followedPageIds.has(page.id);
    setFollowedPageIds((prev) => {
      const next = new Set(prev);
      if (following) next.delete(page.id);
      else next.add(page.id);
      return next;
    });
    setPages((prev) =>
      prev.map((pg) =>
        pg.id === page.id
          ? { ...pg, followerCount: Math.max(0, pg.followerCount + (following ? -1 : 1)) }
          : pg
      )
    );
    try {
      const batch = writeBatch(db);
      const ref = doc(db, 'pages', page.id, 'followers', profile.uid);
      const pageRef = doc(db, 'pages', page.id);
      if (following) {
        batch.delete(ref);
        batch.update(pageRef, { followerCount: increment(-1), updatedAt: serverTimestamp() });
      } else {
        batch.set(ref, { uid: profile.uid, createdAt: serverTimestamp() });
        batch.update(pageRef, { followerCount: increment(1), updatedAt: serverTimestamp() });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `pages/${page.id}/followers/${profile.uid}`);
    }
  };

  const handleStartDmFromAnywhere = async (targetUid: string, targetName: string) => {
    if (!profile || targetUid === profile.uid) return;
    const dmId = makeDmChatId(profile.uid, targetUid);
    const existing = chats.find((c) => c.id === dmId);
    if (!existing) {
      try {
        const data = {
          type: 'dm' as const,
          name: '',
          description: '',
          participantIds: [profile.uid, targetUid].sort(),
          participantLabels: {
            [profile.uid]: profile.displayName,
            [targetUid]: targetName,
          },
          creatorId: profile.uid,
          lastMessage: 'Percakapan dimulai',
          lastSenderName: profile.displayName,
          lastMessageAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'chats', dmId), data);
        setChats((prev) => [
          { id: dmId, ...data, lastMessageAt: null, createdAt: null, updatedAt: null },
          ...prev,
        ]);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `chats/${dmId}`);
      }
    }
    setActiveChatId(dmId);
    setActiveTab('pesan');
  };

  const handleOpenProfile = useCallback(
    (uid: string, fallbackName?: string, openEdit = false) => {
      if (profile && uid === profile.uid) {
        setViewedMember(openEdit ? { uid, fallbackName, openEdit: true } : null);
        setActiveTab('profil');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (activeTab !== 'profil') {
        setReturnTab(activeTab);
      }
      setViewedMember({ uid, fallbackName, openEdit });
      setActiveTab('profil');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [profile, activeTab]
  );

  const viewedMemberProfile = useMemo(() => {
    if (!viewedMember) return null;
    const found = users.find((u) => u.uid === viewedMember.uid);
    if (found) return found;
    const samplePost = posts.find((p) => p.authorId === viewedMember.uid);
    return {
      uid: viewedMember.uid,
      displayName: viewedMember.fallbackName || samplePost?.authorName || 'Civitas USY',
      role: samplePost?.authorRole || 'mahasiswa',
      faculty: samplePost?.authorFaculty || '',
      studyProgram: samplePost?.authorStudyProgram || '',
      nimNidn: '',
      batchYear: '',
      bio: '',
      verificationStatus: 'verified',
    } as UserProfile;
  }, [viewedMember, users, posts]);

  const adminPendingCount = useMemo(() => {
    if (!hasAdminAccess(profile)) return 0;
    return (
      users.filter((u) => u.verificationStatus === 'pending').length +
      pages.filter((p) => p.status === 'pending').length +
      reports.filter((r) => r.status === 'open').length
    );
  }, [profile, users, pages, reports]);

  const topApprovedPages = useMemo(
    () => pages.filter((p) => p.status === 'approved').slice(0, 5),
    [pages]
  );

  // Public read-only timeline preview + interaction auth wall for signed-out / unverified visitors
  if (authLoading || !authUser || !profile || profile.verificationStatus !== 'verified') {
    const showGate = authLoading || authWallReason !== null || (authUser && !profile);
    if (!showGate) {
      return (
        <ErrorBoundary>
          <PublicTimelineView
            authUser={authUser}
            profile={profile}
            isDark={isDark}
            onToggleTheme={toggleTheme}
            onOpenAuthWall={(reason) => setAuthWallReason(reason)}
          />
        </ErrorBoundary>
      );
    }
    return (
      <ErrorBoundary>
        <AuthGate
          authUser={authUser}
          profile={profile}
          authLoading={authLoading}
          onSignIn={handleSignIn}
          onSignOut={async () => {
            setAuthWallReason(null);
            await handleSignOut();
          }}
          onRefreshProfile={handleRefreshProfile}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          authError={authError}
          wallReason={authWallReason || undefined}
          onClose={authLoading ? undefined : () => setAuthWallReason(null)}
        />
      </ErrorBoundary>
    );
  }

  const navItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'beranda', label: 'Beranda', icon: Home },
    { id: 'akademik', label: 'Akademik', icon: CalendarDays },
    { id: 'page', label: 'Laman', icon: LayoutGrid },
    { id: 'pesan', label: 'Pesan', icon: MessageCircle },
    { id: 'profil', label: 'Profil', icon: UserIcon },
  ];

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#F6F7FA] dark:bg-[#0C0E17] text-[#111322] dark:text-[#F1F3FA] flex flex-col lg:flex-row">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-white dark:bg-[#121520] border-r border-[#E4E7F0] dark:border-[#24293B] p-5 justify-between z-30">
          <div className="space-y-7">
            <div className="flex items-center gap-2.5 px-2">
              <img src={LOGO_BARUGA} alt="Baruga USY" className="w-8 h-8 object-contain shrink-0 rounded-lg" />
              <span className="text-lg font-extrabold tracking-tight whitespace-nowrap">
                <span className="text-pdti-gradient">Baruga</span> USY
              </span>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id && !(item.id === 'profil' && viewedMember);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      if (item.id !== 'page') setSelectedPageId(null);
                      if (item.id === 'profil') setViewedMember(null);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-pdti-gradient text-white shadow-xs'
                        : 'text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4 shrink-0" />
                      {item.label}
                    </span>
                    {item.id === 'profil' && adminPendingCount > 0 && (
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          active ? 'text-white' : 'text-[#C62C90] dark:text-[#F095CE]'
                        }`}
                      >
                        {adminPendingCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {hasAdminAccess(profile) && (
              <div className="pt-2 border-t border-[#EFF1F6] dark:border-[#212638]">
                <button
                  type="button"
                  onClick={() => {
                    setViewedMember(null);
                    setActiveTab('profil');
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold text-[#673A94] dark:text-[#CFA6F7] bg-[#673A94]/8 dark:bg-[#673A94]/20 hover:bg-[#673A94]/14 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    Admin PDTI
                  </span>
                  {adminPendingCount > 0 && (
                    <span className="text-xs font-mono tabular-nums text-[#C62C90] dark:text-[#F095CE]">
                      {adminPendingCount}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="space-y-3 pt-4 border-t border-[#EFF1F6] dark:border-[#212638]">
            <button
              type="button"
              onClick={toggleTheme}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E] cursor-pointer"
            >
              <span>{isDark ? 'Mode Gelap' : 'Mode Terang'}</span>
              {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                setViewedMember(null);
                setActiveTab('profil');
              }}
              className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E] text-left cursor-pointer"
            >
              <UserAvatar
                name={profile.displayName}
                role={profile.role}
                photoUrl={profile.photoUrl}
                variant="pdti-gradient"
                className="w-9 h-9"
              />
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{profile.displayName}</div>
                <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                  {profile.staffUnit
                    ? `${roleLabel(profile.role)} · ${profile.staffUnit}`
                    : roleLabel(profile.role)}
                </div>
              </div>
            </button>
          </div>
        </aside>

        {/* Mobile Top Bar (compact, single-row, <= 56px) */}
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-white/95 dark:bg-[#121520]/95 backdrop-blur border-b border-[#E4E7F0] dark:border-[#24293B] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('beranda')}
            className="flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <img src={LOGO_BARUGA} alt="Baruga USY" className="w-7 h-7 object-contain rounded-lg" />
            <span className="text-base font-extrabold tracking-tight whitespace-nowrap">
              <span className="text-pdti-gradient">Baruga</span> USY
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {hasAdminAccess(profile) && adminPendingCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setViewedMember(null);
                  setActiveTab('profil');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C62C90]/10 text-[#A8207A] dark:text-[#F4A6D6] text-xs font-semibold tabular-nums cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {adminPendingCount}
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="p-2 rounded-lg text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 lg:pl-64 pb-24 lg:pb-10">
          <div
            className={`mx-auto px-4 sm:px-6 py-5 lg:py-7 ${
              activeTab === 'akademik' || activeTab === 'pesan'
                ? 'max-w-5xl'
                : 'max-w-5xl grid grid-cols-1 xl:grid-cols-12 gap-6 items-start'
            }`}
          >
            <div
              className={
                activeTab === 'akademik' || activeTab === 'pesan'
                  ? 'w-full'
                  : 'xl:col-span-8 w-full min-w-0'
              }
            >
              {activeTab === 'beranda' && (
                <TimelineView
                  currentUser={profile}
                  allUsers={users}
                  posts={posts}
                  loading={loadingData}
                  hasMore={hasMorePosts}
                  onLoadMore={handleLoadMorePosts}
                  onPostCreated={(newPost) => {
                    setPosts((prev) => [newPost, ...prev]);
                    if (newPost.pageId) {
                      setPages((prev) =>
                        prev.map((pg) =>
                          pg.id === newPost.pageId ? { ...pg, postCount: pg.postCount + 1 } : pg
                        )
                      );
                    }
                  }}
                  onPostDeleted={(postId) => setPosts((prev) => prev.filter((p) => p.id !== postId))}
                  onPostUpdated={(postId, patch) =>
                    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)))
                  }
                  likedPostIds={likedPostIds}
                  bookmarkedPostIds={bookmarkedPostIds}
                  onToggleLike={handleToggleLike}
                  onToggleBookmark={handleToggleBookmark}
                  pages={pages}
                  followedPageIds={followedPageIds}
                  onOpenPage={(pageId) => {
                    setSelectedPageId(pageId);
                    setActiveTab('page');
                  }}
                  onStartDm={handleStartDmFromAnywhere}
                  onOpenProfile={handleOpenProfile}
                />
              )}

              {activeTab === 'akademik' && <AcademicView currentUser={profile} />}

              {activeTab === 'page' && (
                <PagesView
                  currentUser={profile}
                  allUsers={users}
                  pages={pages}
                  posts={posts}
                  followedPageIds={followedPageIds}
                  selectedPageId={selectedPageId}
                  onSelectPage={setSelectedPageId}
                  onToggleFollow={handleToggleFollowPage}
                  onPageCreated={(newPage) => setPages((prev) => [newPage, ...prev])}
                  onPostCreated={(newPost) => {
                    setPosts((prev) => [newPost, ...prev]);
                    if (newPost.pageId) {
                      setPages((prev) =>
                        prev.map((pg) =>
                          pg.id === newPost.pageId ? { ...pg, postCount: pg.postCount + 1 } : pg
                        )
                      );
                    }
                  }}
                  onPostDeleted={(postId) => setPosts((prev) => prev.filter((p) => p.id !== postId))}
                  onPostUpdated={(postId, patch) =>
                    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)))
                  }
                  likedPostIds={likedPostIds}
                  bookmarkedPostIds={bookmarkedPostIds}
                  onToggleLike={handleToggleLike}
                  onToggleBookmark={handleToggleBookmark}
                  onStartDm={handleStartDmFromAnywhere}
                  onOpenProfile={handleOpenProfile}
                />
              )}

              {activeTab === 'pesan' && (
                <ChatView
                  currentUser={profile}
                  chats={chats}
                  members={users}
                  activeChatId={activeChatId}
                  onSelectChat={setActiveChatId}
                  onChatCreated={(room) => setChats((prev) => [room, ...prev])}
                />
              )}

              {activeTab === 'profil' && (
                <ProfileView
                  key={viewedMember ? `member_${viewedMember.uid}_${viewedMember.openEdit ? 'edit' : 'view'}` : 'self_profile'}
                  currentUser={profile}
                  viewedUser={viewedMemberProfile}
                  viewedFallbackName={viewedMember?.fallbackName}
                  initialEditOpen={Boolean(viewedMember?.openEdit)}
                  onBackFromMember={() => {
                    setViewedMember(null);
                    setActiveTab(returnTab);
                  }}
                  allUsers={users}
                  allPages={pages}
                  posts={posts}
                  reports={reports}
                  bookmarkedPostIds={bookmarkedPostIds}
                  likedPostIds={likedPostIds}
                  onToggleLike={handleToggleLike}
                  onToggleBookmark={handleToggleBookmark}
                  onPostDeleted={(postId) => setPosts((prev) => prev.filter((p) => p.id !== postId))}
                  onPostUpdated={(postId, patch) =>
                    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)))
                  }
                  onProfileUpdated={(patch) => setProfile((prev) => (prev ? { ...prev, ...patch } : prev))}
                  onUserCreated={(newUser) => setUsers((prev) => [newUser, ...prev])}
                  onUserDeleted={(uid) => setUsers((prev) => prev.filter((u) => u.uid !== uid))}
                  onUserModerated={(uid, patch) =>
                    setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, ...patch } : u)))
                  }
                  onPageModerated={(pageId, patch) =>
                    setPages((prev) => prev.map((pg) => (pg.id === pageId ? { ...pg, ...patch } : pg)))
                  }
                  onReportModerated={(reportId, patch) =>
                    setReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, ...patch } : r)))
                  }
                  onStartDm={handleStartDmFromAnywhere}
                  onOpenPage={(pageId) => {
                    setViewedMember(null);
                    setSelectedPageId(pageId);
                    setActiveTab('page');
                  }}
                  onOpenProfile={handleOpenProfile}
                  isDark={isDark}
                  onToggleTheme={toggleTheme}
                  onSignOut={handleSignOut}
                  canInstallPwa={Boolean(installPrompt)}
                  onInstallPwa={handleInstallPwa}
                  onReloadData={() => loadWorkspaceData(profile)}
                />
              )}
            </div>

            {/* Desktop Right Context Rail (only on feed/page/profile views) */}
            {activeTab !== 'akademik' && activeTab !== 'pesan' && (
              <aside className="hidden xl:block xl:col-span-4 space-y-4 sticky top-7">
                <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={LOGO_USY}
                      alt="Universitas Syekh Yusuf Al Makassari Gowa"
                      className="w-11 h-11 object-contain shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold leading-snug">
                        Universitas Syekh Yusuf Al Makassari Gowa
                      </div>
                      <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                        Jejaring internal terverifikasi
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#EFF1F6] dark:border-[#212638] text-sm">
                    <div>
                      <div className="font-mono font-bold text-lg tabular-nums">
                        {users.filter((u) => u.verificationStatus === 'verified').length}
                      </div>
                      <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">Civitas Aktif</div>
                    </div>
                    <div>
                      <div className="font-mono font-bold text-lg tabular-nums">
                        {pages.filter((p) => p.status === 'approved').length}
                      </div>
                      <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">Laman Kampus</div>
                    </div>
                  </div>
                </div>

                {topApprovedPages.length > 0 && (
                  <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#454B63] dark:text-[#C7CCE0]">
                        Laman Kampus Populer
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPageId(null);
                          setActiveTab('page');
                        }}
                        className="text-xs font-semibold text-[#3E4095] dark:text-[#A8ADF7] hover:underline cursor-pointer"
                      >
                        Lihat semua
                      </button>
                    </div>
                    <div className="space-y-2.5">
                      {topApprovedPages.map((pg) => {
                        const sw = ACCENT_SWATCHES[pg.accent] || ACCENT_SWATCHES.indigo;
                        return (
                          <button
                            key={pg.id}
                            type="button"
                            onClick={() => {
                              setSelectedPageId(pg.id);
                              setActiveTab('page');
                            }}
                            className="w-full flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity cursor-pointer"
                          >
                            <div
                              className={`w-8 h-8 rounded-lg ${sw.bg} text-white text-[11px] font-bold flex items-center justify-center shrink-0`}
                            >
                              {pg.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1">
                                <span className="text-xs font-bold truncate">{pg.name}</span>
                                {pg.isOfficial && (
                                  <BadgeCheck className="w-3.5 h-3.5 text-[#3E4095] dark:text-[#9EA3F5] shrink-0" />
                                )}
                              </div>
                              <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] tabular-nums">
                                {pg.followerCount} pengikut
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {hasAdminAccess(profile) && adminPendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewedMember(null);
                      setActiveTab('profil');
                    }}
                    className="w-full p-4 rounded-2xl bg-pdti-gradient text-white text-left space-y-1 hover:opacity-95 transition-opacity cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white/90">
                      <ShieldCheck className="w-4 h-4" />
                      Antrean Pangkalan Data USY
                    </div>
                    <div className="text-base font-extrabold tabular-nums">
                      {adminPendingCount} item menunggu tinjauan
                    </div>
                  </button>
                )}
              </aside>
            )}
          </div>
        </main>

        {/* Mobile Bottom 5-Tab Navigation Bar (Everytime-inspired thumb reach) */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#121520]/95 backdrop-blur border-t border-[#E4E7F0] dark:border-[#24293B] pb-safe">
          <div className="grid grid-cols-5 h-15">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id && !(item.id === 'profil' && viewedMember);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id !== 'page') setSelectedPageId(null);
                    if (item.id === 'profil') setViewedMember(null);
                  }}
                  className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'text-[#673A94] dark:text-[#D5B8FF]'
                      : 'text-[#69708A] dark:text-[#8F96B2]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="truncate">{item.label}</span>
                  {active && (
                    <span className="absolute top-0 inset-x-5 h-0.5 rounded-full bg-pdti-gradient" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </ErrorBoundary>
  );
}
