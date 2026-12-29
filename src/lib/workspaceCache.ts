import { Timestamp } from 'firebase/firestore';
import { CampusPage, SharedCourseSchedule, UserProfile } from '../types';

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_JSON_BYTES = 1_400_000; // Keep well below typical 5MB localStorage limit
const TS_MARKER = '__baruga_ts__';

interface CachedEnvelope<T> {
  savedAt: number;
  isAdmin: boolean;
  data: T;
}

function cacheKey(scope: 'users' | 'pages' | 'courses', uid: string): string {
  return `baruga_cache_v1_${scope}_${uid}`;
}

function serializeWithTimestamps(value: unknown): string {
  return JSON.stringify(value, (_key, val) => {
    if (val && typeof val === 'object' && typeof (val as { toMillis?: unknown }).toMillis === 'function') {
      return { [TS_MARKER]: (val as { toMillis: () => number }).toMillis() };
    }
    return val;
  });
}

function parseWithTimestamps<T>(raw: string): T {
  return JSON.parse(raw, (_key, val) => {
    if (
      val &&
      typeof val === 'object' &&
      TS_MARKER in (val as Record<string, unknown>) &&
      typeof (val as Record<string, unknown>)[TS_MARKER] === 'number'
    ) {
      return Timestamp.fromMillis((val as Record<string, number>)[TS_MARKER]);
    }
    return val;
  }) as T;
}

export function readWorkspaceCache<T>(
  scope: 'users' | 'pages' | 'courses',
  uid: string,
  isAdmin: boolean,
  ttlMs: number = CACHE_TTL_MS
): T | null {
  try {
    const raw = localStorage.getItem(cacheKey(scope, uid));
    if (!raw) return null;
    const envelope = parseWithTimestamps<CachedEnvelope<T>>(raw);
    if (!envelope || typeof envelope.savedAt !== 'number') return null;
    if (envelope.isAdmin !== isAdmin) return null;
    if (Date.now() - envelope.savedAt > ttlMs) return null;
    return envelope.data;
  } catch {
    return null;
  }
}

export function writeWorkspaceCache<T>(
  scope: 'users' | 'pages' | 'courses',
  uid: string,
  isAdmin: boolean,
  data: T
): void {
  const key = cacheKey(scope, uid);
  const tryWrite = (payload: T): boolean => {
    try {
      const envelope: CachedEnvelope<T> = {
        savedAt: Date.now(),
        isAdmin,
        data: payload,
      };
      const serialized = serializeWithTimestamps(envelope);
      if (serialized.length > MAX_CACHE_JSON_BYTES) return false;
      localStorage.setItem(key, serialized);
      return true;
    } catch {
      return false;
    }
  };

  if (tryWrite(data)) return;

  // Fallback: strip heavy inline base64 banners (keep URLs and small avatars if possible)
  if (scope === 'users' && Array.isArray(data)) {
    const leanUsers = (data as unknown as UserProfile[]).map((u) => {
      const isBase64Banner = typeof u.bannerUrl === 'string' && u.bannerUrl.startsWith('data:');
      return isBase64Banner ? { ...u, bannerUrl: '' } : u;
    });
    if (tryWrite(leanUsers as unknown as T)) return;
    const superLeanUsers = leanUsers.map((u) => {
      const isBase64Photo = typeof u.photoUrl === 'string' && u.photoUrl.startsWith('data:');
      return isBase64Photo ? { ...u, photoUrl: '' } : u;
    });
    tryWrite(superLeanUsers as unknown as T);
  } else if (scope === 'pages' && Array.isArray(data)) {
    const leanPages = (data as unknown as CampusPage[]).map((p) => {
      const isBase64Banner = typeof p.bannerUrl === 'string' && p.bannerUrl.startsWith('data:');
      return isBase64Banner ? { ...p, bannerUrl: '' } : p;
    });
    if (tryWrite(leanPages as unknown as T)) return;
    const superLeanPages = leanPages.map((p) => {
      const isBase64Photo = typeof p.photoUrl === 'string' && p.photoUrl.startsWith('data:');
      return isBase64Photo ? { ...p, photoUrl: '' } : p;
    });
    tryWrite(superLeanPages as unknown as T);
  }
}

export function clearWorkspaceCache(uid: string): void {
  try {
    localStorage.removeItem(cacheKey('users', uid));
    localStorage.removeItem(cacheKey('pages', uid));
    localStorage.removeItem(cacheKey('courses', uid));
  } catch {
    // ignore storage errors
  }
}

export function mergeUsersWithCache(
  cachedUsers: UserProfile[],
  freshProfile: UserProfile
): UserProfile[] {
  return cachedUsers.map((u) => (u.uid === freshProfile.uid ? { ...u, ...freshProfile } : u));
}

export type CachedCoursesList = SharedCourseSchedule[];
