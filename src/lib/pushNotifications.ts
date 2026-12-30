import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import { app, auth, db } from './firebase';
import { UserProfile } from '../types';

const TOKEN_ID_STORAGE_PREFIX = 'baruga_fcm_token_id_';

const DEFAULT_VAPID_KEY =
  'BNV16HvagLMOEoODszHTxokAr_1gX9IJ1m1RszIqlSnRLqkbh7sx2L3mBAQiMLOItF23Lzp9jIaDNZ0FJNMkxCw';
const DEFAULT_PUSH_WORKER_URL = 'https://baruga-usy-push.usyalmagowa.workers.dev';

export function getPushConfig(): { vapidKey: string; workerUrl: string } {
  const vapidKey = String(import.meta.env?.VITE_FIREBASE_VAPID_KEY || DEFAULT_VAPID_KEY).trim();
  const workerUrl = String(import.meta.env?.VITE_PUSH_WORKER_URL || DEFAULT_PUSH_WORKER_URL)
    .trim()
    .replace(/\/+$/, '');
  return { vapidKey, workerUrl };
}

export function isPushClientConfigured(): boolean {
  return Boolean(getPushConfig().vapidKey);
}

export function isPushWorkerConfigured(): boolean {
  return Boolean(getPushConfig().workerUrl);
}

export function isPushEnvironmentSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getPushPermission(): NotificationPermission | 'unsupported' {
  if (!isPushEnvironmentSupported()) return 'unsupported';
  return Notification.permission;
}

function getStorageKey(uid: string): string {
  return `${TOKEN_ID_STORAGE_PREFIX}${uid}`;
}

export function getSavedPushTokenId(uid: string): string {
  if (!uid || typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(getStorageKey(uid)) || '';
  } catch {
    return '';
  }
}

function savePushTokenId(uid: string, tokenId: string): void {
  try {
    if (tokenId) {
      window.localStorage.setItem(getStorageKey(uid), tokenId);
    } else {
      window.localStorage.removeItem(getStorageKey(uid));
    }
  } catch {
    // ignore storage errors
  }
}

async function computeTokenDocId(uid: string, fcmToken: string): Promise<string> {
  try {
    const encoded = new TextEncoder().encode(`${uid}:${fcmToken}`);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    const hex = Array.from(new Uint8Array(digest))
      .slice(0, 16)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `tk_${hex}`;
  } catch {
    const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
    const tail = fcmToken.replace(/[^a-zA-Z0-9]/g, '').slice(-20);
    return `tk_${safeUid}_${tail}`;
  }
}

export async function enablePushNotifications(user: UserProfile): Promise<{ ok: boolean; message: string }> {
  if (!isPushEnvironmentSupported()) {
    return {
      ok: false,
      message: 'Browser ini belum mendukung Web Push. Di iPhone, pasang Baruga ke Layar Utama terlebih dahulu (iOS 16.4+).',
    };
  }

  const supported = await isSupported().catch(() => false);
  if (!supported) {
    return {
      ok: false,
      message: 'Firebase Cloud Messaging tidak didukung pada browser ini.',
    };
  }

  const { vapidKey } = getPushConfig();
  if (!vapidKey) {
    return {
      ok: false,
      message: 'Kunci publik VAPID (VITE_FIREBASE_VAPID_KEY) belum diatur. Ikuti panduan setup Cloudflare & FCM.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      message:
        permission === 'denied'
          ? 'Izin notifikasi diblokir di pengaturan browser. Aktifkan secara manual untuk situs ini.'
          : 'Izin notifikasi belum diberikan.',
    };
  }

  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  const messaging = getMessaging(app);
  const fcmToken = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: registration,
  });

  if (!fcmToken || fcmToken.length < 20) {
    return {
      ok: false,
      message: 'Gagal mendapatkan token perangkat dari Firebase Cloud Messaging.',
    };
  }

  const tokenId = await computeTokenDocId(user.uid, fcmToken);
  await setDoc(doc(db, 'fcm_tokens', tokenId), {
    uid: user.uid,
    token: fcmToken.slice(0, 512),
    role: user.role,
    studyProgram: (user.studyProgram || '').slice(0, 100),
    batchYear: (user.batchYear || '').slice(0, 10),
    classGroup: (user.classGroup || '').slice(0, 20),
    updatedAt: serverTimestamp(),
  });

  savePushTokenId(user.uid, tokenId);
  return {
    ok: true,
    message: 'Notifikasi perangkat aktif! Anda akan menerima kabar saat jadwal kuliah dibuat atau diubah.',
  };
}

