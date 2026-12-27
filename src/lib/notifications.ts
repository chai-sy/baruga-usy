import { collection, doc, getDocs, limit, query, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { isExecutiveLeader, makeSafeId } from './constants';
import { CampusPage, ChatRoom, NotificationType, UserProfile } from '../types';

export interface NotificationDraft {
  recipientIds: string[];
  sender: UserProfile;
  type: NotificationType;
  title: string;
  body: string;
  targetType: 'post' | 'chat' | 'page' | 'academic' | 'profile' | '';
  targetId: string;
}

/**
 * Safely writes notifications in chunks of <= 400 (Firestore batch limit is 500).
 * Always excludes the sender themselves and deduplicates recipient IDs.
 */
export async function dispatchNotifications(draft: NotificationDraft): Promise<void> {
  const uniqueIds = Array.from(new Set(draft.recipientIds)).filter(
    (uid) => uid && uid !== draft.sender.uid && !uid.startsWith('demo_') && !uid.startsWith('pre_')
  );
  if (uniqueIds.length === 0) return;

  const cleanTitle = draft.title.trim().slice(0, 120) || 'Pemberitahuan Baruga USY';
  const cleanBody = draft.body.trim().slice(0, 240);

  for (let i = 0; i < uniqueIds.length; i += 400) {
    const chunk = uniqueIds.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const recipientId of chunk) {
      const id = makeSafeId('ntf');
      batch.set(doc(db, 'notifications', id), {
        recipientId,
        senderId: draft.sender.uid,
        senderName: draft.sender.displayName.slice(0, 80),
        senderRole: draft.sender.role,
        type: draft.type,
        title: cleanTitle,
        body: cleanBody,
        targetType: draft.targetType,
        targetId: draft.targetId.slice(0, 128),
        read: false,
        createdAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      console.warn('[Baruga USY] Gagal mengirim pemberitahuan:', err);
    }
  }
}

/**
 * Normalizes a name into a clean single-token handle for matching @mentions.
 * e.g., "Muhammad Zaid Syahid, S.Pd., M.Pd." -> "muhammadzaidsyahid"
 */
export function makeMentionToken(name: string): string {
  const base = name.split(',')[0] || name;
  return base.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 32);
}

/**
 * Resolves @mentions and broadcast tags (@all, @semua, @usy, @civitasakademikausy, @sejawat)
 * inside a post, comment, or chat message.
 */
export async function resolveAndSendMentionNotifications(params: {
  text: string;
  sender: UserProfile;
  allUsers: UserProfile[];
  targetType: 'post' | 'chat' | 'page';
  targetId: string;
  contextTitle: string;
  chatRoom?: ChatRoom | null;
  page?: CampusPage | null;
  canBroadcastPage?: boolean;
}): Promise<void> {
  const {
    text,
    sender,
    allUsers,
    targetType,
    targetId,
    contextTitle,
    chatRoom,
    page,
    canBroadcastPage,
  } = params;

  const lower = text.toLowerCase();
  const hasAllTag = /(^|\s)@(all|semua)\b/i.test(text);
  const hasCampusTag = /(^|\s)@(usy|civitasakademikausy)\b/i.test(text);
  const hasColleagueTag = /(^|\s)@sejawat\b/i.test(text);

  const canExecBroadcast = isExecutiveLeader(sender);
  const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 180);

  const sentIds = new Set<string>();

  // 1. Campus-wide @usy / @civitasakademikausy (Rektor, WR I-IV, dev-01)
  if (hasCampusTag && canExecBroadcast) {
    const recipients = allUsers
      .filter((u) => u.verificationStatus === 'verified' && u.claimStatus !== 'unclaimed')
      .map((u) => u.uid);
    recipients.forEach((id) => sentIds.add(id));
    await dispatchNotifications({
      recipientIds: recipients,
      sender,
      type: 'campus_broadcast',
      title: `Pengumuman Resmi USY dari ${sender.displayName}`,
      body: snippet,
      targetType,
      targetId,
    });
  }

  // 2. Staff & Lecturers only @sejawat (Rektor, WR I-IV, dev-01)
  if (hasColleagueTag && canExecBroadcast) {
    const recipients = allUsers
      .filter(
        (u) =>
          u.verificationStatus === 'verified' &&
          u.claimStatus !== 'unclaimed' &&
          (u.role === 'dosen' || u.role === 'staf') &&
          !sentIds.has(u.uid)
      )
      .map((u) => u.uid);
    recipients.forEach((id) => sentIds.add(id));
    await dispatchNotifications({
      recipientIds: recipients,
      sender,
      type: 'campus_broadcast',
      title: `Panggilan @sejawat dari ${sender.displayName}`,
      body: snippet,
      targetType,
      targetId,
    });
  }

  // 3. Chat group @all / @semua
  if (hasAllTag && targetType === 'chat' && chatRoom && chatRoom.type === 'group') {
    const recipients = chatRoom.participantIds.filter((uid) => !sentIds.has(uid));
    recipients.forEach((id) => sentIds.add(id));
    await dispatchNotifications({
      recipientIds: recipients,
      sender,
      type: 'mention',
      title: `${sender.displayName} menandai @semua di ${chatRoom.name}`,
      body: snippet,
      targetType: 'chat',
      targetId: chatRoom.id,
    });
  }

  // 4. Laman admin @all / @semua -> notify followers of that page
  if (hasAllTag && page && canBroadcastPage) {
    try {
      const fSnap = await getDocs(
        query(collection(db, 'pages', page.id, 'followers'), limit(200))
      );
      const followerIds = fSnap.docs
        .map((d) => d.id)
        .filter((uid) => !sentIds.has(uid));
      followerIds.forEach((id) => sentIds.add(id));
      await dispatchNotifications({
        recipientIds: followerIds,
        sender,
        type: 'page_broadcast',
        title: `${page.name} menandai pengikut`,
        body: snippet,
        targetType: 'post',
        targetId,
      });
    } catch (err) {
      console.warn('[Baruga USY] Gagal memuat pengikut laman untuk notifikasi:', err);
    }
  }

  // 5. Individual @mentions
  const tokenMatches = Array.from(lower.matchAll(/(?:^|\s)@([a-z0-9._-]{2,40})/g)).map((m) =>
    m[1].replace(/[._-]/g, '')
  );
  if (tokenMatches.length > 0) {
    const tokenSet = new Set(tokenMatches);
    const reserved = new Set(['all', 'semua', 'usy', 'civitasakademikausy', 'sejawat']);
    const pool =
      targetType === 'chat' && chatRoom
        ? allUsers.filter((u) => chatRoom.participantIds.includes(u.uid))
        : allUsers.filter((u) => u.verificationStatus === 'verified');

    const matchedUsers = pool.filter((u) => {
      if (sentIds.has(u.uid) || u.uid === sender.uid) return false;
      const fullTok = makeMentionToken(u.displayName);
      const firstWord = (u.displayName.split(',')[0] || '').trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
      for (const tok of tokenSet) {
        if (reserved.has(tok)) continue;
        if (tok === fullTok || (firstWord.length >= 3 && tok === firstWord && pool.filter((x) => x.displayName.toLowerCase().startsWith(firstWord)).length === 1)) {
          return true;
        }
      }
      return false;
    });

    if (matchedUsers.length > 0) {
      await dispatchNotifications({
        recipientIds: matchedUsers.map((u) => u.uid),
        sender,
        type: 'mention',
        title: `${sender.displayName} menyebut Anda ${contextTitle}`,
        body: snippet,
        targetType,
        targetId,
      });
    }
  }
}
