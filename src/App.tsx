import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  onSnapshot,
  orderBy,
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
  Bell,
  BellOff,
  CalendarDays,
  Download,
  ExternalLink,
  Flag,
  Home,
  LayoutGrid,
  LogOut,
  MessageCircle,
  Moon,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  User as UserIcon,
  Volume2,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  ADMIN_EMAIL,
  detectClientDevice,
  DEV_DISPLAY_NAME,
  doesCourseMatchStudentClass,
  formatClassLabel,
  hasAdminAccess,
  hasPageManagers,
  isDevAccount,
  isNotificationExpired,
  isUserOnline,
  LOGO_BARUGA,
  LOGO_PDTI,
  LOGO_USY,
  makeDmChatId,
  timelineIdentity,
  WEEK_DAYS,
} from './lib/constants';
import {
  DEFAULT_CLASS_REMINDER,
  getClassReminderPreference,
  getMessageSoundEnabled,
  getShowOnlineEnabled,
  playMessageSound,
  sendBrowserNotification,
  setClassReminderPreference,
  setMessageSoundEnabled,
  setShowOnlineEnabled,
} from './lib/preferences';
import { dispatchNotifications } from './lib/notifications';
import { computeUserClosedGroups } from './lib/groups';
import {
  clearWorkspaceCache,
  readWorkspaceCache,
  writeWorkspaceCache,
} from './lib/workspaceCache';
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushPermission,
  getSavedPushTokenId,
  syncPushTokenClassGroup,
} from './lib/pushNotifications';
import {
  AppTab,
  CampusPage,
  ChatRoom,
  ClassReminderPreference,
  ClosedGroupInfo,
  NotificationItem,
  PostItem,
  ReactionEmoji,
  ReportItem,
  SharedCourseSchedule,
  TimetableEntry,
  UserPresence,
  UserProfile,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { PublicTimelineView } from './components/PublicTimelineView';
import { TimelineView } from './components/TimelineView';
import { NotificationsView } from './components/NotificationsView';
import { AcademicView } from './components/AcademicView';
import { PagesView } from './components/PagesView';
import { ChatView } from './components/ChatView';
import { ProfileView } from './components/ProfileView';
import { UserAvatar } from './components/UserAvatar';
import { ClosedGroupsCard } from './components/ClosedGroupsCard';
import { GroupRoomModal } from './components/GroupRoomModal';
import { UniversalSearchModal } from './components/UniversalSearchModal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const POST_PAGE_SIZE = 20;
const DAY_NAME_BY_JS_DAY: (TimetableEntry['day'] | 'Minggu')[] = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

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

  // Timeline search, Universal Search modal, closed groups & focused single-post deep-link state
  const [timelineSearch, setTimelineSearch] = useState('');
  const [universalSearchQuery, setUniversalSearchQuery] = useState('');
  const [showUniversalSearch, setShowUniversalSearch] = useState(false);
  const [activeClosedGroup, setActiveClosedGroup] = useState<ClosedGroupInfo | null>(null);
  const [activeHashtag, setActiveHashtag] = useState('');
  const [focusedPostId, setFocusedPostId] = useState<string | null>(null);
  const [focusedPostCache, setFocusedPostCache] = useState<PostItem | null>(null);
  const [loadingFocusedPost, setLoadingFocusedPost] = useState(false);
  const [highlightedCommentId, setHighlightedCommentId] = useState('');
  const [chatSeenMap, setChatSeenMap] = useState<Record<string, number>>({});

  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [lastPostDoc, setLastPostDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMorePosts, setHasMorePosts] = useState(false);

  const [pages, setPages] = useState<CampusPage[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [chats, setChats] = useState<ChatRoom[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [presenceMap, setPresenceMap] = useState<Record<string, UserPresence>>({});
  const [sharedCourses, setSharedCourses] = useState<SharedCourseSchedule[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingNotifications, setLoadingNotifications] = useState(false);

  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [userReactions, setUserReactions] = useState<Record<string, ReactionEmoji>>({});
  const [bookmarkedPostIds, setBookmarkedPostIds] = useState<Set<string>>(new Set());
  const [followedPageIds, setFollowedPageIds] = useState<Set<string>>(new Set());

  const [heroBannerUrl, setHeroBannerUrl] = useState<string>(() => {
    try {
      return localStorage.getItem('baruga_hero_banner_url') || '';
    } catch {
      return '';
    }
  });
  const [heroBannerReady, setHeroBannerReady] = useState<boolean>(() => {
    try {
      return localStorage.getItem('baruga_hero_banner_known') === '1';
    } catch {
      return false;
    }
  });
  const [reminderPref, setReminderPref] = useState<ClassReminderPreference>(() => {
    try {
      return getClassReminderPreference();
    } catch {
      return DEFAULT_CLASS_REMINDER;
    }
  });
  const [reminderToast, setReminderToast] = useState<{ title: string; body: string } | null>(null);

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showInstallHelpInSettings, setShowInstallHelpInSettings] = useState(false);
  const [msgSoundOn, setMsgSoundOn] = useState<boolean>(() => getMessageSoundEnabled());
  const [showOnlineOn, setShowOnlineOn] = useState<boolean>(() => getShowOnlineEnabled());
  const [pushActive, setPushActive] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState('');
  const [inviteToken, setInviteToken] = useState<string>(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('invite')?.trim() || '';
      if (fromUrl) {
        sessionStorage.setItem('baruga_invite_token', fromUrl);
        return fromUrl;
      }
      return sessionStorage.getItem('baruga_invite_token') || '';
    } catch {
      return '';
    }
  });
  const [showSecurityReportForm, setShowSecurityReportForm] = useState(false);
  const [securityReportReason, setSecurityReportReason] = useState('');
  const [submittingSecurityReport, setSubmittingSecurityReport] = useState(false);
  const [securityReportMsg, setSecurityReportMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const chatTimestampsRef = useRef<Record<string, number>>({});
  const chatListenerPrimedRef = useRef(false);
  const msgSoundRef = useRef(msgSoundOn);
  msgSoundRef.current = msgSoundOn;
  const notifPrimedRef = useRef(false);
  const notifIdsRef = useRef<Set<string>>(new Set());
  const checkedPostIdsRef = useRef<Set<string>>(new Set());
  const checkedPageIdsRef = useRef<Set<string>>(new Set());
  const deletedExpiredNotifIdsRef = useRef<Set<string>>(new Set());
  const lastPresenceWriteRef = useRef<{ uid: string; online: boolean; at: number } | null>(null);
  const lastPresenceFetchRef = useRef<number>(0);
  const lastBerandaTapRef = useRef<number>(0);

  // Android / mobile swipe-back navigation guard (steps up one UI layer instead of closing the PWA)
  const backGuardActiveRef = useRef(false);
  const ignoreNextPopRef = useRef(false);
  const backNavStateRef = useRef({
    verified: false,
    showUniversalSearch: false,
    showSettings: false,
    activeClosedGroup: false,
    activeChatId: false,
    viewedMember: false,
    selectedPageId: false,
    focusedPostId: false,
    activeTab: 'beranda' as AppTab,
    returnTab: 'beranda' as AppTab,
  });

  const navDepth =
    (showUniversalSearch ? 1 : 0) +
    (showSettings ? 1 : 0) +
    (activeClosedGroup ? 1 : 0) +
    (activeChatId ? 1 : 0) +
    (viewedMember ? 1 : 0) +
    (activeTab === 'page' && selectedPageId ? 1 : 0) +
    (activeTab === 'beranda' && focusedPostId ? 1 : 0) +
    (activeTab !== 'beranda' ? 1 : 0);

  const isVerifiedUser = Boolean(profile && profile.verificationStatus === 'verified');
  backNavStateRef.current = {
    verified: isVerifiedUser,
    showUniversalSearch,
    showSettings,
    activeClosedGroup: Boolean(activeClosedGroup),
    activeChatId: Boolean(activeChatId),
    viewedMember: Boolean(viewedMember),
    selectedPageId: Boolean(selectedPageId),
    focusedPostId: Boolean(focusedPostId),
    activeTab,
    returnTab,
  };

  useEffect(() => {
    if (!isVerifiedUser) return;
    const hasLayer = navDepth > 0;
    if (hasLayer && !backGuardActiveRef.current) {
      try {
        window.history.pushState({ barugaBackGuard: true }, '');
        backGuardActiveRef.current = true;
      } catch {
        // ignore history errors
      }
    } else if (!hasLayer && backGuardActiveRef.current) {
      try {
        ignoreNextPopRef.current = true;
        backGuardActiveRef.current = false;
        window.history.back();
      } catch {
        ignoreNextPopRef.current = false;
      }
    }
  }, [isVerifiedUser, navDepth]);

  useEffect(() => {
    const onPopState = () => {
      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false;
        return;
      }
      const st = backNavStateRef.current;
      if (!st.verified) return;

      const depthBefore =
        (st.showUniversalSearch ? 1 : 0) +
        (st.showSettings ? 1 : 0) +
        (st.activeClosedGroup ? 1 : 0) +
        (st.activeChatId ? 1 : 0) +
        (st.viewedMember ? 1 : 0) +
        (st.activeTab === 'page' && st.selectedPageId ? 1 : 0) +
        (st.activeTab === 'beranda' && st.focusedPostId ? 1 : 0) +
        (st.activeTab !== 'beranda' ? 1 : 0);

      if (depthBefore === 0) {
        backGuardActiveRef.current = false;
        return;
      }

      // Close exactly the topmost open layer
      if (st.showUniversalSearch) {
        setShowUniversalSearch(false);
      } else if (st.showSettings) {
        setShowSettings(false);
      } else if (st.activeClosedGroup) {
        setActiveClosedGroup(null);
      } else if (st.activeChatId) {
        setActiveChatId(null);
      } else if (st.viewedMember) {
        setViewedMember(null);
        setActiveTab(st.returnTab);
      } else if (st.activeTab === 'page' && st.selectedPageId) {
        setSelectedPageId(null);
      } else if (st.activeTab === 'beranda' && st.focusedPostId) {
        setFocusedPostId(null);
        setFocusedPostCache(null);
        setHighlightedCommentId('');
      } else if (st.activeTab !== 'beranda') {
        setActiveTab('beranda');
      }

      if (depthBefore - 1 > 0) {
        try {
          window.history.pushState({ barugaBackGuard: true }, '');
          backGuardActiveRef.current = true;
        } catch {
          backGuardActiveRef.current = false;
        }
      } else {
        backGuardActiveRef.current = false;
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Global Ctrl/Cmd+K shortcut for zero-read Universal Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!profile || profile.verificationStatus !== 'verified') return;
        e.preventDefault();
        setShowUniversalSearch(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [profile]);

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

  const handleClearInvite = useCallback(() => {
    setInviteToken('');
    try {
      sessionStorage.removeItem('baruga_invite_token');
      const url = new URL(window.location.href);
      if (url.searchParams.has('invite')) {
        url.searchParams.delete('invite');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // ignore storage / history errors
    }
  }, []);

  const handleSubmitSecurityReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const cleanReason = securityReportReason.trim().slice(0, 500);
    if (cleanReason.length < 5) {
      setSecurityReportMsg({
        type: 'err',
        text: 'Mohon jelaskan kronologi singkat minimal 5 karakter.',
      });
      return;
    }
    setSubmittingSecurityReport(true);
    setSecurityReportMsg(null);
    try {
      const reportRef = doc(collection(db, 'reports'));
      await setDoc(reportRef, {
        reporterId: profile.uid,
        reporterName: profile.displayName,
        targetType: 'user',
        targetId: profile.uid,
        postId: '',
        targetPreview: profile.displayName,
        reason: cleanReason,
        status: 'open',
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSecurityReportReason('');
      setShowSecurityReportForm(false);
      setSecurityReportMsg({
        type: 'ok',
        text: `Laporan terkirim ke ${DEV_DISPLAY_NAME} / PDTI. Silakan amankan Akun Google Anda lewat tautan di atas.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'reports');
      setSecurityReportMsg({
        type: 'err',
        text: 'Gagal mengirim laporan. Silakan coba lagi.',
      });
    } finally {
      setSubmittingSecurityReport(false);
    }
  };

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
      const code = (error as { code?: string } | null)?.code || '';
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (code === 'resource-exhausted' || msg.includes('quota')) {
        setAuthError('Batas kuota baca harian database sedang penuh. Mohon coba beberapa saat lagi.');
        return null;
      }
      handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
      return null;
    }
  }, []);

  const resetNavigationToHome = useCallback(() => {
    setActiveTab('beranda');
    setReturnTab('beranda');
    setSelectedPageId(null);
    setActiveChatId(null);
    setViewedMember(null);
    setFocusedPostId(null);
    setFocusedPostCache(null);
    setLoadingFocusedPost(false);
    setHighlightedCommentId('');
    setTimelineSearch('');
    setUniversalSearchQuery('');
    setShowUniversalSearch(false);
    setActiveClosedGroup(null);
    setActiveHashtag('');
    setShowSettings(false);
    try {
      window.scrollTo({ top: 0 });
    } catch {
      // ignore scroll error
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
        setPresenceMap({});
        setSharedCourses([]);
        setNotifications([]);
        setUserReactions({});
        setAuthWallReason(null);
        resetNavigationToHome();
        chatTimestampsRef.current = {};
        chatListenerPrimedRef.current = false;
        notifIdsRef.current = new Set();
        notifPrimedRef.current = false;
        checkedPostIdsRef.current = new Set();
        checkedPageIdsRef.current = new Set();
        deletedExpiredNotifIdsRef.current = new Set();
        lastPresenceWriteRef.current = null;
        setAuthLoading(false);
        return;
      }
      setAuthLoading(true);
      resetNavigationToHome();
      try {
        const prof = await fetchProfile(user);
        setProfile(prof);
      } finally {
        setAuthLoading(false);
      }
    });
    return unsubscribe;
  }, [fetchProfile, resetNavigationToHome]);

  const toMillis = (ts?: { toMillis?: () => number } | null): number => {
    if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
    return 0;
  };

  // Load customizable Baruga hero banner from /settings/app (public read)
  useEffect(() => {
    let active = true;
    const loadBanner = async () => {
      try {
        const snap = await getDoc(doc(db, 'settings', 'app'));
        if (!active) return;
        const nextUrl =
          snap.exists() && typeof (snap.data() as { heroImageUrl?: string }).heroImageUrl === 'string'
            ? (snap.data() as { heroImageUrl: string }).heroImageUrl
            : '';
        setHeroBannerUrl(nextUrl);
        try {
          if (nextUrl) {
            localStorage.setItem('baruga_hero_banner_url', nextUrl);
          } else {
            localStorage.removeItem('baruga_hero_banner_url');
          }
          localStorage.setItem('baruga_hero_banner_known', '1');
        } catch {
          // ignore storage quota errors
        }
      } catch {
        // fallback to default bundled hero image once request finishes
      } finally {
        if (active) setHeroBannerReady(true);
      }
    };
    loadBanner();
    return () => {
      active = false;
    };
  }, []);

  const handleUpdateHeroBanner = useCallback(
    async (url: string) => {
      if (!profile || !hasAdminAccess(profile)) return;
      await setDoc(doc(db, 'settings', 'app'), {
        heroImageUrl: url,
        updatedBy: profile.uid,
        updatedAt: serverTimestamp(),
      });
      setHeroBannerUrl(url);
      setHeroBannerReady(true);
      try {
        if (url) {
          localStorage.setItem('baruga_hero_banner_url', url);
        } else {
          localStorage.removeItem('baruga_hero_banner_url');
        }
        localStorage.setItem('baruga_hero_banner_known', '1');
      } catch {
        // ignore storage quota errors
      }
    },
    [profile]
  );

  const handleUpdateReminder = useCallback((pref: ClassReminderPreference) => {
    setReminderPref(pref);
    setClassReminderPreference(pref);
  }, []);

  const lastTabRefreshRef = useRef<Record<string, number>>({});
  const tabRefreshBusyRef = useRef<Record<string, boolean>>({});
  const prevTabRef = useRef<AppTab | null>(null);
  const postsOrderedDescRef = useRef<boolean>(true);

  const fetchPostsPage = useCallback(
    async (isAdmin: boolean, pageSize: number, cursor?: QueryDocumentSnapshot<DocumentData> | null) => {
      const tryOrdered = !cursor || postsOrderedDescRef.current;
      if (tryOrdered) {
        try {
          const constraints = isAdmin
            ? cursor
              ? [orderBy('createdAt', 'desc'), startAfter(cursor), limit(pageSize)]
              : [orderBy('createdAt', 'desc'), limit(pageSize)]
            : cursor
            ? [where('status', '==', 'active'), orderBy('createdAt', 'desc'), startAfter(cursor), limit(pageSize)]
            : [where('status', '==', 'active'), orderBy('createdAt', 'desc'), limit(pageSize)];
          const snap = await getDocs(query(collection(db, 'posts'), ...constraints));
          postsOrderedDescRef.current = true;
          return snap;
        } catch (err) {
          const msg = err instanceof Error ? err.message.toLowerCase() : '';
          const code = (err as { code?: string } | null)?.code || '';
          const isIndexError = code === 'failed-precondition' || msg.includes('index');
          if (!isIndexError || cursor) throw err;
          postsOrderedDescRef.current = false;
        }
      }
      const fallbackConstraints = isAdmin
        ? cursor
          ? [startAfter(cursor), limit(pageSize)]
          : [limit(pageSize)]
        : cursor
        ? [where('status', '==', 'active'), startAfter(cursor), limit(pageSize)]
        : [where('status', '==', 'active'), limit(pageSize)];
      return getDocs(query(collection(db, 'posts'), ...fallbackConstraints));
    },
    []
  );

  // Load verified workspace data with 10-min localStorage TTL cache for users/pages/courses
  const loadWorkspaceData = useCallback(
    async (prof: UserProfile, options?: { silent?: boolean; forceRefresh?: boolean }) => {
      const isAdmin = hasAdminAccess(prof);
      if (prof.verificationStatus !== 'verified' && !isAdmin) return;
      const force = Boolean(options?.forceRefresh);
      if (!options?.silent) setLoadingData(true);
      try {
        const cachedUsers = !force
          ? readWorkspaceCache<UserProfile[]>('users', prof.uid, isAdmin)
          : null;
        const cachedPages = !force
          ? readWorkspaceCache<CampusPage[]>('pages', prof.uid, isAdmin)
          : null;
        const cachedCourses = !force
          ? readWorkspaceCache<SharedCourseSchedule[]>('courses', prof.uid, isAdmin)
          : null;

        if (cachedUsers) setUsers(cachedUsers);
        if (cachedPages) setPages(cachedPages);
        if (cachedCourses) setSharedCourses(cachedCourses);

        const usersPromise: Promise<UserProfile[]> = cachedUsers
          ? Promise.resolve(cachedUsers)
          : getDocs(
              isAdmin
                ? query(collection(db, 'users'), limit(200))
                : query(collection(db, 'users'), where('verificationStatus', '==', 'verified'), limit(150))
            ).then((snap) => {
              const list = snap.docs.map((d) => d.data() as UserProfile);
              writeWorkspaceCache('users', prof.uid, isAdmin, list);
              return list;
            });

        const pagesPromise: Promise<CampusPage[]> = cachedPages
          ? Promise.resolve(cachedPages)
          : isAdmin
          ? getDocs(query(collection(db, 'pages'), limit(60))).then((pSnap) => {
              const list = pSnap.docs
                .map((d) => ({ id: d.id, ...(d.data() as Omit<CampusPage, 'id'>) }))
                .sort((a, b) => (b.followerCount || 0) - (a.followerCount || 0));
              writeWorkspaceCache('pages', prof.uid, isAdmin, list);
              return list;
            })
          : Promise.all([
              getDocs(query(collection(db, 'pages'), where('status', '==', 'approved'), limit(50))),
              getDocs(query(collection(db, 'pages'), where('creatorId', '==', prof.uid), limit(15))),
            ]).then(([approvedSnap, mineSnap]) => {
              const pageMap = new Map<string, CampusPage>();
              approvedSnap.docs.forEach((d) =>
                pageMap.set(d.id, { id: d.id, ...(d.data() as Omit<CampusPage, 'id'>) })
              );
              mineSnap.docs.forEach((d) =>
                pageMap.set(d.id, { id: d.id, ...(d.data() as Omit<CampusPage, 'id'>) })
              );
              const list = Array.from(pageMap.values()).sort(
                (a, b) => (b.followerCount || 0) - (a.followerCount || 0)
              );
              writeWorkspaceCache('pages', prof.uid, isAdmin, list);
              return list;
            });

        const coursesPromise: Promise<SharedCourseSchedule[]> = cachedCourses
          ? Promise.resolve(cachedCourses)
          : getDocs(query(collection(db, 'courses'), limit(100)))
              .then((snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<SharedCourseSchedule, 'id'>),
                }));
                writeWorkspaceCache('courses', prof.uid, isAdmin, list);
                return list;
              })
              .catch(() => []);

        const [postSnap, loadedPages, loadedUsers, bmSnap, loadedCourses, repSnap] = await Promise.all([
          fetchPostsPage(isAdmin, POST_PAGE_SIZE),
          pagesPromise,
          usersPromise,
          getDocs(query(collection(db, 'users', prof.uid, 'bookmarks'), limit(50))),
          coursesPromise,
          isAdmin ? getDocs(query(collection(db, 'reports'), limit(50))).catch(() => null) : Promise.resolve(null),
        ]);

        const loadedPosts = postSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PostItem, 'id'>) }))
          .filter((p) => isAdmin || p.status === 'active')
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

        setUsers(loadedUsers);
        setPages(loadedPages);
        setPosts(loadedPosts);
        setLastPostDoc(postSnap.docs[postSnap.docs.length - 1] || null);
        setHasMorePosts(postSnap.docs.length >= POST_PAGE_SIZE);
        setBookmarkedPostIds(new Set(bmSnap.docs.map((d) => d.id)));
        setSharedCourses(loadedCourses);
        if (isAdmin && repSnap) {
          setReports(repSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReportItem, 'id'>) })));
        }
        const now = Date.now();
        lastTabRefreshRef.current = {
          beranda: now,
          page: now,
          akademik: now,
          pesan: now,
          profil: now,
          admin: now,
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'workspace_initial_load');
      } finally {
        if (!options?.silent) setLoadingData(false);
      }
    },
    [fetchPostsPage]
  );

  useEffect(() => {
    if (profile && (profile.verificationStatus === 'verified' || hasAdminAccess(profile))) {
      loadWorkspaceData(profile);
    }
  }, [profile?.uid, profile?.verificationStatus, profile?.role, profile?.isAdmin, loadWorkspaceData]);

  // Silently refresh fresh data on tab switches with strict quota-saving cooldowns
  const refreshTabData = useCallback(async (tab: AppTab, prof: UserProfile) => {
    const isAdmin = hasAdminAccess(prof);
    if (prof.verificationStatus !== 'verified' && !isAdmin) return;
    if (tab === 'notifikasi' || tab === 'pesan' || tab === 'profil') return;

    const cooldownMs = tab === 'beranda' || tab === 'akademik' ? 60_000 : 180_000;
    const now = Date.now();
    const last = lastTabRefreshRef.current[tab] || 0;
    if (tabRefreshBusyRef.current[tab] || now - last < cooldownMs) return;

    tabRefreshBusyRef.current[tab] = true;
    lastTabRefreshRef.current[tab] = now;
    try {
      const fetchPosts = async () => {
        const postSnap = await fetchPostsPage(isAdmin, POST_PAGE_SIZE);
        const loadedPosts = postSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PostItem, 'id'>) }))
          .filter((p) => isAdmin || p.status === 'active')
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setPosts(loadedPosts);
        setLastPostDoc(postSnap.docs[postSnap.docs.length - 1] || null);
        setHasMorePosts(postSnap.docs.length >= POST_PAGE_SIZE);
      };

      const fetchPages = async () => {
        const rawPages = isAdmin
          ? await getDocs(query(collection(db, 'pages'), limit(60))).then((pSnap) => {
              const pageMap = new Map<string, CampusPage>();
              pSnap.docs.forEach((d) =>
                pageMap.set(d.id, { id: d.id, ...(d.data() as Omit<CampusPage, 'id'>) })
              );
              return Array.from(pageMap.values());
            })
          : await Promise.all([
              getDocs(query(collection(db, 'pages'), where('status', '==', 'approved'), limit(50))),
              getDocs(query(collection(db, 'pages'), where('creatorId', '==', prof.uid), limit(15))),
            ]).then(([approvedSnap, mineSnap]) => {
              const pageMap = new Map<string, CampusPage>();
              approvedSnap.docs.forEach((d) =>
                pageMap.set(d.id, { id: d.id, ...(d.data() as Omit<CampusPage, 'id'>) })
              );
              mineSnap.docs.forEach((d) =>
                pageMap.set(d.id, { id: d.id, ...(d.data() as Omit<CampusPage, 'id'>) })
              );
              return Array.from(pageMap.values());
            });
        const sortedPages = rawPages.sort((a, b) => (b.followerCount || 0) - (a.followerCount || 0));
        setPages(sortedPages);
        writeWorkspaceCache('pages', prof.uid, isAdmin, sortedPages);
      };

      const fetchUsers = async () => {
        const usersQuery = isAdmin
          ? query(collection(db, 'users'), limit(200))
          : query(collection(db, 'users'), where('verificationStatus', '==', 'verified'), limit(150));
        const userSnap = await getDocs(usersQuery);
        const list = userSnap.docs.map((d) => d.data() as UserProfile);
        setUsers(list);
        writeWorkspaceCache('users', prof.uid, isAdmin, list);
      };

      if (tab === 'beranda') {
        await fetchPosts();
      } else if (tab === 'page') {
        await fetchPages();
      } else if (tab === 'akademik') {
        const courseSnap = await getDocs(query(collection(db, 'courses'), limit(100))).catch(() => null);
        if (courseSnap) {
          const list = courseSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SharedCourseSchedule, 'id'>),
          }));
          setSharedCourses(list);
          writeWorkspaceCache('courses', prof.uid, isAdmin, list);
        }
      } else if (tab === 'admin' && isAdmin) {
        const [, repSnap] = await Promise.all([
          fetchUsers(),
          getDocs(query(collection(db, 'reports'), limit(50))).catch(() => null),
        ]);
        if (repSnap) {
          setReports(repSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReportItem, 'id'>) })));
        }
      }
    } catch {
      // keep existing UI data if silent background refresh fails
    } finally {
      tabRefreshBusyRef.current[tab] = false;
    }
  }, [fetchPostsPage]);

  useEffect(() => {
    if (prevTabRef.current === null) {
      prevTabRef.current = activeTab;
      return;
    }
    if (prevTabRef.current === activeTab) return;
    prevTabRef.current = activeTab;
    if (activeTab === 'beranda') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    if (profile && (profile.verificationStatus === 'verified' || hasAdminAccess(profile))) {
      void refreshTabData(activeTab, profile);
    }
  }, [activeTab, profile, refreshTabData]);

  // Compact online presence fetch (one-time getDocs instead of O(N^2) onSnapshot fan-out!)
  const fetchPresenceSnapshot = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastPresenceFetchRef.current < 180_000) return;
    lastPresenceFetchRef.current = now;
    try {
      const snap = await getDocs(query(collection(db, 'presence'), limit(150)));
      const next: Record<string, UserPresence> = {};
      snap.docs.forEach((d) => {
        next[d.id] = d.data({ serverTimestamps: 'estimate' }) as UserPresence;
      });
      setPresenceMap((prev) => ({ ...prev, ...next }));
    } catch (err) {
      console.warn('[Baruga USY] Gagal membaca status aktif:', err);
    }
  }, []);

  const writeOwnPresence = useCallback(async (uid: string, online: boolean, force = false) => {
    const now = Date.now();
    const prev = lastPresenceWriteRef.current;
    if (!force && prev && prev.uid === uid && prev.online === online && now - prev.at < 60_000) {
      return;
    }
    lastPresenceWriteRef.current = { uid, online, at: now };
    const device = detectClientDevice();
    setPresenceMap((cur) => ({
      ...cur,
      [uid]: {
        uid,
        isOnline: online,
        device,
        lastSeenAt: { toMillis: () => now } as UserPresence['lastSeenAt'],
      },
    }));
    try {
      await setDoc(doc(db, 'presence', uid), {
        uid,
        isOnline: online,
        device,
        lastSeenAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn('[Baruga USY] Gagal memperbarui status aktif:', err);
    }
  }, []);

  useEffect(() => {
    if (!profile || (profile.verificationStatus !== 'verified' && !hasAdminAccess(profile))) return;
    const uid = profile.uid;

    const pushCurrent = (force = false) => {
      const visible = document.visibilityState === 'visible';
      const shouldBeOnline = showOnlineOn && visible;
      if (!shouldBeOnline && (!lastPresenceWriteRef.current || !lastPresenceWriteRef.current.online)) {
        return;
      }
      void writeOwnPresence(uid, shouldBeOnline, force);
    };

    pushCurrent(false);
    void fetchPresenceSnapshot(false);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && showOnlineOn) {
        void writeOwnPresence(uid, true, false);
      }
    }, 6 * 60 * 1000);
    const onVisibility = () => {
      pushCurrent(false);
      if (document.visibilityState === 'visible') {
        void fetchPresenceSnapshot(false);
      }
    };
    const onEvent = () => {
      if (document.visibilityState === 'visible' && showOnlineOn) {
        void writeOwnPresence(uid, true, false);
      }
    };
    const onPageHide = () => {
      if (lastPresenceWriteRef.current?.online) {
        void writeOwnPresence(uid, false, true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onEvent);
    window.addEventListener('online', onEvent);
    window.addEventListener('pageshow', onEvent);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onEvent);
      window.removeEventListener('online', onEvent);
      window.removeEventListener('pageshow', onEvent);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [profile?.uid, profile?.verificationStatus, profile?.role, profile?.isAdmin, showOnlineOn, writeOwnPresence, fetchPresenceSnapshot]);

  // Refresh presence snapshot opportunistically when opening Pesan tab (respects 3-min cooldown)
  useEffect(() => {
    if (activeTab !== 'pesan' || !profile) return;
    void fetchPresenceSnapshot(false);
  }, [activeTab, profile, fetchPresenceSnapshot]);

  // Subscribe to personal notifications in real time
  useEffect(() => {
    if (!profile || (profile.verificationStatus !== 'verified' && !hasAdminAccess(profile))) return;
    setLoadingNotifications(true);
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', profile.uid),
      limit(50)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const nowMs = Date.now();
        const allItems = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<NotificationItem, 'id'>),
        }));
        const expiredItems = allItems.filter((item) => isNotificationExpired(item, nowMs));
        const list = allItems
          .filter((item) => !isNotificationExpired(item, nowMs))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

        const toDelete = expiredItems.filter((item) => !deletedExpiredNotifIdsRef.current.has(item.id));
        if (toDelete.length > 0) {
          const batch = writeBatch(db);
          toDelete.slice(0, 100).forEach((item) => {
            deletedExpiredNotifIdsRef.current.add(item.id);
            batch.delete(doc(db, 'notifications', item.id));
          });
          batch.commit().catch(() => {
            // silent background cleanup
          });
        }

        let hasNewUnread = false;
        const nextIds = new Set<string>();
        list.forEach((item) => {
          nextIds.add(item.id);
          if (notifPrimedRef.current && !notifIdsRef.current.has(item.id) && !item.read) {
            hasNewUnread = true;
          }
        });
        notifIdsRef.current = nextIds;
        notifPrimedRef.current = true;
        setNotifications(list);
        setLoadingNotifications(false);
        if (hasNewUnread && msgSoundRef.current) {
          playMessageSound();
        }
      },
      () => {
        setLoadingNotifications(false);
      }
    );
    return unsubscribe;
  }, [profile?.uid, profile?.verificationStatus, profile?.role, profile?.isAdmin]);

  // Live chat summary listener for incoming message chime (scoped strictly to user's own chats)
  useEffect(() => {
    if (!profile || (profile.verificationStatus !== 'verified' && !hasAdminAccess(profile))) return;
    const q = query(
      collection(db, 'chats'),
      where('participantIds', 'array-contains', profile.uid),
      limit(30)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatRoom, 'id'>) }))
          .sort((a, b) => toMillis(b.lastMessageAt) - toMillis(a.lastMessageAt));

        let shouldChime = false;
        const nextMap: Record<string, number> = {};
        list.forEach((room) => {
          const ts = toMillis(room.lastMessageAt);
          nextMap[room.id] = ts;
          const prevTs = chatTimestampsRef.current[room.id] || 0;
          if (
            chatListenerPrimedRef.current &&
            ts > prevTs &&
            room.lastSenderName &&
            room.lastSenderName !== profile.displayName
          ) {
            shouldChime = true;
          }
        });
        chatTimestampsRef.current = nextMap;
        chatListenerPrimedRef.current = true;
        setChats(list);

        if (shouldChime && msgSoundRef.current) {
          playMessageSound();
        }
      },
      () => {
        // keep existing chat list if snapshot fails
      }
    );
    return unsubscribe;
  }, [profile?.uid, profile?.verificationStatus, profile?.role, profile?.isAdmin, profile?.displayName]);

  // Persist per-room seen timestamps locally to drive unread Pesan animation accurately
  useEffect(() => {
    if (!profile?.uid) {
      setChatSeenMap({});
      return;
    }
    try {
      const raw = localStorage.getItem(`baruga_chat_seen_${profile.uid}`);
      setChatSeenMap(raw ? (JSON.parse(raw) as Record<string, number>) : {});
    } catch {
      setChatSeenMap({});
    }
  }, [profile?.uid]);

  const markChatSeen = useCallback(
    (roomId: string, seenTs?: number) => {
      if (!profile?.uid || !roomId) return;
      const room = chats.find((c) => c.id === roomId);
      const stamp = Math.max(Date.now(), seenTs || 0, toMillis(room?.lastMessageAt));
      setChatSeenMap((prev) => {
        if ((prev[roomId] || 0) >= stamp) return prev;
        const next = { ...prev, [roomId]: stamp };
        try {
          localStorage.setItem(`baruga_chat_seen_${profile.uid}`, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    },
    [profile?.uid, chats]
  );

  useEffect(() => {
    if (activeTab === 'pesan' && activeChatId) {
      const room = chats.find((c) => c.id === activeChatId);
      if (room) {
        const ts = toMillis(room.lastMessageAt);
        if (ts > (chatSeenMap[activeChatId] || 0)) {
          markChatSeen(activeChatId, ts);
        }
      }
    }
  }, [activeTab, activeChatId, chats, chatSeenMap, markChatSeen]);

  // Check liked & emoji-reacted state ONCE per post ID, SKIPPING posts with zero likes/reactions!
  useEffect(() => {
    if (!profile || profile.verificationStatus !== 'verified') return;
    if (posts.length === 0) return;
    const unchecked = posts.filter((p) => !checkedPostIdsRef.current.has(p.id)).slice(0, 20);
    if (unchecked.length === 0) return;
    unchecked.forEach((p) => checkedPostIdsRef.current.add(p.id));

    const postsWithReactions = unchecked.filter((p) =>
      Object.values(p.reactionCounts || {}).some((n) => (n || 0) > 0)
    );
    const postsWithLegacyLikesOnly = unchecked.filter(
      (p) =>
        (p.likeCount || 0) > 0 &&
        !Object.values(p.reactionCounts || {}).some((n) => (n || 0) > 0)
    );

    if (postsWithReactions.length === 0 && postsWithLegacyLikesOnly.length === 0) return;

    let active = true;
    const syncLikesAndReactions = async () => {
      const [likeRes, reactRes] = await Promise.all([
        Promise.all(
          postsWithLegacyLikesOnly.map(async (p) => {
            try {
              const snap = await getDoc(doc(db, 'posts', p.id, 'likes', profile.uid));
              return snap.exists() ? p.id : null;
            } catch {
              return null;
            }
          })
        ),
        Promise.all(
          postsWithReactions.map(async (p) => {
            try {
              const snap = await getDoc(doc(db, 'posts', p.id, 'reactions', profile.uid));
              if (!snap.exists()) return null;
              const data = snap.data() as { emoji?: ReactionEmoji };
              return data.emoji ? ([p.id, data.emoji] as const) : null;
            } catch {
              return null;
            }
          })
        ),
      ]);
      if (active) {
        if (likeRes.some(Boolean)) {
          setLikedPostIds((prev) => {
            const next = new Set(prev);
            likeRes.forEach((id) => {
              if (id) next.add(id);
            });
            return next;
          });
        }
        if (reactRes.some(Boolean)) {
          setUserReactions((prev) => {
            const next = { ...prev };
            reactRes.forEach((entry) => {
              if (entry) next[entry[0]] = entry[1];
            });
            return next;
          });
        }
      }
    };
    syncLikesAndReactions();
    return () => {
      active = false;
    };
  }, [profile?.uid, profile?.verificationStatus, posts]);

  // Upcoming class reminder checker (every 60s, supports 24h / 6h / 1h / 30m / custom day-before time)
  useEffect(() => {
    if (!profile || profile.verificationStatus !== 'verified' || reminderPref.mode === 'off') {
      return;
    }

    const checkReminders = () => {
      const now = new Date();
      const cacheKey = `usy_link_academic_${profile.uid}`;
      let ownEntries: TimetableEntry[] = [];
      try {
        const raw = localStorage.getItem(cacheKey);
        if (raw) {
          const parsed = JSON.parse(raw) as { timetable?: TimetableEntry[] };
          if (Array.isArray(parsed.timetable)) ownEntries = parsed.timetable;
        }
      } catch {
        // ignore parse errors
      }

      const studentCourses: TimetableEntry[] =
        profile.role === 'mahasiswa'
          ? sharedCourses
              .filter((c) => {
                const sameProdi =
                  (c.studyProgram || '').trim().toLowerCase() ===
                  (profile.studyProgram || '').trim().toLowerCase();
                const sameBatch =
                  !c.batchYear ||
                  c.batchYear === 'Semua' ||
                  (profile.batchYear || '').trim() === c.batchYear.trim();
                const sameClass = doesCourseMatchStudentClass(c.classGroup, profile.classGroup);
                return sameProdi && sameBatch && sameClass;
              })
              .map((c) => ({
                id: `shared_${c.id}`,
                courseName: c.courseName,
                lecturer: c.lecturerName,
                room:
                  c.deliveryMode === 'daring'
                    ? c.room
                      ? `Daring · ${c.room}`
                      : 'Daring'
                    : c.room || 'Ruang belum diatur',
                day: c.day,
                startTime: c.startTime,
                endTime: c.endTime,
                credits: c.credits,
                color: c.color,
                studyProgram: c.studyProgram,
                batchYear: c.batchYear,
                classGroup: c.classGroup,
                deliveryMode: c.deliveryMode,
                isShared: true,
              }))
          : [];

      const merged = [...ownEntries, ...studentCourses];
      if (merged.length === 0) return;

      const sentKey = `baruga_usy_rem_sent_${profile.uid}`;
      let sentMap: Record<string, string> = {};
      try {
        const raw = localStorage.getItem(sentKey);
        if (raw) sentMap = JSON.parse(raw) as Record<string, string>;
      } catch {
        sentMap = {};
      }

      const todayStamp = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
      let changed = false;

      for (const entry of merged) {
        const targetDayIdx = DAY_NAME_BY_JS_DAY.indexOf(entry.day);
        if (targetDayIdx < 0 || !WEEK_DAYS.includes(entry.day)) continue;
        const [hh, mm] = (entry.startTime || '08:00').split(':').map((n) => Number(n) || 0);

        const nextOccurrence = new Date(now);
        const daysAhead = (targetDayIdx - now.getDay() + 7) % 7;
        nextOccurrence.setDate(now.getDate() + daysAhead);
        nextOccurrence.setHours(hh, mm, 0, 0);
        if (nextOccurrence.getTime() <= now.getTime()) {
          nextOccurrence.setDate(nextOccurrence.getDate() + 7);
        }

        const classKey = `${entry.id}_${nextOccurrence.getFullYear()}-${nextOccurrence.getMonth() + 1}-${nextOccurrence.getDate()}_${reminderPref.mode}_${reminderPref.specificTime}`;
        if (sentMap[classKey]) continue;

        let shouldFire = false;
        const diffMs = nextOccurrence.getTime() - now.getTime();
        const diffMin = diffMs / 60000;

        if (reminderPref.mode === '24h') {
          shouldFire = diffMin <= 24 * 60 && diffMin >= 24 * 60 - 10;
        } else if (reminderPref.mode === '6h') {
          shouldFire = diffMin <= 6 * 60 && diffMin >= 6 * 60 - 10;
        } else if (reminderPref.mode === '1h') {
          shouldFire = diffMin <= 60 && diffMin >= 45;
        } else if (reminderPref.mode === '30m') {
          shouldFire = diffMin <= 30 && diffMin >= 15;
        } else if (reminderPref.mode === 'custom_time') {
          const [rh, rm] = (reminderPref.specificTime || '19:00').split(':').map((n) => Number(n) || 0);
          const dayBefore = new Date(nextOccurrence);
          dayBefore.setDate(nextOccurrence.getDate() - 1);
          dayBefore.setHours(rh, rm, 0, 0);
          const deltaMin = (now.getTime() - dayBefore.getTime()) / 60000;
          shouldFire = deltaMin >= 0 && deltaMin <= 10;
        }

        if (shouldFire) {
          const classTag = entry.studyProgram
            ? ` · ${formatClassLabel(entry.studyProgram, entry.classGroup || '')}`
            : '';
          const title = `Pengingat Kelas: ${entry.courseName}`;
          const body = `${entry.day}, ${entry.startTime}–${entry.endTime} · ${entry.room}${classTag}`;
          sentMap[classKey] = todayStamp;
          changed = true;
          setReminderToast({ title, body });
          if (msgSoundRef.current) playMessageSound();
          sendBrowserNotification(title, body);
        }
      }

      if (changed) {
        try {
          localStorage.setItem(sentKey, JSON.stringify(sentMap));
        } catch {
          // ignore storage errors
        }
      }
    };

    checkReminders();
    const timer = window.setInterval(checkReminders, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [profile?.uid, profile?.verificationStatus, profile?.role, profile?.studyProgram, profile?.batchYear, profile?.classGroup, sharedCourses, reminderPref]);

  // Check followed state ONCE per approved page ID, SKIPPING pages with 0 followers!
  useEffect(() => {
    if (!profile || profile.verificationStatus !== 'verified') return;
    const approved = pages
      .filter((p) => p.status === 'approved' && !checkedPageIdsRef.current.has(p.id))
      .slice(0, 20);
    if (approved.length === 0) return;
    approved.forEach((pg) => checkedPageIdsRef.current.add(pg.id));
    const withFollowers = approved.filter((pg) => (pg.followerCount || 0) > 0);
    if (withFollowers.length === 0) return;
    let active = true;
    const syncFollows = async () => {
      const checks = withFollowers.map(async (pg) => {
        try {
          const snap = await getDoc(doc(db, 'pages', pg.id, 'followers', profile.uid));
          return snap.exists() ? pg.id : null;
        } catch {
          return null;
        }
      });
      const res = await Promise.all(checks);
      if (active && res.some(Boolean)) {
        setFollowedPageIds((prev) => {
          const next = new Set(prev);
          res.forEach((id) => {
            if (id) next.add(id);
          });
          return next;
        });
      }
    };
    syncFollows();
    return () => {
      active = false;
    };
  }, [profile?.uid, profile?.verificationStatus, pages]);

  const handleLoadMorePosts = async () => {
    if (!profile || !lastPostDoc) return;
    const isAdmin = hasAdminAccess(profile);
    try {
      const snap = await fetchPostsPage(isAdmin, POST_PAGE_SIZE, lastPostDoc);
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
    if (profile) {
      await writeOwnPresence(profile.uid, false, true);
      clearWorkspaceCache(profile.uid);
    }
    resetNavigationToHome();
    await signOut(auth);
  };

  const handleToggleMessageSound = () => {
    setMsgSoundOn((prev) => {
      const next = !prev;
      setMessageSoundEnabled(next);
      if (next) playMessageSound();
      return next;
    });
  };

  const handleToggleShowOnline = () => {
    const next = !showOnlineOn;
    setShowOnlineOn(next);
    setShowOnlineEnabled(next);
    if (profile) {
      writeOwnPresence(profile.uid, next);
    }
  };

  useEffect(() => {
    if (!profile) {
      setPushActive(false);
      return;
    }
    setPushActive(Boolean(getSavedPushTokenId(profile.uid) && getPushPermission() === 'granted'));
  }, [profile]);

  const handleTogglePushNotifications = async () => {
    if (!profile || pushBusy) return;
    setPushBusy(true);
    setPushFeedback('');
    try {
      const res = pushActive
        ? await disablePushNotifications(profile.uid)
        : await enablePushNotifications(profile);
      if (pushActive) {
        setPushActive(false);
      } else {
        setPushActive(res.ok);
      }
      setPushFeedback(res.message);
    } catch (err) {
      setPushFeedback(err instanceof Error ? err.message : 'Gagal mengatur notifikasi perangkat.');
    } finally {
      setPushBusy(false);
    }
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

  const handleReactPost = async (post: PostItem, emoji: ReactionEmoji) => {
    if (!profile) return;
    const prevEmoji = userReactions[post.id];
    const removing = prevEmoji === emoji;

    const currentCounts: Partial<Record<ReactionEmoji, number>> = { ...(post.reactionCounts || {}) };
    if (prevEmoji) {
      const nextPrev = Math.max(0, (currentCounts[prevEmoji] || 0) - 1);
      if (nextPrev > 0) currentCounts[prevEmoji] = nextPrev;
      else delete currentCounts[prevEmoji];
    }
    if (!removing) {
      currentCounts[emoji] = (currentCounts[emoji] || 0) + 1;
    }
    const nextTotal = Object.values(currentCounts).reduce((sum, n) => sum + (n || 0), 0);

    setUserReactions((prev) => {
      const next = { ...prev };
      if (removing) delete next[post.id];
      else next[post.id] = emoji;
      return next;
    });
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id ? { ...p, reactionCounts: currentCounts, likeCount: nextTotal } : p
      )
    );

    try {
      const batch = writeBatch(db);
      const reactRef = doc(db, 'posts', post.id, 'reactions', profile.uid);
      const postRef = doc(db, 'posts', post.id);
      if (removing) {
        batch.delete(reactRef);
      } else {
        batch.set(reactRef, { uid: profile.uid, emoji, createdAt: serverTimestamp() });
      }
      batch.update(postRef, {
        reactionCounts: currentCounts,
        likeCount: nextTotal,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      if (!removing && post.authorId !== profile.uid) {
        dispatchNotifications({
          recipientIds: [post.authorId],
          sender: profile,
          type: 'reaction',
          title: `${profile.displayName} bereaksi ${emoji} pada kiriman Anda`,
          body: (post.content || '').slice(0, 120),
          targetType: 'post',
          targetId: post.id,
        }).catch(() => {});
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `posts/${post.id}/reactions/${profile.uid}`);
    }
  };

  const handleMarkNotifRead = async (notif: NotificationItem) => {
    if (notif.read) return;
    setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n)));
    try {
      await setDoc(doc(db, 'notifications', notif.id), { read: true }, { merge: true });
    } catch {
      // ignore transient error
    }
  };

  const handleMarkAllNotifRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => batch.update(doc(db, 'notifications', n.id), { read: true }));
      await batch.commit();
    } catch {
      // ignore transient error
    }
  };

  const handleDeleteNotif = async (notifId: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notifId));
    try {
      await deleteDoc(doc(db, 'notifications', notifId));
    } catch {
      // ignore transient error
    }
  };

  const openFocusedPost = useCallback(
    async (postId: string, commentId = '', cached?: PostItem | null) => {
      setFocusedPostId(postId);
      setHighlightedCommentId(commentId);
      setViewedMember(null);
      setSelectedPageId(null);
      setActiveTab('beranda');
      window.scrollTo({ top: 0, behavior: 'smooth' });

      const existing = cached || posts.find((p) => p.id === postId) || null;
      if (existing) {
        setFocusedPostCache(existing);
        setLoadingFocusedPost(false);
        return;
      }
      setFocusedPostCache(null);
      setLoadingFocusedPost(true);
      try {
        const snap = await getDoc(doc(db, 'posts', postId));
        if (snap.exists()) {
          const loaded = { id: snap.id, ...(snap.data() as Omit<PostItem, 'id'>) };
          setFocusedPostCache(loaded);
          setPosts((prev) => (prev.some((p) => p.id === loaded.id) ? prev : [loaded, ...prev]));
        } else {
          setFocusedPostId(null);
          setFocusedPostCache(null);
          setHighlightedCommentId('');
        }
      } catch {
        setFocusedPostId(null);
        setFocusedPostCache(null);
      } finally {
        setLoadingFocusedPost(false);
      }
    },
    [posts]
  );

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'BARUGA_OPEN_TAB') return;
      const tab = event.data?.tab;
      if (tab === 'pesan') {
        setViewedMember(null);
        if (event.data?.chatId) setActiveChatId(String(event.data.chatId));
        setActiveTab('pesan');
      } else if (tab === 'beranda' && event.data?.postId) {
        void openFocusedPost(String(event.data.postId), String(event.data.commentId || ''));
      } else {
        setViewedMember(null);
        setActiveTab('akademik');
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [openFocusedPost]);

  const handleOpenNotifTarget = (notif: NotificationItem) => {
    if (!notif.read) handleMarkNotifRead(notif);
    if (notif.targetType === 'post' && notif.targetId) {
      void openFocusedPost(notif.targetId, notif.commentId || '');
    } else if (notif.targetType === 'chat' && notif.targetId) {
      markChatSeen(notif.targetId);
      setActiveChatId(notif.targetId);
      setActiveTab('pesan');
    } else if (notif.targetType === 'page' && notif.targetId) {
      setSelectedPageId(notif.targetId);
      setActiveTab('page');
    } else if (notif.targetType === 'academic') {
      setActiveTab('akademik');
    } else if (notif.targetType === 'profile' && notif.targetId) {
      handleOpenProfile(notif.targetId);
    } else {
      setFocusedPostId(null);
      setFocusedPostCache(null);
      setHighlightedCommentId('');
      setActiveTab('beranda');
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
    if (!following && !hasPageManagers(page)) return;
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

  const updateUsersWithCache = useCallback(
    (updater: (prev: UserProfile[]) => UserProfile[]) => {
      setUsers((prev) => {
        const next = updater(prev);
        if (profile?.uid && prev.length > 0) {
          writeWorkspaceCache('users', profile.uid, hasAdminAccess(profile), next);
        }
        return next;
      });
    },
    [profile]
  );

  const handleStartDmFromAnywhere = async (targetUid: string, targetName: string) => {
    if (!profile || targetUid === profile.uid) return;
    const dmId = makeDmChatId(profile.uid, targetUid);
    const existing = chats.find((c) => c.id === dmId);
    if (!existing) {
      const targetUser = users.find((u) => u.uid === targetUid);
      if (targetUid.startsWith('pre_') || targetUser?.claimStatus === 'unclaimed') {
        return;
      }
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
    const isLegacyPreset = viewedMember.uid.startsWith('pre_');
    const inferredRole: UserProfile['role'] = samplePost?.authorRole
      ? samplePost.authorRole
      : viewedMember.uid.startsWith('pre_staf_')
      ? 'staf'
      : isLegacyPreset
      ? 'dosen'
      : 'mahasiswa';
    return {
      uid: viewedMember.uid,
      displayName: viewedMember.fallbackName || samplePost?.authorName || 'Civitas USY',
      role: inferredRole,
      faculty: samplePost?.authorFaculty || '',
      studyProgram: samplePost?.authorStudyProgram || '',
      nimNidn: '',
      batchYear: '',
      bio: '',
      verificationStatus: 'verified',
      ...(isLegacyPreset ? { claimStatus: 'unclaimed' as const } : {}),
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

  const closedGroups = useMemo(() => {
    if (!profile || profile.verificationStatus !== 'verified') {
      return { kelasGroups: [] as ClosedGroupInfo[], mkGroups: [] as ClosedGroupInfo[] };
    }
    return computeUserClosedGroups(profile, users, sharedCourses);
  }, [profile, users, sharedCourses]);

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const unreadChatIds = useMemo(() => {
    const ids = new Set<string>();
    if (!profile) return ids;
    chats.forEach((room) => {
      if (Array.isArray(room.hiddenBy) && room.hiddenBy.includes(profile.uid)) return;
      if (!room.lastSenderName || room.lastSenderName === profile.displayName) return;
      const ts = toMillis(room.lastMessageAt);
      if (ts <= 0) return;
      const seen = chatSeenMap[room.id] || 0;
      if (activeTab === 'pesan' && activeChatId === room.id) return;
      if (ts > seen) ids.add(room.id);
    });
    return ids;
  }, [chats, profile, chatSeenMap, activeTab, activeChatId]);

  const unreadChatCount = unreadChatIds.size;

  const focusedPost = useMemo(() => {
    if (!focusedPostId) return null;
    return posts.find((p) => p.id === focusedPostId) || focusedPostCache;
  }, [focusedPostId, posts, focusedPostCache]);

  // In-app refresh (button + mobile pull-to-refresh without F5)
  const PULL_THRESHOLD = 68;
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshToast, setRefreshToast] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const pullStartYRef = useRef<number | null>(null);
  const pullDistanceRef = useRef(0);
  const refreshToastTimerRef = useRef<number | null>(null);

  const handleManualRefresh = useCallback(async () => {
    if (!profile || profile.verificationStatus !== 'verified' || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.all([
        loadWorkspaceData(profile, { silent: true, forceRefresh: true }),
        fetchPresenceSnapshot(true),
      ]);
      setRefreshToast(true);
      if (refreshToastTimerRef.current) window.clearTimeout(refreshToastTimerRef.current);
      refreshToastTimerRef.current = window.setTimeout(() => setRefreshToast(false), 1600);
    } finally {
      setIsRefreshing(false);
      setPullDistance(0);
      pullDistanceRef.current = 0;
    }
  }, [profile, isRefreshing, loadWorkspaceData, fetchPresenceSnapshot]);

  useEffect(() => {
    return () => {
      if (refreshToastTimerRef.current) window.clearTimeout(refreshToastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!profile || profile.verificationStatus !== 'verified') return;

    const onTouchStart = (e: TouchEvent) => {
      if (isRefreshing || showSettings || window.scrollY > 0) {
        pullStartYRef.current = null;
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && target.closest('input, textarea, select, [data-no-pull="true"]')) {
        pullStartYRef.current = null;
        return;
      }
      pullStartYRef.current = e.touches[0]?.clientY ?? null;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (pullStartYRef.current === null || isRefreshing) return;
      if (window.scrollY > 0) {
        pullStartYRef.current = null;
        if (pullDistanceRef.current !== 0) {
          pullDistanceRef.current = 0;
          setPullDistance(0);
        }
        return;
      }
      const currentY = e.touches[0]?.clientY ?? pullStartYRef.current;
      const dy = currentY - pullStartYRef.current;
      if (dy > 8) {
        const damped = Math.min(92, Math.round((dy - 8) * 0.48));
        pullDistanceRef.current = damped;
        setPullDistance(damped);
      } else if (pullDistanceRef.current !== 0) {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    const onTouchEnd = () => {
      const dist = pullDistanceRef.current;
      pullStartYRef.current = null;
      if (dist >= PULL_THRESHOLD && !isRefreshing) {
        setPullDistance(52);
        pullDistanceRef.current = 52;
        void handleManualRefresh();
      } else if (dist !== 0) {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [profile, isRefreshing, showSettings, handleManualRefresh]);

  // Public read-only timeline preview + interaction auth wall for signed-out / unverified visitors
  if (authLoading || !authUser || !profile || profile.verificationStatus !== 'verified') {
    const isAdminEmailPending = Boolean(
      authUser && !profile && authUser.email === ADMIN_EMAIL && !authError
    );
    if (authLoading || isAdminEmailPending) {
      return (
        <ErrorBoundary>
          <div className="min-h-screen flex items-center justify-center bg-[#F6F7FA] dark:bg-[#0C0E17]">
            <div className="flex flex-col items-center gap-4">
              <div className="flex items-center gap-4">
                <img src={LOGO_BARUGA} alt="Baruga USY" className="w-12 h-12 object-contain rounded-xl" />
                <span className="h-9 w-px bg-[#D7DCE8] dark:bg-[#2E344A]" aria-hidden="true" />
                <img src={LOGO_PDTI} alt="PDTI USY" className="w-11 h-11 object-contain" />
              </div>
              <div className="text-sm font-medium text-[#585E75] dark:text-[#A4AAC2]">
                Menyiapkan Baruga USY...
              </div>
            </div>
          </div>
        </ErrorBoundary>
      );
    }
    const hasPendingInvite = Boolean(inviteToken);
    const showGate = authWallReason !== null || hasPendingInvite || (authUser && !profile);
    if (!showGate) {
      return (
        <ErrorBoundary>
          <PublicTimelineView
            authUser={authUser}
            profile={profile}
            isDark={isDark}
            heroBannerUrl={heroBannerUrl || undefined}
            heroBannerReady={heroBannerReady}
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
          wallReason={
            authWallReason ||
            (hasPendingInvite ? 'mengaktifkan tautan undangan profil Baruga USY' : undefined)
          }
          heroBannerUrl={heroBannerUrl || undefined}
          heroBannerReady={heroBannerReady}
          inviteToken={inviteToken || undefined}
          onClearInvite={handleClearInvite}
          onClose={
            authLoading
              ? undefined
              : () => {
                  setAuthWallReason(null);
                  if (hasPendingInvite && !authUser) handleClearInvite();
                }
          }
        />
      </ErrorBoundary>
    );
  }

  // Desktop sidebar includes Pemberitahuan directly below Beranda
  const sidebarNavItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'beranda', label: 'Beranda', icon: Home },
    { id: 'notifikasi', label: 'Pemberitahuan', icon: Bell },
    { id: 'akademik', label: 'Akademik', icon: CalendarDays },
    { id: 'page', label: 'Laman', icon: LayoutGrid },
    { id: 'pesan', label: 'Pesan', icon: MessageCircle },
    { id: 'profil', label: 'Profil', icon: UserIcon },
  ];

  // Mobile bottom navigation keeps 5 thumb-reachable tabs; Pemberitahuan bell lives in top bar
  const mobileNavItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'beranda', label: 'Beranda', icon: Home },
    { id: 'akademik', label: 'Akademik', icon: CalendarDays },
    { id: 'page', label: 'Laman', icon: LayoutGrid },
    { id: 'pesan', label: 'Pesan', icon: MessageCircle },
    { id: 'profil', label: 'Profil', icon: UserIcon },
  ];

  const isDevUser = isDevAccount(profile);
  const sidebarDisplayName = isDevUser ? DEV_DISPLAY_NAME : profile.displayName;

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#F6F7FA] dark:bg-[#0C0E17] text-[#111322] dark:text-[#F1F3FA] flex flex-col lg:flex-row">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-white dark:bg-[#121520] border-r border-[#E4E7F0] dark:border-[#24293B] p-5 justify-between z-30">
          <div className="space-y-7">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('beranda');
                  setSelectedPageId(null);
                  setViewedMember(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                aria-label="Kembali ke Beranda Baruga USY"
                className="flex items-center gap-2.5 px-2 py-1 rounded-xl hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E] transition-colors cursor-pointer text-left min-w-0"
              >
                <img src={LOGO_BARUGA} alt="Baruga USY" className="w-8 h-8 object-contain shrink-0 rounded-lg" />
                <span className="text-lg font-extrabold tracking-tight whitespace-nowrap">
                  <span className="text-pdti-gradient">Baruga</span> USY
                </span>
              </button>
              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={isRefreshing}
                title="Muat ulang data (tanpa F5)"
                aria-label="Muat ulang data"
                className="p-2 rounded-xl text-[#585E75] dark:text-[#9AA1BA] hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E] hover:text-[#3E4095] dark:hover:text-[#CFA6F7] transition-colors disabled:opacity-60 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setShowUniversalSearch(true)}
                className="w-full flex items-center justify-between gap-2 pl-3 pr-2.5 py-2 text-xs rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] text-[#69708A] dark:text-[#8F96B2] hover:border-[#673A94]/40 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Search className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {timelineSearch || 'Cari semua...'}
                  </span>
                </span>
                <kbd className="hidden xl:inline-flex px-1.5 py-0.5 rounded bg-white dark:bg-[#171B29] border border-[#DCE0EC] dark:border-[#2C3247] text-[10px] font-mono text-[#69708A] dark:text-[#8F96B2] shrink-0">
                  Ctrl K
                </kbd>
              </button>

              <nav className="space-y-1">
                {sidebarNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id && !(item.id === 'profil' && viewedMember);
                  const alertCount =
                    item.id === 'notifikasi'
                      ? unreadNotifCount
                      : item.id === 'pesan'
                      ? unreadChatCount
                      : 0;
                  const hasAlert = alertCount > 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                        onClick={() => {
                          if (item.id === 'pesan' && activeTab !== 'pesan' && unreadChatCount > 0) {
                            setActiveChatId(null);
                          }
                          setActiveTab(item.id);
                          if (item.id !== 'page') setSelectedPageId(null);
                          if (item.id === 'profil') setViewedMember(null);
                          if (item.id === 'beranda') {
                            setFocusedPostId(null);
                            setFocusedPostCache(null);
                            setHighlightedCommentId('');
                          }
                        }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-pdti-gradient text-white shadow-xs'
                          : 'text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <span className="relative inline-flex items-center justify-center shrink-0">
                          {hasAlert && (
                            <span
                              className={`pointer-events-none absolute -inset-1.5 rounded-full bell-alert-halo ${
                                active ? 'bg-white/35' : 'bg-[#C62C90]/30'
                              }`}
                            />
                          )}
                          <Icon className={`relative w-4 h-4 shrink-0 ${hasAlert ? 'bell-alert-ring' : ''}`} />
                          {hasAlert && (
                            <span
                              className={`absolute -top-2 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center tabular-nums leading-none ring-2 ${
                                active
                                  ? 'bg-white text-[#C62C90] ring-[#673A94]'
                                  : 'bg-[#C62C90] text-white ring-white dark:ring-[#121520]'
                              }`}
                            >
                              {alertCount > 99 ? '99+' : alertCount}
                            </span>
                          )}
                        </span>
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>

            {hasAdminAccess(profile) && (
              <div className="pt-2 border-t border-[#EFF1F6] dark:border-[#212638]">
                <button
                  type="button"
                  onClick={() => {
                    setViewedMember(null);
                    setSelectedPageId(null);
                    setActiveTab('admin');
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                    activeTab === 'admin'
                      ? 'bg-pdti-gradient text-white shadow-xs'
                      : 'text-[#673A94] dark:text-[#CFA6F7] bg-[#673A94]/8 dark:bg-[#673A94]/20 hover:bg-[#673A94]/14'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    Admin Panel
                  </span>
                  {adminPendingCount > 0 && (
                    <span
                      className={`text-xs font-mono tabular-nums ${
                        activeTab === 'admin' ? 'text-white' : 'text-[#C62C90] dark:text-[#F095CE]'
                      }`}
                    >
                      {adminPendingCount}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2.5 pt-4 border-t border-[#EFF1F6] dark:border-[#212638]">
            <button
              type="button"
              onClick={() => {
                setViewedMember(null);
                setActiveTab('profil');
              }}
              className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-[#F3F4F9] dark:hover:bg-[#1B1F2E] text-left cursor-pointer"
            >
              <UserAvatar
                name={sidebarDisplayName}
                role={profile.role}
                photoUrl={profile.photoUrl}
                variant="pdti-gradient"
                isOnline={showOnlineOn && isUserOnline(presenceMap[profile.uid])}
                onlineDevice={presenceMap[profile.uid]?.device}
                className="w-9 h-9"
              />
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{sidebarDisplayName}</div>
                <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                  {isDevUser ? (
                    <span className="text-[#673A94] dark:text-[#CFA6F7] font-medium">developer account</span>
                  ) : (
                    (() => {
                      const id = timelineIdentity({
                        role: profile.role,
                        studyProgram: profile.studyProgram,
                        faculty: profile.faculty,
                        staffUnit: profile.staffUnit,
                      });
                      return id.secondary ? `${id.primary} · ${id.secondary}` : id.primary;
                    })()
                  )}
                </div>
              </div>
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-[#4F556D] dark:text-[#AEB4CC] bg-[#F6F7FA] dark:bg-[#191D2B] hover:bg-[#ECEEF5] dark:hover:bg-[#22273A] transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 shrink-0" />
                Pengaturan
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-[#A8207A] dark:text-[#F095CE] bg-[#FDF0F8] dark:bg-[#C62C90]/15 hover:bg-[#F9E0F0] dark:hover:bg-[#C62C90]/25 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                Keluar
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Top Bar (compact, enlarged tap targets & search magnifier) */}
        <header className="lg:hidden sticky top-0 z-30 bg-white/95 dark:bg-[#121520]/95 backdrop-blur border-b border-[#E4E7F0] dark:border-[#24293B]">
          <div className="h-15 px-3.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('beranda');
                setSelectedPageId(null);
                setViewedMember(null);
                setFocusedPostId(null);
                setFocusedPostCache(null);
                setHighlightedCommentId('');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              aria-label="Kembali ke Beranda Baruga USY"
              className="flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <img src={LOGO_BARUGA} alt="Baruga USY" className="w-9 h-9 object-contain rounded-lg" />
              <span className="text-[17px] leading-none font-extrabold tracking-tight whitespace-nowrap">
                <span className="text-pdti-gradient">Baruga</span> USY
              </span>
            </button>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowUniversalSearch(true)}
                aria-label="Cari semua"
                title="Cari kiriman, orang, laman, MK, atau #tagar"
                className={`p-2.5 rounded-xl cursor-pointer ${
                  showUniversalSearch || timelineSearch
                    ? 'bg-[#673A94]/12 text-[#673A94] dark:text-[#D5B8FF]'
                    : 'text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233]'
                }`}
              >
                <Search className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={isRefreshing}
                aria-label="Muat ulang data"
                title="Muat ulang data"
                className="p-2.5 rounded-xl text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`w-5 h-5 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewedMember(null);
                  setSelectedPageId(null);
                  setActiveTab('notifikasi');
                }}
                aria-label="Pemberitahuan"
                className={`relative p-2.5 rounded-xl cursor-pointer ${
                  activeTab === 'notifikasi'
                    ? 'bg-[#673A94]/12 text-[#673A94] dark:text-[#D5B8FF]'
                    : 'text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233]'
                }`}
              >
                {unreadNotifCount > 0 && (
                  <span className="pointer-events-none absolute inset-1 rounded-full bg-[#C62C90]/25 bell-alert-halo" />
                )}
                <Bell className={`relative w-5 h-5 ${unreadNotifCount > 0 ? 'bell-alert-ring' : ''}`} />
                {unreadNotifCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C62C90] text-white text-[9px] font-bold flex items-center justify-center tabular-nums leading-none ring-2 ring-white dark:ring-[#121520]">
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
              </button>
              {hasAdminAccess(profile) && adminPendingCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setViewedMember(null);
                    setActiveTab('admin');
                  }}
                  aria-label="Admin Panel"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#C62C90]/10 text-[#A8207A] dark:text-[#F4A6D6] text-xs font-semibold tabular-nums cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {adminPendingCount}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                aria-label="Pengaturan"
                className="p-2.5 rounded-xl text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
              >
                <Settings className="w-5 h-5" />
              </button>
            </div>
          </div>

        </header>

        {/* Upcoming class reminder toast banner */}
        {reminderToast && (
          <div className="fixed top-16 lg:top-5 right-4 z-50 max-w-sm w-[calc(100%-2rem)] bg-white dark:bg-[#181C2B] border border-[#673A94]/30 rounded-2xl shadow-lg p-3.5 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-pdti-gradient text-white flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <button
              type="button"
              onClick={() => {
                setReminderToast(null);
                setActiveTab('akademik');
              }}
              className="min-w-0 flex-1 text-left cursor-pointer"
            >
              <div className="text-xs font-bold text-[#111322] dark:text-[#F1F3FA] truncate">
                {reminderToast.title}
              </div>
              <div className="text-[11px] text-[#585E75] dark:text-[#9AA1BA] leading-snug">
                {reminderToast.body}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setReminderToast(null)}
              className="p-1 text-[#69708A] hover:text-[#111322] dark:hover:text-white cursor-pointer"
              aria-label="Tutup pengingat"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Viewport */}
        <main
          className={`flex-1 lg:pl-64 ${
            activeTab === 'pesan'
              ? 'pb-20 lg:pb-0 lg:h-dvh lg:overflow-hidden'
              : 'pb-24 lg:pb-10'
          }`}
        >
          <div
            className={`mx-auto px-4 sm:px-6 ${
              activeTab === 'pesan'
                ? 'max-w-5xl py-4 lg:py-5 lg:h-full lg:flex lg:flex-col'
                : activeTab === 'akademik'
                ? 'max-w-5xl py-5 lg:py-7'
                : 'max-w-5xl py-5 lg:py-7 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start'
            }`}
          >
            <div
              className={
                activeTab === 'pesan'
                  ? 'w-full lg:flex-1 lg:min-h-0'
                  : activeTab === 'akademik'
                  ? 'w-full'
                  : 'xl:col-span-8 w-full min-w-0'
              }
            >
              {/* Pull-to-refresh floating indicator & refresh confirmation toast (centered in active column) */}
              {(pullDistance > 12 || isRefreshing) && (
                <div className="sticky top-16 lg:top-5 z-40 h-0 overflow-visible pointer-events-none flex justify-center items-start">
                  <div
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white dark:bg-[#181C2B] border border-[#DCE0EC] dark:border-[#2E344A] shadow-md text-xs font-semibold text-[#3E4095] dark:text-[#CFA6F7] whitespace-nowrap transition-transform duration-150"
                    style={{ transform: `translateY(${Math.min(28, Math.round(pullDistance * 0.35))}px)` }}
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`}
                      style={
                        isRefreshing ? undefined : { transform: `rotate(${Math.min(320, pullDistance * 4)}deg)` }
                      }
                    />
                    <span>
                      {isRefreshing
                        ? 'Memuat ulang...'
                        : pullDistance >= PULL_THRESHOLD
                        ? 'Lepas untuk muat ulang'
                        : 'Tarik untuk muat ulang'}
                    </span>
                  </div>
                </div>
              )}

              {refreshToast && !isRefreshing && (
                <div className="sticky top-16 lg:top-5 z-40 h-0 overflow-visible pointer-events-none flex justify-center items-start">
                  <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#111322] dark:bg-white text-white dark:text-[#111322] shadow-md text-xs font-semibold whitespace-nowrap">
                    <RefreshCw className="w-3 h-3 shrink-0" />
                    Halaman diperbarui
                  </div>
                </div>
              )}

              {activeTab === 'beranda' && (
                <div className="space-y-4">
                  {/* Mobile / Tablet compact Kelas & MK closed groups bar */}
                  {!focusedPost && (closedGroups.kelasGroups.length > 0 || closedGroups.mkGroups.length > 0) && (
                    <div className="xl:hidden">
                      <ClosedGroupsCard
                        kelasGroups={closedGroups.kelasGroups}
                        mkGroups={closedGroups.mkGroups}
                        isAdmin={hasAdminAccess(profile)}
                        compact
                        onOpenGroup={(grp) => setActiveClosedGroup(grp)}
                      />
                    </div>
                  )}
                  <TimelineView
                    currentUser={profile}
                    allUsers={users}
                    presenceMap={presenceMap}
                    posts={posts}
                  loading={loadingData}
                  hasMore={hasMorePosts}
                  searchTerm={timelineSearch}
                  onSearchChange={setTimelineSearch}
                  activeHashtag={activeHashtag}
                  onHashtagChange={(tag) => {
                    setActiveHashtag(tag);
                    setFocusedPostId(null);
                    setFocusedPostCache(null);
                    setHighlightedCommentId('');
                  }}
                  focusedPost={focusedPost}
                  loadingFocusedPost={loadingFocusedPost}
                  highlightedCommentId={highlightedCommentId}
                  onSelectPost={(post) => {
                    if (!post) {
                      setFocusedPostId(null);
                      setFocusedPostCache(null);
                      setHighlightedCommentId('');
                    } else {
                      void openFocusedPost(post.id, '', post);
                    }
                  }}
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
                  onPostDeleted={(postId) => {
                    setPosts((prev) => prev.filter((p) => p.id !== postId));
                    if (focusedPostId === postId) {
                      setFocusedPostId(null);
                      setFocusedPostCache(null);
                    }
                  }}
                  onPostUpdated={(postId, patch) => {
                    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)));
                    setFocusedPostCache((cur) => (cur && cur.id === postId ? { ...cur, ...patch } : cur));
                  }}
                  likedPostIds={likedPostIds}
                  userReactions={userReactions}
                  bookmarkedPostIds={bookmarkedPostIds}
                  onToggleLike={handleToggleLike}
                  onReact={handleReactPost}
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
                </div>
              )}

              {activeTab === 'notifikasi' && (
                <NotificationsView
                  currentUser={profile}
                  notifications={notifications}
                  loading={loadingNotifications}
                  reminderPref={reminderPref}
                  onUpdateReminder={handleUpdateReminder}
                  onMarkRead={handleMarkNotifRead}
                  onMarkAllRead={handleMarkAllNotifRead}
                  onDeleteNotif={handleDeleteNotif}
                  onOpenTarget={handleOpenNotifTarget}
                />
              )}

              {activeTab === 'akademik' && (
                <AcademicView
                  currentUser={profile}
                  sharedCourses={sharedCourses}
                  allUsers={users}
                  reminderPref={reminderPref}
                  onUpdateReminder={handleUpdateReminder}
                  onCourseCreated={(course) =>
                    setSharedCourses((prev) => {
                      const exists = prev.some((c) => c.id === course.id);
                      const next = exists
                        ? prev.map((c) => (c.id === course.id ? course : c))
                        : [course, ...prev];
                      writeWorkspaceCache('courses', profile.uid, hasAdminAccess(profile), next);
                      return next;
                    })
                  }
                  onCourseDeleted={(courseId) =>
                    setSharedCourses((prev) => {
                      const next = prev.filter((c) => c.id !== courseId);
                      writeWorkspaceCache('courses', profile.uid, hasAdminAccess(profile), next);
                      return next;
                    })
                  }
                  onUpdateStudentClassGroup={async (nextClass) => {
                    await setDoc(
                      doc(db, 'users', profile.uid),
                      { classGroup: nextClass, updatedAt: serverTimestamp() },
                      { merge: true }
                    );
                    void syncPushTokenClassGroup(profile.uid, nextClass);
                    setProfile((prev) => (prev ? { ...prev, classGroup: nextClass } : prev));
                    setUsers((prev) => {
                      const next = prev.map((u) =>
                        u.uid === profile.uid ? { ...u, classGroup: nextClass } : u
                      );
                      writeWorkspaceCache('users', profile.uid, hasAdminAccess(profile), next);
                      return next;
                    });
                  }}
                />
              )}

              {activeTab === 'page' && (
                <PagesView
                  currentUser={profile}
                  allUsers={users}
                  presenceMap={presenceMap}
                  pages={pages}
                  posts={posts}
                  followedPageIds={followedPageIds}
                  selectedPageId={selectedPageId}
                  onSelectPage={setSelectedPageId}
                  onToggleFollow={handleToggleFollowPage}
                  onPageCreated={(newPage) => setPages((prev) => [newPage, ...prev])}
                  onPageUpdated={(pageId, patch) =>
                    setPages((prev) => prev.map((pg) => (pg.id === pageId ? { ...pg, ...patch } : pg)))
                  }
                  onPageDeleted={(pageId) => {
                    setPages((prev) => prev.filter((pg) => pg.id !== pageId));
                    setSelectedPageId((cur) => (cur === pageId ? null : cur));
                  }}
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
                  userReactions={userReactions}
                  bookmarkedPostIds={bookmarkedPostIds}
                  onToggleLike={handleToggleLike}
                  onReact={handleReactPost}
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
                  presenceMap={presenceMap}
                  activeChatId={activeChatId}
                  unreadChatIds={unreadChatIds}
                  onSelectChat={(chatId) => {
                    if (chatId) markChatSeen(chatId);
                    setActiveChatId(chatId);
                  }}
                  onChatCreated={(room) => setChats((prev) => [room, ...prev])}
                  onChatDeleted={(chatId) => setChats((prev) => prev.filter((c) => c.id !== chatId))}
                  onChatUpdated={(chatId, patch) =>
                    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, ...patch } : c)))
                  }
                  onOpenProfile={handleOpenProfile}
                  onMemberLoaded={(member) =>
                    updateUsersWithCache((prev) =>
                      prev.some((u) => u.uid === member.uid)
                        ? prev.map((u) => (u.uid === member.uid ? { ...u, ...member } : u))
                        : [member, ...prev]
                    )
                  }
                />
              )}

              {(activeTab === 'profil' || (activeTab === 'admin' && hasAdminAccess(profile))) && (
                <ProfileView
                  key={
                    activeTab === 'admin'
                      ? 'admin_panel'
                      : viewedMember
                      ? `member_${viewedMember.uid}_${viewedMember.openEdit ? 'edit' : 'view'}`
                      : 'self_profile'
                  }
                  adminOnly={activeTab === 'admin'}
                  currentUser={profile}
                  viewedUser={activeTab === 'admin' ? null : viewedMemberProfile}
                  viewedFallbackName={activeTab === 'admin' ? undefined : viewedMember?.fallbackName}
                  initialEditOpen={activeTab === 'admin' ? false : Boolean(viewedMember?.openEdit)}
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
                  userReactions={userReactions}
                  onToggleLike={handleToggleLike}
                  onReact={handleReactPost}
                  onToggleBookmark={handleToggleBookmark}
                  onPostDeleted={(postId) => setPosts((prev) => prev.filter((p) => p.id !== postId))}
                  onPostUpdated={(postId, patch) =>
                    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)))
                  }
                  onProfileUpdated={(patch) => setProfile((prev) => (prev ? { ...prev, ...patch } : prev))}
                  onUserCreated={(newUser) =>
                    updateUsersWithCache((prev) =>
                      prev.some((u) => u.uid === newUser.uid) ? prev : [newUser, ...prev]
                    )
                  }
                  onUserDeleted={(uid) =>
                    updateUsersWithCache((prev) => prev.filter((u) => u.uid !== uid))
                  }
                  onUserReset={(uid, restoredPreset) =>
                    updateUsersWithCache((prev) => {
                      const next = prev.filter((u) => u.uid !== uid);
                      return restoredPreset ? [restoredPreset, ...next] : next;
                    })
                  }
                  onUserModerated={(uid, patch) =>
                    updateUsersWithCache((prev) =>
                      prev.map((u) => (u.uid === uid ? { ...u, ...patch } : u))
                    )
                  }
                  onPageCreated={(newPage) =>
                    setPages((prev) => (prev.some((pg) => pg.id === newPage.id) ? prev : [newPage, ...prev]))
                  }
                  onPageModerated={(pageId, patch) =>
                    setPages((prev) => prev.map((pg) => (pg.id === pageId ? { ...pg, ...patch } : pg)))
                  }
                  onPageDeleted={(pageId) => {
                    setPages((prev) => prev.filter((pg) => pg.id !== pageId));
                    setSelectedPageId((cur) => (cur === pageId ? null : cur));
                  }}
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
                  onOpenPost={(post) => {
                    void openFocusedPost(post.id, '', post);
                  }}
                  onHashtagClick={(tag) => {
                    setActiveHashtag(tag);
                    setFocusedPostId(null);
                    setFocusedPostCache(null);
                    setActiveTab('beranda');
                  }}
                  onCreatePost={() => {
                    setViewedMember(null);
                    setFocusedPostId(null);
                    setFocusedPostCache(null);
                    setActiveHashtag('');
                    setTimelineSearch('');
                    setActiveTab('beranda');
                    try {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    } catch {
                      // ignore scroll error
                    }
                  }}
                  heroBannerUrl={heroBannerUrl || undefined}
                  heroBannerReady={heroBannerReady}
                  onUpdateHeroBanner={handleUpdateHeroBanner}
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
                        {
                          users.filter(
                            (u) => u.verificationStatus === 'verified' && isUserOnline(presenceMap[u.uid])
                          ).length
                        }
                      </div>
                      <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">Civitas Online</div>
                    </div>
                    <div>
                      <div className="font-mono font-bold text-lg tabular-nums">
                        {pages.filter((p) => p.status === 'approved').length}
                      </div>
                      <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">Laman Kampus</div>
                    </div>
                  </div>
                </div>

                <ClosedGroupsCard
                  kelasGroups={closedGroups.kelasGroups}
                  mkGroups={closedGroups.mkGroups}
                  isAdmin={hasAdminAccess(profile)}
                  onOpenGroup={(grp) => setActiveClosedGroup(grp)}
                />

                {hasAdminAccess(profile) && adminPendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewedMember(null);
                      setActiveTab('admin');
                    }}
                    className="w-full p-4 rounded-2xl bg-pdti-gradient text-white text-left space-y-1 hover:opacity-95 transition-opacity cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white/90">
                      <ShieldCheck className="w-4 h-4" />
                      Antrean Admin Panel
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
            {mobileNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id && !(item.id === 'profil' && viewedMember);
              const hasChatAlert = item.id === 'pesan' && unreadChatCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'pesan' && activeTab !== 'pesan' && unreadChatCount > 0) {
                      setActiveChatId(null);
                    }
                    setActiveTab(item.id);
                    if (item.id !== 'page') setSelectedPageId(null);
                    if (item.id === 'profil') setViewedMember(null);
                    if (item.id === 'beranda') {
                      const now = Date.now();
                      const isDoubleTap = now - lastBerandaTapRef.current < 450;
                      lastBerandaTapRef.current = now;
                      const wasOnBeranda = activeTab === 'beranda';
                      setFocusedPostId(null);
                      setFocusedPostCache(null);
                      setHighlightedCommentId('');
                      if (isDoubleTap || (wasOnBeranda && window.scrollY > 0)) {
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }
                    }
                  }}
                  className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'text-[#673A94] dark:text-[#D5B8FF]'
                      : 'text-[#69708A] dark:text-[#8F96B2]'
                  }`}
                >
                  <span className="relative inline-flex items-center justify-center">
                    {hasChatAlert && (
                      <span className="pointer-events-none absolute -inset-1.5 rounded-full bg-[#C62C90]/25 bell-alert-halo" />
                    )}
                    <Icon className={`relative w-5 h-5 ${hasChatAlert ? 'bell-alert-ring' : ''}`} />
                    {hasChatAlert && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C62C90] text-white text-[9px] font-bold flex items-center justify-center tabular-nums leading-none ring-2 ring-white dark:ring-[#121520]">
                        {unreadChatCount > 99 ? '99+' : unreadChatCount}
                      </span>
                    )}
                  </span>
                  <span className="truncate">{item.label}</span>
                  {active && (
                    <span className="absolute top-0 inset-x-5 h-0.5 rounded-full bg-pdti-gradient" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Pengaturan Modal */}
        {showSettings && (
          <div
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
            onClick={() => setShowSettings(false)}
          >
            <div
              className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-5 space-y-4 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Settings className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7]" />
                  <h2 className="text-base font-bold">Pengaturan</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="p-1.5 rounded-lg text-[#69708A] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isDark ? (
                      <Moon className="w-4 h-4 text-[#CFA6F7] shrink-0" />
                    ) : (
                      <Sun className="w-4 h-4 text-[#B47A12] shrink-0" />
                    )}
                    <div>
                      <div className="text-xs font-bold">Tema Tampilan</div>
                      <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                        Saat ini: {isDark ? 'Mode Gelap' : 'Mode Terang'}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-[#3E4095] dark:text-[#A8ADF7]">
                    Ubah
                  </span>
                </button>

                <div className="rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      installPrompt ? void handleInstallPwa() : setShowInstallHelpInSettings((v) => !v)
                    }
                    className="w-full flex items-center justify-between gap-3 p-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Download className="w-4 h-4 text-[#3E4095] dark:text-[#A8ADF7] shrink-0" />
                      <div>
                        <div className="text-xs font-bold">Pasang Aplikasi</div>
                        <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                          Tambahkan Baruga USY ke layar utama perangkat
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-[#3E4095] dark:text-[#A8ADF7]">
                      Pasang
                    </span>
                  </button>
                  {showInstallHelpInSettings && !installPrompt && (
                    <div className="px-3 pb-3 pt-1 text-[11px] text-[#585E75] dark:text-[#AEB4CC] leading-relaxed border-t border-[#E4E7F0] dark:border-[#262B3D]">
                      Buka menu browser (ikon titik tiga di Android/Chrome atau tombol Bagikan di iPhone/Safari), lalu pilih <strong>Tambahkan ke Layar Utama</strong> / <strong>Instal Aplikasi</strong>.
                    </div>
                  )}
                </div>

                {hasAdminAccess(profile) && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(false);
                      setViewedMember(null);
                      setActiveTab('admin');
                    }}
                    className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-pdti-gradient text-white text-left cursor-pointer hover:opacity-95 transition-opacity"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <div>
                        <div className="text-xs font-bold">Admin Panel</div>
                        <div className="text-[11px] text-white/85">
                          {adminPendingCount > 0
                            ? `${adminPendingCount} item menunggu tinjauan`
                            : 'Kelola verifikasi, Laman & undangan'}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-bold">Buka</span>
                  </button>
                )}

                <div className="p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2.5">
                  <button
                    type="button"
                    onClick={handleToggleMessageSound}
                    className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {msgSoundOn ? (
                        <Bell className="w-4 h-4 text-[#1D7A58] dark:text-[#7CD7B3] shrink-0" />
                      ) : (
                        <BellOff className="w-4 h-4 text-[#69708A] shrink-0" />
                      )}
                      <div>
                        <div className="text-xs font-bold">Bunyi Notifikasi Pesan</div>
                        <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                          {msgSoundOn ? 'Aktif saat ada pesan masuk baru' : 'Nonaktif (senyap)'}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`w-9 h-5 rounded-full relative transition-colors shrink-0 ${
                        msgSoundOn ? 'bg-[#673A94]' : 'bg-[#CBD0E0] dark:bg-[#2E344A]'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                          msgSoundOn ? 'translate-x-4.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={playMessageSound}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#3E4095] dark:text-[#A8ADF7] hover:opacity-80 transition-opacity cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Tes bunyi notifikasi
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {pushActive ? (
                        <Bell className="w-4 h-4 text-[#1D7A58] dark:text-[#7CD7B3] shrink-0" />
                      ) : (
                        <BellOff className="w-4 h-4 text-[#69708A] shrink-0" />
                      )}
                      <div>
                        <div className="text-xs font-bold">Notifikasi Push</div>
                        <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                          {pushActive
                            ? 'Aktif (jadwal, pesan & komentar)'
                            : 'Info jadwal, pesan & komentar saat aplikasi ditutup'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void handleTogglePushNotifications()}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer ${
                        pushActive
                          ? 'border border-[#DCE0EC] dark:border-[#2C3247] text-[#4F556D] dark:text-[#AEB4CC] hover:text-[#C62C90]'
                          : 'bg-pdti-gradient text-white'
                      }`}
                    >
                      {pushBusy
                        ? '...'
                        : pushActive
                        ? 'Nonaktifkan'
                        : 'Aktifkan notifikasi'}
                    </button>
                  </div>
                  {pushFeedback && (
                    <p className="text-[11px] leading-snug text-[#4F556D] dark:text-[#AEB4CC] border-t border-[#E4E7F0] dark:border-[#262B3D] pt-2">
                      {pushFeedback}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleToggleShowOnline}
                  className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-3.5 h-3.5 rounded-full shrink-0 flex items-center justify-center ${
                        showOnlineOn ? 'p-[1.5px] bg-pdti-gradient' : 'bg-[#CBD0E0] dark:bg-[#2E344A]'
                      }`}
                    >
                      <span className="w-full h-full rounded-full bg-white dark:bg-[#0F121D]" />
                    </span>
                    <div>
                      <div className="text-xs font-bold">Tampilkan Status Aktif</div>
                      <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                        {showOnlineOn
                          ? 'Halo gradasi PDTI tampil saat Anda aktif'
                          : 'Status aktif disembunyikan'}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`w-9 h-5 rounded-full relative transition-colors shrink-0 ${
                      showOnlineOn ? 'bg-pdti-gradient' : 'bg-[#CBD0E0] dark:bg-[#2E344A]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                        showOnlineOn ? 'translate-x-4.5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>

                {/* Keamanan & Bantuan Akun */}
                <div className="p-3.5 rounded-xl bg-[#FDF0F8]/70 dark:bg-[#C62C90]/10 border border-[#C62C90]/25 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-[#A8207A] dark:text-[#F095CE] shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs font-bold text-[#6E1750] dark:text-[#F7B6DF]">
                        Keamanan &amp; Bantuan Akun
                      </div>
                      <p className="text-[11px] text-[#585E75] dark:text-[#C7CCE0] leading-relaxed">
                        Merasa ada yang mengakses atau menyamar sebagai akun Anda? Lakukan langkah ini segera:
                      </p>
                      <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-[#454B63] dark:text-[#AEB4CC] leading-relaxed">
                        <li>Ganti kata sandi Akun Google Anda.</li>
                        <li>Aktifkan Verifikasi 2 Langkah (2FA).</li>
                        <li>Keluarkan perangkat asing dari sesi login.</li>
                      </ol>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <a
                      href="https://myaccount.google.com/security"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#151824] border border-[#C62C90]/25 text-[11px] font-semibold text-[#A8207A] dark:text-[#F095CE] hover:bg-[#FAFBFD] dark:hover:bg-[#1E2233]"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Keamanan Akun Google
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSecurityReportForm((v) => !v);
                        setSecurityReportMsg(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#A8207A] dark:bg-[#C62C90] text-white text-[11px] font-semibold hover:opacity-95 cursor-pointer"
                    >
                      <Flag className="w-3 h-3" />
                      {showSecurityReportForm ? 'Tutup Form' : 'Laporkan Penyalahgunaan Akun'}
                    </button>
                  </div>

                  {securityReportMsg && (
                    <p
                      className={`text-[11px] font-medium leading-relaxed ${
                        securityReportMsg.type === 'ok'
                          ? 'text-[#1D7A58] dark:text-[#7CD7B3]'
                          : 'text-[#C02652] dark:text-[#FF85A6]'
                      }`}
                    >
                      {securityReportMsg.text}
                    </p>
                  )}

                  {showSecurityReportForm && (
                    <form onSubmit={handleSubmitSecurityReport} className="space-y-2 pt-1.5 border-t border-[#C62C90]/15">
                      <textarea
                        rows={3}
                        required
                        maxLength={500}
                        value={securityReportReason}
                        onChange={(e) => setSecurityReportReason(e.target.value)}
                        placeholder="Jelaskan singkat kejadiannya (mis. ada unggahan/pesan yang bukan dari saya atau dugaan penyamaran akun)..."
                        className="w-full px-3 py-2 text-xs rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#C62C90]/35 resize-none"
                      />
                      <button
                        type="submit"
                        disabled={submittingSecurityReport}
                        className="w-full py-2 px-3 rounded-xl bg-pdti-gradient text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60 cursor-pointer"
                      >
                        {submittingSecurityReport ? 'Mengirim laporan...' : `Kirim ke ${DEV_DISPLAY_NAME} / PDTI`}
                      </button>
                    </form>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-[#EFF1F6] dark:border-[#212638] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#A8207A] dark:text-[#F095CE] bg-[#FDF0F8] dark:bg-[#C62C90]/15 hover:bg-[#F9E0F0] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Keluar Akun
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        )}

        <UniversalSearchModal
          open={showUniversalSearch}
          query={universalSearchQuery}
          onQueryChange={setUniversalSearchQuery}
          onClose={() => setShowUniversalSearch(false)}
          posts={posts}
          users={users}
          pages={pages}
          courses={sharedCourses}
          presenceMap={presenceMap}
          accessibleMkGroups={closedGroups.mkGroups}
          onOpenPost={(post) => {
            void openFocusedPost(post.id, '', post);
          }}
          onFilterTimeline={(q) => {
            setTimelineSearch(q);
            setActiveHashtag('');
            setFocusedPostId(null);
            setFocusedPostCache(null);
            setHighlightedCommentId('');
            setViewedMember(null);
            setSelectedPageId(null);
            setActiveTab('beranda');
          }}
          onOpenProfile={(uid, name) => handleOpenProfile(uid, name)}
          onOpenPage={(pageId) => {
            setViewedMember(null);
            setSelectedPageId(pageId);
            setActiveTab('page');
          }}
          onOpenHashtag={(tag) => {
            setActiveHashtag(tag);
            setTimelineSearch('');
            setFocusedPostId(null);
            setFocusedPostCache(null);
            setHighlightedCommentId('');
            setViewedMember(null);
            setSelectedPageId(null);
            setActiveTab('beranda');
          }}
          onOpenCourseGroup={(grp) => setActiveClosedGroup(grp)}
          onOpenAcademic={() => {
            setViewedMember(null);
            setSelectedPageId(null);
            setActiveTab('akademik');
          }}
        />

        <GroupRoomModal
          group={activeClosedGroup}
          currentUser={profile}
          allUsers={users}
          presenceMap={presenceMap}
          onClose={() => setActiveClosedGroup(null)}
          onOpenProfile={(uid, name) => handleOpenProfile(uid, name)}
        />
      </div>
    </ErrorBoundary>
  );
}