export async function disablePushNotifications(uid: string): Promise<{ ok: boolean; message: string }> {
  const savedId = getSavedPushTokenId(uid);
  try {
    if (savedId) {
      await deleteDoc(doc(db, 'fcm_tokens', savedId)).catch(() => {});
    }
    const supported = await isSupported().catch(() => false);
    if (supported) {
      const messaging = getMessaging(app);
      await deleteToken(messaging).catch(() => {});
    }
  } finally {
    savePushTokenId(uid, '');
  }
  return {
    ok: true,
    message: 'Notifikasi perangkat telah dinonaktifkan.',
  };
}

/**
 * Keeps a user's stored FCM token aligned when they switch classGroup (e.g. Kelas A -> B)
 * using a single targeted updateDoc (0 extra Firestore reads).
 */
export async function syncPushTokenClassGroup(uid: string, classGroup: string): Promise<void> {
  const savedId = getSavedPushTokenId(uid);
  if (!savedId) return;
  try {
    await updateDoc(doc(db, 'fcm_tokens', savedId), {
      classGroup: classGroup.slice(0, 20),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Token doc may have been cleaned up server-side; clear stale local pointer
    savePushTokenId(uid, '');
  }
}

export interface ClassSchedulePushPayload {
  action: 'created' | 'updated';
  courseId: string;
  courseName: string;
  studyProgram: string;
  batchYear: string;
  classGroup: string;
  day: string;
  startTime: string;
  endTime: string;
  room: string;
}

async function callPushWorker(
  path: string,
  payload: Record<string, unknown>
): Promise<{ sent: number; failed: number; skipped?: boolean; error?: string }> {
  const { workerUrl } = getPushConfig();
  if (!workerUrl) return { sent: 0, failed: 0, skipped: true };

  const currentAuthUser = auth.currentUser;
  if (!currentAuthUser) return { sent: 0, failed: 0, skipped: true };

  try {
    const idToken = await currentAuthUser.getIdToken();
    const res = await fetch(`${workerUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { sent: 0, failed: 0, error: errText || `HTTP ${res.status}` };
    }
    const data = (await res.json()) as { sent?: number; failed?: number };
    return { sent: Number(data.sent || 0), failed: Number(data.failed || 0) };
  } catch (err) {
    return {
      sent: 0,
      failed: 0,
      error: err instanceof Error ? err.message : 'Gagal menghubungi server notifikasi.',
    };
  }
}

/**
 * Triggers the external Cloudflare Worker (FCM HTTP v1 API) after a lecturer
 * creates or updates a class schedule. Silently no-ops if Worker URL isn't configured yet.
 */
export function triggerClassSchedulePush(
  payload: ClassSchedulePushPayload
): Promise<{ sent: number; failed: number; skipped?: boolean; error?: string }> {
  return callPushWorker('/send-class-notification', { ...payload });
}

/**
 * Triggers a lightweight 1-recipient Web Push notification for a Direct Message.
 */
export function triggerDmPush(payload: {
  chatId: string;
  recipientId: string;
  text: string;
}): Promise<{ sent: number; failed: number; skipped?: boolean; error?: string }> {
  return callPushWorker('/send-dm-notification', { ...payload });
}

/**
 * Triggers a lightweight 1-recipient Web Push notification for a post comment or reply.
 */
export function triggerCommentPush(payload: {
  postId: string;
  commentId: string;
  recipientId: string;
  text: string;
  isReply?: boolean;
}): Promise<{ sent: number; failed: number; skipped?: boolean; error?: string }> {
  return callPushWorker('/send-comment-notification', { ...payload });
}
