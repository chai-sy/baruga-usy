import { collection, doc, getDocs, limit, query, serverTimestamp, Timestamp, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import {
  formatStudyProgramLabel,
  isDevAccount,
  isExecutiveLeader,
  makeProdiMentionSlug,
  makeSafeId,
  NOTIFICATION_LIFETIME_MS,
  STUDY_PROGRAMS,
} from './constants';
import { CampusPage, ChatRoom, NotificationType, UserProfile } from '../types';

export interface NotificationDraft {
  recipientIds: string[];
  sender: UserProfile;
  type: NotificationType;
  title: string;
  body: string;
  targetType: 'post' | 'chat' | 'page' | 'academic' | 'profile' | '';
  targetId: string;
  commentId?: string;
}

/**
 * Checks whether a user is allowed to target prodi/angkatan broadcast mentions.
 * Campus-wide @usy / @sejawat stays strictly locked to Rektor & WR I-IV.
 */
export function canUseAudienceMentions(user: UserProfile | null | undefined): boolean {
  if (!user) return false;
  return (
    user.role === 'dosen' ||
    user.role === 'staf' ||
    isExecutiveLeader(user) ||
    isDevAccount(user)
  );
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
  const cleanCommentId = (draft.commentId || '').slice(0, 128);

  for (let i = 0; i < uniqueIds.length; i += 400) {
    const chunk = uniqueIds.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const recipientId of chunk) {
      const id = makeSafeId('ntf');
      const payload: Record<string, unknown> = {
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
        expiresAt: Timestamp.fromMillis(Date.now() + NOTIFICATION_LIFETIME_MS),
      };
      if (cleanCommentId) {
        payload.commentId = cleanCommentId;
      }
      batch.set(doc(db, 'notifications', id), payload);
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
 * Returns known audience slugs for highlighting & validation (e.g., s1manajemen, d3keperawatan).
 */
export function getKnownAudienceSlugs(): Set<string> {
  const set = new Set<string>(['all', 'semua', 'usy', 'civitasakademikausy', 'sejawat', 'mahasiswa', 'dosen', 'tendik']);
  for (const sp of STUDY_PROGRAMS) {
    const slug = makeProdiMentionSlug(sp);
    if (slug) set.add(slug);
  }
  return set;
}

export function isAudienceMentionToken(rawToken: string): boolean {
  const clean = rawToken.toLowerCase().replace(/^@/, '').replace(/[._-]/g, '');
  if (['all', 'semua', 'usy', 'civitasakademikausy', 'sejawat', 'mahasiswa', 'dosen', 'tendik'].includes(clean)) {
    return true;
  }
  const base = clean.replace(/20\d{2}$/, '');
  for (const sp of STUDY_PROGRAMS) {
    if (makeProdiMentionSlug(sp) === base) return true;
  }
  return false;
}

/**
 * Resolves @mentions, broadcast tags (@all, @semua, @usy, @civitasakademikausy, @sejawat),
 * and targeted prodi/angkatan tags (@s1manajemen, @d3keperawatan2025, @mahasiswa, @dosen, @tendik).
 */
export async function resolveAndSendMentionNotifications(params: {
  text: string;
  sender: UserProfile;
  allUsers: UserProfile[];
  targetType: 'post' | 'chat' | 'page';
  targetId: string;
  commentId?: string;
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
    commentId,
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
  const canAudience = canUseAudienceMentions(sender);
  const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 180);

  const sentIds = new Set<string>();
  const verifiedUsers = allUsers.filter(
    (u) => u.verificationStatus === 'verified' && u.claimStatus !== 'unclaimed' && !isDevAccount(u)
  );

  // 1. Campus-wide @usy / @civitasakademikausy (hanya Rektor & WR I-IV)
  if (hasCampusTag && canExecBroadcast) {
    const recipients = verifiedUsers.map((u) => u.uid);
    recipients.forEach((id) => sentIds.add(id));
    await dispatchNotifications({
      recipientIds: recipients,
      sender,
      type: 'campus_broadcast',
      title: `Pengumuman Resmi USY dari ${sender.displayName}`,
      body: snippet,
      targetType,
      targetId,
      commentId,
    });
  }

  // 2. Staff & Lecturers only @sejawat (hanya Rektor & WR I-IV)
  if (hasColleagueTag && canExecBroadcast) {
    const recipients = verifiedUsers
      .filter((u) => (u.role === 'dosen' || u.role === 'staf') && !sentIds.has(u.uid))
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
      commentId,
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
        commentId,
      });
    } catch (err) {
      console.warn('[Baruga USY] Gagal memuat pengikut laman untuk notifikasi:', err);
    }
  }

  // Extract all raw @tokens once
  const tokenMatches = Array.from(lower.matchAll(/(?:^|\s)@([a-z0-9._-]{2,40})/g)).map((m) =>
    m[1].replace(/[._-]/g, '')
  );
  const tokenSet = new Set(tokenMatches);

  // 5. Targeted prodi / angkatan / role audience tags (Dosen, Tendik, Pimpinan, dev-01)
  if (canAudience && tokenSet.size > 0 && targetType !== 'chat') {
    for (const tok of tokenSet) {
      if (tok === 'mahasiswa') {
        const recipients = verifiedUsers
          .filter((u) => u.role === 'mahasiswa' && !sentIds.has(u.uid))
          .map((u) => u.uid);
        if (recipients.length > 0) {
          recipients.forEach((id) => sentIds.add(id));
          await dispatchNotifications({
            recipientIds: recipients,
            sender,
            type: 'campus_broadcast',
            title: `${sender.displayName} menandai @mahasiswa`,
            body: snippet,
            targetType,
            targetId,
            commentId,
          });
        }
        continue;
      }
      if (tok === 'dosen') {
        const recipients = verifiedUsers
          .filter((u) => u.role === 'dosen' && !sentIds.has(u.uid))
          .map((u) => u.uid);
        if (recipients.length > 0) {
          recipients.forEach((id) => sentIds.add(id));
          await dispatchNotifications({
            recipientIds: recipients,
            sender,
            type: 'campus_broadcast',
            title: `${sender.displayName} menandai @dosen`,
            body: snippet,
            targetType,
            targetId,
            commentId,
          });
        }
        continue;
      }
      if (tok === 'tendik') {
        const recipients = verifiedUsers
          .filter((u) => u.role === 'staf' && !sentIds.has(u.uid))
          .map((u) => u.uid);
        if (recipients.length > 0) {
          recipients.forEach((id) => sentIds.add(id));
          await dispatchNotifications({
            recipientIds: recipients,
            sender,
            type: 'campus_broadcast',
            title: `${sender.displayName} menandai @tendik`,
            body: snippet,
            targetType,
            targetId,
            commentId,
          });
        }
        continue;
      }

      const yearMatch = tok.match(/^([a-z0-9]+?)(20\d{2})?$/);
      const baseSlug = yearMatch ? yearMatch[1] : tok;
      const cohortYear = yearMatch?.[2] || '';
      const matchedProgram = STUDY_PROGRAMS.find((sp) => makeProdiMentionSlug(sp) === baseSlug);
      if (matchedProgram) {
        const recipients = verifiedUsers
          .filter((u) => {
            if (sentIds.has(u.uid)) return false;
            const userProdi = formatStudyProgramLabel(u.studyProgram);
            if (userProdi !== matchedProgram) return false;
            if (cohortYear) {
              return u.role === 'mahasiswa' && String(u.batchYear || '') === cohortYear;
            }
            return true;
          })
          .map((u) => u.uid);
        if (recipients.length > 0) {
          recipients.forEach((id) => sentIds.add(id));
          const label = cohortYear ? `${matchedProgram} ${cohortYear}` : matchedProgram;
          await dispatchNotifications({
            recipientIds: recipients,
            sender,
            type: 'campus_broadcast',
            title: `${sender.displayName} menandai ${label}`,
            body: snippet,
            targetType,
            targetId,
            commentId,
          });
        }
      }
    }
  }

  // 6. Individual @mentions
  if (tokenMatches.length > 0) {
    const pool =
      targetType === 'chat' && chatRoom
        ? allUsers.filter((u) => chatRoom.participantIds.includes(u.uid))
        : verifiedUsers;

    const matchedUsers = pool.filter((u) => {
      if (sentIds.has(u.uid) || u.uid === sender.uid) return false;
      const fullTok = makeMentionToken(u.displayName);
      const firstWord =
        (u.displayName.split(',')[0] || '').trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
      for (const tok of tokenSet) {
        if (isAudienceMentionToken(tok)) continue;
        if (
          tok === fullTok ||
          (firstWord.length >= 3 &&
            tok === firstWord &&
            pool.filter((x) => x.displayName.toLowerCase().startsWith(firstWord)).length === 1)
        ) {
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
        commentId,
      });
    }
  }
}

