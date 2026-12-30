import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCheck,
  Copy,
  CornerUpLeft,
  Heart,
  Image as ImageIcon,
  LogOut,
  MessageSquarePlus,
  Pencil,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatRelativeTime,
  isUserOnline,
  makeDmChatId,
  makeSafeId,
  timelineIdentity,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { deleteCloudinaryAsset, isCloudinaryAssetUrl } from '../lib/cloudinary';
import { compressChatImageFile, readFileAsDataUrl } from '../lib/imageUtils';
import { resolveAndSendMentionNotifications } from '../lib/notifications';
import { triggerDmPush } from '../lib/pushNotifications';
import { ChatMessage, ChatRoom, UserPresence, UserProfile } from '../types';
import { ImageCropModal } from './ImageCropModal';
import { MentionPopover, RichTextWithMentionsAndLinks } from './MentionTools';
import { UserAvatar } from './UserAvatar';

interface ChatViewProps {
  currentUser: UserProfile;
  chats: ChatRoom[];
  members: UserProfile[];
  presenceMap?: Record<string, UserPresence>;
  activeChatId: string | null;
  unreadChatIds?: Set<string>;
  onSelectChat: (chatId: string | null) => void;
  onChatCreated: (room: ChatRoom) => void;
  onChatDeleted: (chatId: string) => void;
  onChatUpdated: (chatId: string, patch: Partial<ChatRoom>) => void;
  onOpenProfile?: (uid: string, fallbackName?: string) => void;
  onMemberLoaded?: (member: UserProfile) => void;
}

const EDIT_WINDOW_MS = 5 * 60 * 1000;
const INITIAL_MSG_LIMIT = 60;
const MSG_PAGE_STEP = 60;
const CHECKED_CHAT_PEERS = new Set<string>();

function messageMillis(msg: ChatMessage): number {
  if (msg.createdAt && typeof msg.createdAt.toMillis === 'function') {
    return msg.createdAt.toMillis();
  }
  return Date.now();
}

export function ChatView({
  currentUser,
  chats,
  members,
  presenceMap,
  activeChatId,
  unreadChatIds,
  onSelectChat,
  onChatCreated,
  onChatDeleted,
  onChatUpdated,
  onOpenProfile,
  onMemberLoaded,
}: ChatViewProps) {
  const [filterType, setFilterType] = useState<'all' | 'dm' | 'group'>('all');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [msgLimit, setMsgLimit] = useState(INITIAL_MSG_LIMIT);
  const [hasOlderMsgs, setHasOlderMsgs] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState('');

  // Image attachment state
  const [pendingImageUrl, setPendingImageUrl] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const chatImageInputRef = useRef<HTMLInputElement | null>(null);

  // Reply & edit message state
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [actionSheetMsg, setActionSheetMsg] = useState<ChatMessage | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const msgContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const shouldStickBottomRef = useRef(true);

  // Create room / group photo state
  const [showNewModal, setShowNewModal] = useState<'dm' | 'group' | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupPhotoUrl, setGroupPhotoUrl] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [confirmAction, setConfirmAction] = useState<'delete' | 'leave' | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [cropState, setCropState] = useState<{ src: string; target: 'new-group' | 'edit-group' } | null>(null);
  const newGroupPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const editGroupPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const fetchedPeersRef = useRef<Set<string>>(new Set());
  const lastMarkedReadRef = useRef<Record<string, number>>({});

  // Tick every 30s so edit buttons auto-expire cleanly after 5 minutes
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setConfirmAction(null);
    setReplyTarget(null);
    setEditingMsg(null);
    setActionSheetMsg(null);
    setPendingImageUrl('');
    setChatError('');
    setMsgLimit(INITIAL_MSG_LIMIT);
    shouldStickBottomRef.current = true;
  }, [activeChatId]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || null,
    [chats, activeChatId]
  );

  // Load missing chat peers at most once per session (never re-read users who simply have no photo)
  useEffect(() => {
    if (!onMemberLoaded) return;
    const dmPeerIds = new Set<string>();
    for (const c of chats) {
      if (c.type === 'dm') {
        const other = c.participantIds.find((id) => id !== currentUser.uid);
        if (other) dmPeerIds.add(other);
      }
    }
    if (activeChat && activeChat.type === 'group') {
      activeChat.participantIds.forEach((id) => {
        if (id !== currentUser.uid) dmPeerIds.add(id);
      });
    }
    dmPeerIds.forEach((uid) => {
      if (members.some((m) => m.uid === uid)) return;
      if (fetchedPeersRef.current.has(uid) || CHECKED_CHAT_PEERS.has(uid)) return;
      fetchedPeersRef.current.add(uid);
      CHECKED_CHAT_PEERS.add(uid);
      getDoc(doc(db, 'users', uid))
        .then((snap) => {
          if (snap.exists()) {
            onMemberLoaded(snap.data() as UserProfile);
          }
        })
        .catch(() => {
          fetchedPeersRef.current.delete(uid);
          CHECKED_CHAT_PEERS.delete(uid);
        });
    });
  }, [chats, activeChat?.id, members, currentUser.uid, onMemberLoaded]);

  // Real-time listener strictly scoped to the LATEST messages (desc + reverse fixes the 50-message freeze bug!)
  useEffect(() => {
    if (!activeChatId) {
      setMessages([]);
      setHasOlderMsgs(false);
      return;
    }
    setLoadingMsgs(true);
    const q = query(
      collection(db, 'chats', activeChatId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(msgLimit)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ChatMessage, 'id'>),
          }))
          .reverse();
        setMessages(list);
        setHasOlderMsgs(snap.docs.length >= msgLimit);
        setLoadingMsgs(false);
        if (shouldStickBottomRef.current) {
          requestAnimationFrame(() => {
            bottomRef.current?.scrollIntoView({ behavior: 'auto' });
          });
        }
      },
      (error) => {
        setLoadingMsgs(false);
        handleFirestoreError(error, OperationType.LIST, `chats/${activeChatId}/messages`);
      }
    );
    return unsubscribe;
  }, [activeChatId, msgLimit]);

  // Quota-friendly room-level DM read receipt (~1 write when opening a DM with a newer message from the peer; 0 extra reads)
  useEffect(() => {
    if (!activeChat || activeChat.type !== 'dm') return;
    if (document.visibilityState !== 'visible') return;
    if (messages.length === 0) return;

    const latestMsg = messages[messages.length - 1];
    if (!latestMsg || latestMsg.chatId !== activeChat.id || latestMsg.senderId === currentUser.uid) return;
    const latestMs =
      latestMsg.createdAt && typeof latestMsg.createdAt.toMillis === 'function'
        ? latestMsg.createdAt.toMillis()
        : 0;
    if (latestMs <= 0) return;

    const myExistingReadMs =
      activeChat.readBy?.[currentUser.uid] &&
      typeof activeChat.readBy[currentUser.uid]?.toMillis === 'function'
        ? activeChat.readBy[currentUser.uid]!.toMillis()
        : 0;
    const alreadyMarkedMs = lastMarkedReadRef.current[activeChat.id] || 0;

    if (myExistingReadMs >= latestMs || alreadyMarkedMs >= latestMs) return;

    lastMarkedReadRef.current[activeChat.id] = latestMs;
    updateDoc(doc(db, 'chats', activeChat.id), {
      [`readBy.${currentUser.uid}`]: serverTimestamp(),
    }).catch(() => {
      // Allow retry later if offline/transient error
      if (lastMarkedReadRef.current[activeChat.id] === latestMs) {
        delete lastMarkedReadRef.current[activeChat.id];
      }
    });
  }, [activeChat?.id, activeChat?.type, activeChat?.readBy, messages, currentUser.uid]);

  const visibleChats = useMemo(
    () => chats.filter((c) => !Array.isArray(c.hiddenBy) || !c.hiddenBy.includes(currentUser.uid)),
    [chats, currentUser.uid]
  );

  const filteredChats = useMemo(
    () => visibleChats.filter((c) => filterType === 'all' || c.type === filterType),
    [visibleChats, filterType]
  );

  const unreadStats = useMemo(() => {
    let all = 0;
    let dm = 0;
    let group = 0;
    if (unreadChatIds && unreadChatIds.size > 0) {
      visibleChats.forEach((c) => {
        if (!unreadChatIds.has(c.id)) return;
        all += 1;
        if (c.type === 'dm') dm += 1;
        else if (c.type === 'group') group += 1;
      });
    }
    return { all, dm, group };
  }, [visibleChats, unreadChatIds]);

  const otherMembers = useMemo(
    () =>
      members.filter(
        (m) =>
          m.uid !== currentUser.uid &&
          m.verificationStatus === 'verified' &&
          m.claimStatus !== 'unclaimed' &&
          !m.uid.startsWith('pre_') &&
          (!memberSearch.trim() ||
            `${m.displayName} ${m.studyProgram} ${m.role}`
              .toLowerCase()
              .includes(memberSearch.trim().toLowerCase()))
      ),
    [members, currentUser.uid, memberSearch]
  );

  const chatDisplayName = (room: ChatRoom): string => {
    if (room.type === 'group') return room.name || 'Grup USY';
    const otherUid = room.participantIds.find((id) => id !== currentUser.uid);
    return (
      (otherUid && members.find((m) => m.uid === otherUid)?.displayName) ||
      (otherUid && room.participantLabels?.[otherUid]) ||
      'Pesan Langsung'
    );
  };

  const chatAvatarPhoto = (room: ChatRoom): string => {
    if (room.type === 'group') return room.photoUrl || '';
    const otherUid = room.participantIds.find((id) => id !== currentUser.uid);
    return otherUid ? members.find((m) => m.uid === otherUid)?.photoUrl || '' : '';
  };

  const getOtherUid = (room: ChatRoom): string | null => {
    if (room.type === 'group') return null;
    return room.participantIds.find((id) => id !== currentUser.uid) || null;
  };

  const isRoomPeerOnline = (room: ChatRoom): boolean => {
    const otherUid = getOtherUid(room);
    if (!otherUid || !presenceMap) return false;
    return isUserOnline(presenceMap[otherUid]);
  };

  const getRoomPeerDevice = (room: ChatRoom): 'mobile' | 'web' | undefined => {
    const otherUid = getOtherUid(room);
    if (!otherUid || !presenceMap) return undefined;
    return presenceMap[otherUid]?.device;
  };

  const getRoomPeerStatusText = (room: ChatRoom): string => {
    const otherUid = getOtherUid(room);
    if (!otherUid) return 'Pesan langsung privat';
    if (otherUid.startsWith('pre_')) {
      const peer = members.find((m) => m.uid === otherUid);
      return peer?.claimStatus === 'unclaimed'
        ? 'Belum diklaim pemilik akun'
        : 'Profil lama (sudah digabung)';
    }
    const pres = presenceMap?.[otherUid];
    if (isUserOnline(pres)) {
      if (pres?.device === 'mobile') return 'Aktif sekarang · HP';
      if (pres?.device === 'web') return 'Aktif sekarang · Web';
      return 'Aktif sekarang';
    }
    if (pres?.lastSeenAt) return `Terakhir aktif ${formatRelativeTime(pres.lastSeenAt)}`;
    return 'Ketuk untuk lihat profil';
  };

  const canEditMessage = (msg: ChatMessage): boolean => {
    if (msg.senderId !== currentUser.uid) return false;
    if (!msg.createdAt || typeof msg.createdAt.toMillis !== 'function') return true;
    return nowTick - msg.createdAt.toMillis() <= EDIT_WINDOW_MS;
  };

  const handlePickGroupPhoto = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'new-group' | 'edit-group'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setChatError('');
    try {
      const raw = await readFileAsDataUrl(file);
      setCropState({ src: raw, target });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Gagal membaca gambar.');
    }
  };

  const handleConfirmGroupCrop = async (croppedDataUrl: string) => {
    const target = cropState?.target;
    setCropState(null);
    if (!target) return;
    if (target === 'new-group') {
      setGroupPhotoUrl(croppedDataUrl);
      return;
    }
    if (!activeChat || activeChat.type !== 'group' || activeChat.creatorId !== currentUser.uid) return;
    try {
      await updateDoc(doc(db, 'chats', activeChat.id), {
        photoUrl: croppedDataUrl,
        updatedAt: serverTimestamp(),
      });
      onChatUpdated(activeChat.id, { photoUrl: croppedDataUrl });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `chats/${activeChat.id}`);
      setChatError('Gagal memperbarui foto grup.');
    }
  };

  const handlePickChatImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageBusy(true);
    setChatError('');
    try {
      const compressed = await compressChatImageFile(file);
      setPendingImageUrl(compressed);
      setEditingMsg(null);
      requestAnimationFrame(() => inputRef.current?.focus());
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      setImageBusy(false);
    }
  };

  const handleStartDm = async (target: UserProfile) => {
    const dmId = makeDmChatId(currentUser.uid, target.uid);
    const existingRoom = chats.find((c) => c.id === dmId);
    if (existingRoom) {
      if (Array.isArray(existingRoom.hiddenBy) && existingRoom.hiddenBy.includes(currentUser.uid)) {
        const nextHidden = existingRoom.hiddenBy.filter((id) => id !== currentUser.uid);
        updateDoc(doc(db, 'chats', dmId), {
          hiddenBy: nextHidden,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        onChatUpdated(dmId, { hiddenBy: nextHidden });
      }
      setShowNewModal(null);
      onSelectChat(dmId);
      return;
    }
    if (target.claimStatus === 'unclaimed' || target.uid.startsWith('pre_')) {
      setChatError('Profil ini belum diklaim pemilik akun.');
      return;
    }
    setCreatingRoom(true);
    try {
      const data = {
        type: 'dm' as const,
        name: '',
        description: '',
        photoUrl: '',
        participantIds: [currentUser.uid, target.uid].sort(),
        participantLabels: {
          [currentUser.uid]: currentUser.displayName,
          [target.uid]: target.displayName,
        },
        creatorId: currentUser.uid,
        lastMessage: 'Percakapan dimulai',
        lastSenderName: currentUser.displayName,
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const batch = writeBatch(db);
      batch.set(doc(db, 'chats', dmId), data);
      await batch.commit();
      onChatCreated({
        id: dmId,
        ...data,
        lastMessageAt: null,
        createdAt: null,
        updatedAt: null,
      });
      setShowNewModal(null);
      onSelectChat(dmId);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `chats/${dmId}`);
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = groupName.trim().slice(0, VALIDATION_LIMITS.chatNameMax);
    if (!cleanName || selectedUids.length === 0) return;

    const ids = Array.from(new Set([currentUser.uid, ...selectedUids])).slice(0, 30);
    const labels: Record<string, string> = { [currentUser.uid]: currentUser.displayName };
    for (const uid of selectedUids) {
      const found = members.find((m) => m.uid === uid);
      if (found) labels[uid] = found.displayName;
    }

    setCreatingRoom(true);
    try {
      const roomId = makeSafeId('grp');
      const data = {
        type: 'group' as const,
        name: cleanName,
        description: groupDesc.trim().slice(0, VALIDATION_LIMITS.chatDescMax),
        photoUrl: groupPhotoUrl || '',
        participantIds: ids,
        participantLabels: labels,
        creatorId: currentUser.uid,
        lastMessage: 'Grup dibuat',
        lastSenderName: currentUser.displayName,
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const batch = writeBatch(db);
      batch.set(doc(db, 'chats', roomId), data);
      await batch.commit();
      onChatCreated({
        id: roomId,
        ...data,
        lastMessageAt: null,
        createdAt: null,
        updatedAt: null,
      });
      setGroupName('');
      setGroupDesc('');
      setGroupPhotoUrl('');
      setSelectedUids([]);
      setShowNewModal(null);
      onSelectChat(roomId);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'chats');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChat) return;
    setChatError('');
    const clean = draft.trim().slice(0, VALIDATION_LIMITS.messageMax);

    // Edit mode (within 5 minutes)
    if (editingMsg) {
      if (!canEditMessage(editingMsg)) {
        setChatError('Batas waktu edit 5 menit sudah lewat.');
        setEditingMsg(null);
        setDraft('');
        return;
      }
      if (!clean && !editingMsg.imageUrl) {
        setChatError('Teks pesan tidak boleh kosong.');
        return;
      }
      setSending(true);
      try {
        await updateDoc(doc(db, 'chats', activeChat.id, 'messages', editingMsg.id), {
          text: clean,
          editedAt: serverTimestamp(),
        });
        setEditingMsg(null);
        setDraft('');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `chats/${activeChat.id}/messages/${editingMsg.id}`);
        setChatError('Gagal menyimpan perubahan (mungkin batas 5 menit sudah lewat).');
      } finally {
        setSending(false);
      }
      return;
    }

    if (!clean && !pendingImageUrl) return;
    shouldStickBottomRef.current = true;
    setSending(true);
    try {
      const msgId = makeSafeId('m');
      const replyPreview = replyTarget
        ? (replyTarget.text || (replyTarget.imageUrl ? '📷 Gambar' : '')).slice(0, 180)
        : '';
      const payload: Record<string, unknown> = {
        chatId: activeChat.id,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        senderRole: currentUser.role,
        text: clean,
        linkUrl: '',
        createdAt: serverTimestamp(),
      };
      if (pendingImageUrl) payload.imageUrl = pendingImageUrl;
      if (replyTarget) {
        payload.replyToId = replyTarget.id;
        payload.replyToSender = replyTarget.senderName.slice(0, 80);
        payload.replyToText = replyPreview;
      }

      const lastSummary = clean ? clean.slice(0, 180) : '📷 Mengirim gambar';
      const batch = writeBatch(db);
      batch.set(doc(db, 'chats', activeChat.id, 'messages', msgId), payload);
      batch.update(doc(db, 'chats', activeChat.id), {
        lastMessage: lastSummary,
        lastSenderName: currentUser.displayName,
        lastMessageAt: serverTimestamp(),
        hiddenBy: [],
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setDraft('');
      setPendingImageUrl('');
      setReplyTarget(null);
      onChatUpdated(activeChat.id, {
        lastMessage: lastSummary,
        lastSenderName: currentUser.displayName,
        hiddenBy: [],
      });

      if (clean) {
        resolveAndSendMentionNotifications({
          text: clean,
          sender: currentUser,
          allUsers: members,
          targetType: 'chat',
          targetId: activeChat.id,
          contextTitle: activeChat.type === 'group' ? `di grup ${activeChat.name}` : 'di pesan',
          chatRoom: activeChat,
        }).catch(() => {});
      }

      if (activeChat.type === 'dm') {
        const recipientId = activeChat.participantIds.find((id) => id !== currentUser.uid);
        if (recipientId) {
          triggerDmPush({
            chatId: activeChat.id,
            recipientId,
            text: lastSummary,
          }).catch(() => {});
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `chats/${activeChat.id}/messages`);
      setChatError('Gagal mengirim pesan. Periksa koneksi lalu coba lagi.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteOrHideChat = async () => {
    if (!activeChat) return;
    setActionBusy(true);
    try {
      const isCreatorOfGroup = activeChat.type === 'group' && activeChat.creatorId === currentUser.uid;
      const otherAlreadyHidDm =
        activeChat.type === 'dm' &&
        Array.isArray(activeChat.hiddenBy) &&
        activeChat.hiddenBy.some((uid) => uid !== currentUser.uid);

      if (isCreatorOfGroup || otherAlreadyHidDm) {
        // Permanently delete all messages in batches (plus any Cloudinary images) to save storage
        while (true) {
          const msgSnap = await getDocs(
            query(collection(db, 'chats', activeChat.id, 'messages'), limit(400))
          );
          if (msgSnap.empty) break;
          const imageDeletes = msgSnap.docs
            .map((d) => ({ id: d.id, imageUrl: (d.data() as { imageUrl?: string }).imageUrl }))
            .filter((item) => isCloudinaryAssetUrl(item.imageUrl));
          if (imageDeletes.length > 0) {
            await Promise.allSettled(
              imageDeletes.map((item) =>
                deleteCloudinaryAsset({
                  imageUrl: item.imageUrl,
                  kind: 'chat_message',
                  targetId: activeChat.id,
                  messageId: item.id,
                })
              )
            );
          }
          const batch = writeBatch(db);
          msgSnap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          if (msgSnap.size < 400) break;
        }
        if (activeChat.type === 'group' && isCloudinaryAssetUrl(activeChat.photoUrl)) {
          await deleteCloudinaryAsset({
            imageUrl: activeChat.photoUrl,
            kind: 'chat_avatar',
            targetId: activeChat.id,
          });
        }
        await deleteDoc(doc(db, 'chats', activeChat.id));
        onChatDeleted(activeChat.id);
      } else {
        const nextHidden = Array.from(new Set([...(activeChat.hiddenBy || []), currentUser.uid]));
        await updateDoc(doc(db, 'chats', activeChat.id), {
          hiddenBy: nextHidden,
          updatedAt: serverTimestamp(),
        });
        onChatUpdated(activeChat.id, { hiddenBy: nextHidden });
      }
      setConfirmAction(null);
      onSelectChat(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `chats/${activeChat.id}`);
      setChatError('Gagal menghapus percakapan. Silakan coba lagi.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!activeChat || activeChat.type !== 'group' || activeChat.participantIds.length < 3) return;
    setActionBusy(true);
    try {
      const nextIds = activeChat.participantIds.filter((id) => id !== currentUser.uid);
      await updateDoc(doc(db, 'chats', activeChat.id), {
        participantIds: nextIds,
        updatedAt: serverTimestamp(),
      });
      onChatDeleted(activeChat.id);
      setConfirmAction(null);
      onSelectChat(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `chats/${activeChat.id}`);
    } finally {
      setActionBusy(false);
    }
  };

  const startReply = (msg: ChatMessage) => {
    setEditingMsg(null);
    setReplyTarget(msg);
    setActionSheetMsg(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const startEdit = (msg: ChatMessage) => {
    if (!canEditMessage(msg)) return;
    setReplyTarget(null);
    setPendingImageUrl('');
    setEditingMsg(msg);
    setDraft(msg.text || '');
    setActionSheetMsg(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const copyMessageText = async (msg: ChatMessage) => {
    if (!msg.text) return;
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1400);
    } catch {
      // ignore clipboard errors
    }
    setActionSheetMsg(null);
  };

  const handleToggleLikeMessage = async (msg: ChatMessage) => {
    if (!activeChat) return;
    const currentLikes = Array.isArray(msg.likedBy) ? msg.likedBy : [];
    const alreadyLiked = currentLikes.includes(currentUser.uid);
    if (!alreadyLiked && currentLikes.length >= 30) return;

    const nextLikes = alreadyLiked
      ? currentLikes.filter((id) => id !== currentUser.uid)
      : [...currentLikes, currentUser.uid];
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, likedBy: nextLikes } : m))
    );
    try {
      await updateDoc(doc(db, 'chats', activeChat.id, 'messages', msg.id), {
        likedBy: alreadyLiked ? arrayRemove(currentUser.uid) : arrayUnion(currentUser.uid),
      });
    } catch (error) {
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, likedBy: currentLikes } : m))
      );
      handleFirestoreError(error, OperationType.UPDATE, `chats/${activeChat.id}/messages/${msg.id}`);
    }
  };

  const handleBubbleTouchStart = (msg: ChatMessage) => {
    longPressFiredRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      if (msg.text) {
        void copyMessageText(msg);
      } else {
        setActionSheetMsg(msg);
      }
    }, 480);
  };

  const handleBubbleTouchEnd = (msg: ChatMessage) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (longPressFiredRef.current) return;

    const now = Date.now();
    const prev = lastTapRef.current;
    if (prev && prev.id === msg.id && now - prev.at < 260) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapRef.current = null;
      void handleToggleLikeMessage(msg);
      return;
    }
    lastTapRef.current = { id: msg.id, at: now };
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      lastTapRef.current = null;
      startReply(msg);
    }, 240);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const toggleMember = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : prev.length < 29 ? [...prev, uid] : prev
    );
  };

  const scrollToMessage = (msgId: string) => {
    const el = document.getElementById(`chat_msg_${msgId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-[#C62C90]');
    window.setTimeout(() => el.classList.remove('ring-2', 'ring-[#C62C90]'), 1300);
  };

  const isCreatorOfActiveGroup = Boolean(
    activeChat && activeChat.type === 'group' && activeChat.creatorId === currentUser.uid
  );

  return (
    <div className="space-y-4 lg:space-y-3 lg:h-full lg:flex lg:flex-col lg:min-h-0">
      {/* Header stays visible on desktop and on mobile chat list; hidden when a mobile chat is maximized */}
      <div className={`shrink-0 flex-wrap items-center justify-between gap-2 ${activeChat ? 'hidden lg:flex' : 'flex'}`}>
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Pesan</h1>
          <p className="text-xs sm:text-sm text-[#585E75] dark:text-[#9AA1BA]">
            Pesan pribadi &amp; grup chat kelas, UKM, atau bimbingan.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMemberSearch('');
              setGroupPhotoUrl('');
              setShowNewModal('dm');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#151824] text-xs font-semibold cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            Pesan Baru
          </button>
          <button
            type="button"
            onClick={() => {
              setMemberSearch('');
              setGroupPhotoUrl('');
              setShowNewModal('group');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            Grup Baru
          </button>
        </div>
      </div>

      {/* Modal: New Message or Group */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-5 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">
                {showNewModal === 'dm' ? 'Mulai Pesan Baru' : 'Buat Grup Chat'}
              </h2>
              <button type="button" onClick={() => setShowNewModal(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {showNewModal === 'group' && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => newGroupPhotoInputRef.current?.click()}
                    title="Pasang foto grup"
                    className="relative group shrink-0 cursor-pointer"
                  >
                    <UserAvatar
                      name={groupName || 'G'}
                      photoUrl={groupPhotoUrl}
                      variant="pdti-gradient"
                      className="w-12 h-12"
                    />
                    <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-white dark:bg-[#151824] border border-[#DCE0EC] dark:border-[#2C3247] flex items-center justify-center text-[#673A94] dark:text-[#CFA6F7]">
                      <Camera className="w-3 h-3" />
                    </span>
                  </button>
                  <input
                    ref={newGroupPhotoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handlePickGroupPhoto(e, 'new-group')}
                    className="hidden"
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.chatNameMax}
                      value={groupName}
                      onChange={(e) => setGroupName(e.target.value)}
                      placeholder="Nama grup (mis. Kelas Basis Data A)"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.chatDescMax}
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Deskripsi singkat (opsional)"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                />
              </div>
            )}

            <input
              type="text"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Cari nama dosen atau mahasiswa..."
              className="w-full px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
            />

            <div className="overflow-y-auto space-y-1.5 flex-1 pr-1">
              {otherMembers.length === 0 ? (
                <div className="text-xs text-[#69708A] py-6 text-center">
                  Belum ada anggota terverifikasi lain yang cocok.
                </div>
              ) : (
                otherMembers.map((member) => {
                  const picked = selectedUids.includes(member.uid);
                  return (
                    <button
                      key={member.uid}
                      type="button"
                      disabled={creatingRoom}
                      onClick={() =>
                        showNewModal === 'dm' ? handleStartDm(member) : toggleMember(member.uid)
                      }
                      className={`w-full flex items-center justify-between gap-3 p-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                        picked
                          ? 'bg-[#673A94]/12 border border-[#673A94]/35'
                          : 'hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar
                          name={member.displayName}
                          role={member.role}
                          photoUrl={member.photoUrl}
                          isOnline={presenceMap ? isUserOnline(presenceMap[member.uid]) : undefined}
                          onlineDevice={presenceMap ? presenceMap[member.uid]?.device : undefined}
                          className="w-8 h-8"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{member.displayName}</div>
                          <div className="text-xs text-[#69708A] dark:text-[#8F96B2] truncate">
                            {(() => {
                              const id = timelineIdentity({
                                role: member.role,
                                studyProgram: member.studyProgram,
                                faculty: member.faculty,
                                staffUnit: member.staffUnit,
                                displayName: member.displayName,
                              });
                              return id.secondary ? `${id.primary} · ${id.secondary}` : id.primary;
                            })()}
                          </div>
                        </div>
                      </div>
                      {showNewModal === 'group' && (
                        <span className="text-xs font-semibold text-[#673A94] dark:text-[#CFA6F7]">
                          {picked ? 'Dipilih' : 'Pilih'}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {showNewModal === 'group' && (
              <button
                type="button"
                disabled={creatingRoom || !groupName.trim() || selectedUids.length === 0}
                onClick={handleCreateGroup}
                className="w-full py-2.5 rounded-xl bg-pdti-gradient text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {creatingRoom ? 'Membuat...' : `Buat Grup (${selectedUids.length} anggota)`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Split Workspace: desktop 2-pane filling viewport cleanly (no outer scroll), mobile fullscreen active conversation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:flex-1 lg:min-h-0">
        {/* Chat List */}
        <div
          className={`lg:col-span-4 bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-3 flex flex-col gap-3 lg:h-full lg:overflow-hidden ${
            activeChat ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F0F2F7] dark:bg-[#0F121D] shrink-0">
            {([
              ['all', 'Semua', unreadStats.all],
              ['dm', 'Pribadi', unreadStats.dm],
              ['group', 'Grup', unreadStats.group],
            ] as const).map(([key, label, tabUnread]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterType(key)}
                className={`py-1.5 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  filterType === key
                    ? 'bg-white dark:bg-[#1E2233] text-[#3E4095] dark:text-[#C7CCFF] shadow-xs'
                    : 'text-[#585E75] dark:text-[#9AA1BA]'
                }`}
              >
                <span>{label}</span>
                {tabUnread > 0 && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#C62C90] dark:bg-[#F06EC0] shrink-0"
                    aria-hidden="true"
                  />
                )}
              </button>
            ))}
          </div>

          {unreadStats.all > 0 && (
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className="shrink-0 w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#C62C90]/[0.09] dark:bg-[#C62C90]/[0.18] border border-[#C62C90]/30 dark:border-[#F06EC0]/35 text-xs font-semibold text-[#A51D75] dark:text-[#F8A8DC] hover:bg-[#C62C90]/[0.14] dark:hover:bg-[#C62C90]/[0.24] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#C62C90] dark:bg-[#F06EC0] animate-pulse shrink-0" />
                <span className="truncate">{unreadStats.all} percakapan belum dibaca</span>
              </span>
              {filterType !== 'all' && unreadStats[filterType] === 0 && (
                <span className="text-[11px] font-bold shrink-0">Lihat</span>
              )}
            </button>
          )}

          <div className="flex-1 space-y-1.5 overflow-y-auto min-h-0">
            {filteredChats.length === 0 ? (
              <div className="py-10 px-3 text-center text-xs text-[#69708A] dark:text-[#8F96B2]">
                Belum ada percakapan. Klik <strong>Pesan Baru</strong> atau <strong>Grup Baru</strong> untuk mulai mengobrol.
              </div>
            ) : (
              filteredChats.map((room) => {
                const title = chatDisplayName(room);
                const selected = room.id === activeChatId;
                const isUnread = Boolean(unreadChatIds?.has(room.id));
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => onSelectChat(room.id)}
                    className={`relative w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                      isUnread
                        ? 'bg-[#C62C90]/[0.09] dark:bg-[#C62C90]/[0.18] border border-[#C62C90]/35 dark:border-[#F06EC0]/40 border-l-[3px] border-l-[#C62C90] dark:border-l-[#F06EC0] hover:bg-[#C62C90]/[0.14] dark:hover:bg-[#C62C90]/[0.25]'
                        : selected
                        ? 'bg-[#3E4095]/10 dark:bg-[#673A94]/25 border border-transparent'
                        : 'border border-transparent hover:bg-[#F5F6FA] dark:hover:bg-[#1B1F2E]'
                    }`}
                  >
                    <UserAvatar
                      name={title}
                      photoUrl={chatAvatarPhoto(room)}
                      variant={room.type === 'group' ? 'pdti-gradient' : 'default'}
                      isOnline={room.type === 'dm' && presenceMap ? isRoomPeerOnline(room) : undefined}
                      onlineDevice={room.type === 'dm' && presenceMap ? getRoomPeerDevice(room) : undefined}
                      className="w-10 h-10"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm truncate ${
                            isUnread
                              ? 'font-extrabold text-[#111322] dark:text-white'
                              : 'font-bold'
                          }`}
                        >
                          {title}
                        </span>
                        <span
                          className={`text-[11px] tabular-nums shrink-0 ${
                            isUnread
                              ? 'font-bold text-[#C62C90] dark:text-[#F48FD0]'
                              : 'text-[#69708A] dark:text-[#8F96B2]'
                          }`}
                        >
                          {formatRelativeTime(room.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <div
                          className={`text-xs truncate min-w-0 ${
                            isUnread
                              ? 'font-semibold text-[#2A2E42] dark:text-[#F1F3FA]'
                              : 'text-[#585E75] dark:text-[#9AA1BA]'
                          }`}
                        >
                          {room.type === 'group' && room.lastSenderName
                            ? `${room.lastSenderName}: ${room.lastMessage}`
                            : room.lastMessage}
                        </div>
                        {isUnread && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#C62C90] text-white text-[10px] font-bold leading-none shrink-0">
                            Baru
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Conversation — maximized fullscreen overlay on mobile, right pane on desktop */}
        <div
          className={`lg:col-span-8 bg-white dark:bg-[#151824] lg:border border-[#E4E7F0] dark:border-[#262B3D] lg:rounded-2xl flex flex-col overflow-hidden ${
            activeChat
              ? 'fixed inset-0 z-40 lg:static lg:z-auto lg:h-full'
              : 'hidden lg:flex lg:h-full'
          }`}
        >
          {!activeChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-sm text-[#585E75] dark:text-[#9AA1BA] gap-2">
              <MessageSquarePlus className="w-7 h-7 text-[#673A94]/60" />
              <div>Pilih percakapan atau mulai obrolan baru sesama civitas USY.</div>
            </div>
          ) : (
            <>
              {/* Pinned conversation header */}
              <div className="px-3.5 sm:px-4 py-3 border-b border-[#EFF1F6] dark:border-[#212638] flex items-center justify-between gap-2 bg-white dark:bg-[#151824] shrink-0">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onSelectChat(null)}
                    aria-label="Kembali ke daftar pesan"
                    className="lg:hidden p-2 -ml-1 rounded-xl text-[#454B63] dark:text-[#C7CCE0] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>

                  {isCreatorOfActiveGroup ? (
                    <button
                      type="button"
                      onClick={() => editGroupPhotoInputRef.current?.click()}
                      title="Ubah foto grup"
                      className="relative shrink-0 cursor-pointer"
                    >
                      <UserAvatar
                        name={chatDisplayName(activeChat)}
                        photoUrl={chatAvatarPhoto(activeChat)}
                        variant="pdti-gradient"
                        className="w-9 h-9"
                      />
                      <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-white dark:bg-[#151824] border border-[#DCE0EC] dark:border-[#2C3247] flex items-center justify-center text-[#673A94] dark:text-[#CFA6F7]">
                        <Camera className="w-2.5 h-2.5" />
                      </span>
                      <input
                        ref={editGroupPhotoInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => handlePickGroupPhoto(e, 'edit-group')}
                        className="hidden"
                      />
                    </button>
                  ) : null}

                  {(() => {
                    const otherUid = getOtherUid(activeChat);
                    const clickable = Boolean(otherUid && onOpenProfile);
                    const avatarEl = !isCreatorOfActiveGroup ? (
                      <UserAvatar
                        name={chatDisplayName(activeChat)}
                        photoUrl={chatAvatarPhoto(activeChat)}
                        variant={activeChat.type === 'group' ? 'pdti-gradient' : 'default'}
                        isOnline={activeChat.type === 'dm' && presenceMap ? isRoomPeerOnline(activeChat) : undefined}
                        onlineDevice={activeChat.type === 'dm' && presenceMap ? getRoomPeerDevice(activeChat) : undefined}
                        className={`w-9 h-9 shrink-0 ${clickable ? 'transition-opacity group-hover:opacity-85' : ''}`}
                      />
                    ) : null;
                    const textEl = (
                      <div className="min-w-0 flex-1">
                        <div className={`font-bold text-sm truncate ${clickable ? 'group-hover:text-[#3E4095] dark:group-hover:text-[#A8ADF7] transition-colors' : ''}`}>
                          {chatDisplayName(activeChat)}
                        </div>
                        <div
                          className={`text-[11px] truncate ${
                            activeChat.type === 'dm' && isRoomPeerOnline(activeChat)
                              ? 'text-pdti-gradient font-semibold'
                              : 'text-[#69708A] dark:text-[#8F96B2]'
                          }`}
                        >
                          {activeChat.type === 'group'
                            ? `${activeChat.participantIds.length} anggota${activeChat.description ? ` · ${activeChat.description}` : ''}`
                            : getRoomPeerStatusText(activeChat)}
                        </div>
                      </div>
                    );
                    return clickable ? (
                      <button
                        type="button"
                        onClick={() => otherUid && onOpenProfile?.(otherUid, chatDisplayName(activeChat))}
                        aria-label={`Buka profil ${chatDisplayName(activeChat)}`}
                        className="group flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                      >
                        {avatarEl}
                        {textEl}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {avatarEl}
                        {textEl}
                      </div>
                    );
                  })()}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {activeChat.type === 'group' &&
                    activeChat.creatorId !== currentUser.uid &&
                    activeChat.participantIds.length >= 3 && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction(confirmAction === 'leave' ? null : 'leave')}
                        title="Keluar dari grup"
                        className="p-2 rounded-lg text-[#69708A] dark:text-[#8F96B2] hover:text-[#C62C90] hover:bg-[#C62C90]/10 transition-colors cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setConfirmAction(confirmAction === 'delete' ? null : 'delete')}
                    title={
                      activeChat.type === 'group' && activeChat.creatorId === currentUser.uid
                        ? 'Hapus grup untuk semua'
                        : 'Hapus dari daftar chat'
                    }
                    className="p-2 rounded-lg text-[#69708A] dark:text-[#8F96B2] hover:text-[#C62C90] hover:bg-[#C62C90]/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {confirmAction && (
                <div className="px-4 py-2.5 bg-[#FDF0F8] dark:bg-[#C62C90]/15 border-b border-[#C62C90]/25 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                  <span className="font-medium text-[#8C1D64] dark:text-[#F4A6D6]">
                    {confirmAction === 'leave'
                      ? 'Keluar dari grup ini?'
                      : activeChat.type === 'group' && activeChat.creatorId === currentUser.uid
                      ? 'Hapus grup ini secara permanen untuk semua anggota?'
                      : 'Anda yakin? Menghapus pesan ini akan menghilangkan riwayat pesan Anda secara permanen.'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setConfirmAction(null)}
                      className="px-2.5 py-1 rounded-lg font-medium text-[#454B63] dark:text-[#C7CCE0] cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={confirmAction === 'leave' ? handleLeaveGroup : handleDeleteOrHideChat}
                      className="px-2.5 py-1 rounded-lg bg-[#C62C90] text-white font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {actionBusy
                        ? 'Memproses...'
                        : confirmAction === 'leave'
                        ? 'Ya, Keluar'
                        : 'Ya, Hapus'}
                    </button>
                  </div>
                </div>
              )}

              {/* Scrollable message list */}
              <div
                ref={msgContainerRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  shouldStickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
                }}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-4 py-3 space-y-2.5 bg-[#FAFBFD] dark:bg-[#10131F]"
              >
                {hasOlderMsgs && !loadingMsgs && (
                  <div className="flex justify-center pb-1">
                    <button
                      type="button"
                      onClick={() => {
                        shouldStickBottomRef.current = false;
                        setMsgLimit((prev) => prev + MSG_PAGE_STEP);
                      }}
                      className="px-3 py-1 rounded-full border border-[#DCE0EC] dark:border-[#2C3247] bg-white dark:bg-[#181C2B] text-[11px] font-semibold text-[#3E4095] dark:text-[#C7CCFF] hover:bg-[#F0F2F7] cursor-pointer"
                    >
                      Muat pesan lebih lama
                    </button>
                  </div>
                )}

                {loadingMsgs ? (
                  <div className="text-xs text-[#69708A] text-center py-8">Memuat pesan...</div>
                ) : messages.length === 0 ? (
                  <div className="text-xs text-[#69708A] text-center py-8">
                    Belum ada pesan. Sapa duluan!
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const mine = msg.senderId === currentUser.uid;
                    const editable = canEditMessage(msg);
                    const likedBy = Array.isArray(msg.likedBy) ? msg.likedBy : [];
                    const iLiked = likedBy.includes(currentUser.uid);
                    const isLatestMineInDm =
                      activeChat.type === 'dm' && mine && idx === messages.length - 1;
                    const otherUid = isLatestMineInDm ? getOtherUid(activeChat) : null;
                    const otherReadMs =
                      otherUid &&
                      activeChat.readBy?.[otherUid] &&
                      typeof activeChat.readBy[otherUid]?.toMillis === 'function'
                        ? activeChat.readBy[otherUid]!.toMillis()
                        : 0;
                    const msgRealMs =
                      msg.createdAt && typeof msg.createdAt.toMillis === 'function'
                        ? msg.createdAt.toMillis()
                        : 0;
                    const isReadByPeer = Boolean(
                      isLatestMineInDm && otherReadMs > 0 && msgRealMs > 0 && otherReadMs >= msgRealMs
                    );
                    return (
                      <div
                        key={msg.id}
                        id={`chat_msg_${msg.id}`}
                        className={`group flex flex-col rounded-xl transition-all ${mine ? 'items-end' : 'items-start'}`}
                      >
                        {!mine && activeChat.type === 'group' && (
                          <button
                            type="button"
                            onClick={() => onOpenProfile?.(msg.senderId, msg.senderName)}
                            className="text-[11px] font-semibold text-[#69708A] dark:text-[#8F96B2] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] transition-colors mb-0.5 px-1 cursor-pointer"
                          >
                            {msg.senderName}
                          </button>
                        )}
                        <div className={`flex items-end gap-1.5 max-w-[88%] ${mine ? 'flex-row-reverse' : 'flex-row'}`}>
                          <div className="relative">
                            <div
                              onTouchStart={() => handleBubbleTouchStart(msg)}
                              onTouchEnd={(e) => {
                                const target = e.target as HTMLElement | null;
                                if (target?.closest('a,button,img')) return;
                                e.preventDefault();
                                handleBubbleTouchEnd(msg);
                              }}
                              onTouchMove={cancelLongPress}
                              onDoubleClick={() => void handleToggleLikeMessage(msg)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setActionSheetMsg(msg);
                              }}
                              className={`rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words select-none sm:select-text ${
                                mine
                                  ? 'bg-pdti-gradient text-white rounded-br-md'
                                  : 'bg-white dark:bg-[#1C2132] text-[#111322] dark:text-[#F1F3FA] border border-[#E6E9F2] dark:border-[#282E42] rounded-bl-md'
                              }`}
                            >
                              {/* Quoted reply */}
                              {msg.replyToId && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    scrollToMessage(msg.replyToId!);
                                  }}
                                  className={`block w-full text-left mb-1.5 px-2.5 py-1.5 rounded-xl border-l-2 text-[11px] leading-snug cursor-pointer ${
                                    mine
                                      ? 'bg-white/15 border-white/75 text-white/95'
                                      : 'bg-[#F3F4F9] dark:bg-[#121625] border-[#673A94] text-[#4F556D] dark:text-[#C7CCE0]'
                                  }`}
                                >
                                  <div className="font-bold truncate">{msg.replyToSender || 'Pesan'}</div>
                                  <div className="truncate opacity-85">{msg.replyToText || '…'}</div>
                                </button>
                              )}

                              {/* Attached image */}
                              {msg.imageUrl && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLightboxImageUrl(msg.imageUrl || null);
                                  }}
                                  className="block mb-1.5 rounded-xl overflow-hidden max-w-[240px] sm:max-w-[280px] cursor-zoom-in"
                                >
                                  <img
                                    src={msg.imageUrl}
                                    alt="Gambar pesan"
                                    className="w-full h-auto max-h-72 object-cover"
                                  />
                                </button>
                              )}

                              {msg.text && (
                                <RichTextWithMentionsAndLinks
                                  text={msg.text}
                                  users={members}
                                  onOpenProfile={onOpenProfile}
                                  inverse={mine}
                                />
                              )}
                            </div>

                            {likedBy.length > 0 && (
                              <button
                                type="button"
                                onClick={() => void handleToggleLikeMessage(msg)}
                                aria-label="Suka pesan"
                                className={`absolute -bottom-2.5 ${
                                  mine ? 'left-1.5' : 'right-1.5'
                                } inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold shadow-sm border cursor-pointer ${
                                  iLiked
                                    ? 'bg-[#FDF0F8] dark:bg-[#3A1930] border-[#C62C90]/40 text-[#C62C90] dark:text-[#F48FD0]'
                                    : 'bg-white dark:bg-[#1C2132] border-[#E4E7F0] dark:border-[#2C3247] text-[#585E75] dark:text-[#AEB4CC]'
                                }`}
                              >
                                <Heart className={`w-2.5 h-2.5 ${iLiked ? 'fill-current' : ''}`} />
                                {likedBy.length > 1 && <span className="tabular-nums">{likedBy.length}</span>}
                              </button>
                            )}
                          </div>

                          {/* Desktop quick actions on hover */}
                          <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleToggleLikeMessage(msg)}
                              title={iLiked ? 'Batalkan suka' : 'Sukai pesan'}
                              className={`p-1 rounded-lg hover:bg-[#ECEEF5] dark:hover:bg-[#1E2233] cursor-pointer ${
                                iLiked ? 'text-[#C62C90]' : 'text-[#69708A] hover:text-[#C62C90]'
                              }`}
                            >
                              <Heart className={`w-3.5 h-3.5 ${iLiked ? 'fill-current' : ''}`} />
                            </button>
                            <button
                              type="button"
                              onClick={() => startReply(msg)}
                              title="Balas pesan"
                              className="p-1 rounded-lg text-[#69708A] hover:text-[#3E4095] hover:bg-[#ECEEF5] dark:hover:bg-[#1E2233] cursor-pointer"
                            >
                              <CornerUpLeft className="w-3.5 h-3.5" />
                            </button>
                            {editable && (
                              <button
                                type="button"
                                onClick={() => startEdit(msg)}
                                title="Ubah pesan (maks 5 menit)"
                                className="p-1 rounded-lg text-[#69708A] hover:text-[#673A94] hover:bg-[#ECEEF5] dark:hover:bg-[#1E2233] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <span className={`text-[10px] text-[#8E95AE] px-1 tabular-nums flex items-center gap-1 ${likedBy.length > 0 ? 'mt-2.5' : 'mt-0.5'}`}>
                          {formatRelativeTime(msg.createdAt)}
                          {msg.editedAt && <span className="italic">· diedit</span>}
                          {copiedId === msg.id && <span className="text-[#1D7A58] font-semibold">· Disalin</span>}
                          {isLatestMineInDm && msgRealMs > 0 && (
                            <span
                              className={`inline-flex items-center gap-0.5 ${
                                isReadByPeer
                                  ? 'text-[#673A94] dark:text-[#CFA6F7] font-medium'
                                  : 'text-[#8E95AE]'
                              }`}
                            >
                              ·{' '}
                              {isReadByPeer ? (
                                <>
                                  <CheckCheck className="w-3 h-3" />
                                  Dibaca
                                </>
                              ) : (
                                <>
                                  <Check className="w-3 h-3" />
                                  Terkirim
                                </>
                              )}
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {/* Error banner */}
              {chatError && (
                <div className="px-4 py-1.5 bg-[#FDF0F8] dark:bg-[#C62C90]/15 text-[11px] font-medium text-[#A8207A] dark:text-[#F4A6D6] flex items-center justify-between gap-2 shrink-0">
                  <span>{chatError}</span>
                  <button type="button" onClick={() => setChatError('')} className="cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Reply / Edit / Image preview bar */}
              {(replyTarget || editingMsg || pendingImageUrl) && (
                <div className="px-3.5 py-2 border-t border-[#EFF1F6] dark:border-[#212638] bg-[#F6F7FA] dark:bg-[#0F121D] flex items-center justify-between gap-2 shrink-0">
                  {editingMsg ? (
                    <div className="flex items-center gap-2 min-w-0 text-xs">
                      <Pencil className="w-3.5 h-3.5 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold text-[#673A94] dark:text-[#CFA6F7]">Mengubah pesan (batas 5 menit)</div>
                        <div className="text-[11px] text-[#69708A] truncate">{editingMsg.text || 'Gambar'}</div>
                      </div>
                    </div>
                  ) : replyTarget ? (
                    <div className="flex items-center gap-2 min-w-0 text-xs">
                      <CornerUpLeft className="w-3.5 h-3.5 text-[#3E4095] dark:text-[#A8ADF7] shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold text-[#3E4095] dark:text-[#A8ADF7] truncate">
                          Membalas {replyTarget.senderName}
                        </div>
                        <div className="text-[11px] text-[#69708A] truncate">
                          {replyTarget.text || (replyTarget.imageUrl ? '📷 Gambar' : '')}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={pendingImageUrl}
                        alt="Pratinjau lampiran"
                        className="w-11 h-11 rounded-lg object-cover border border-[#DCE0EC] dark:border-[#2C3247]"
                      />
                      <span className="text-xs font-medium text-[#585E75] dark:text-[#AEB4CC] truncate">
                        Gambar siap dikirim
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (editingMsg) {
                        setEditingMsg(null);
                        setDraft('');
                      }
                      setReplyTarget(null);
                      setPendingImageUrl('');
                    }}
                    aria-label="Batalkan"
                    className="p-1.5 rounded-lg text-[#69708A] hover:bg-white dark:hover:bg-[#1E2233] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Composer */}
              <form
                onSubmit={handleSendMessage}
                className="relative px-3 py-2.5 sm:p-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-[#EFF1F6] dark:border-[#212638] bg-white dark:bg-[#151824] flex items-center gap-2 shrink-0"
              >
                <MentionPopover
                  text={draft}
                  currentUser={currentUser}
                  users={
                    activeChat.type === 'group'
                      ? members.filter((m) => activeChat.participantIds.includes(m.uid))
                      : members
                  }
                  allowAllTag={activeChat.type === 'group'}
                  allTagHint="Beritahu semua anggota grup"
                  position="above"
                  onSelect={setDraft}
                />
                {!editingMsg && (
                  <>
                    <input
                      ref={chatImageInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePickChatImage}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={imageBusy || sending}
                      onClick={() => chatImageInputRef.current?.click()}
                      title="Kirim gambar"
                      aria-label="Kirim gambar"
                      className="p-2.5 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-[#4F556D] dark:text-[#AEB4CC] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      <ImageIcon className="w-4 h-4" />
                    </button>
                  </>
                )}
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={VALIDATION_LIMITS.messageMax}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    editingMsg
                      ? 'Perbaiki teks pesan...'
                      : activeChat.type === 'group'
                      ? 'Tulis pesan (@semua atau @ + 3 huruf)...'
                      : 'Tulis pesan...'
                  }
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/35"
                />
                <button
                  type="submit"
                  disabled={sending || (!draft.trim() && !pendingImageUrl)}
                  aria-label={editingMsg ? 'Simpan perubahan' : 'Kirim pesan'}
                  className="p-2.5 rounded-xl bg-pdti-gradient text-white disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {editingMsg ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {/* Mobile / Context Menu Action Sheet (Reply, Edit within 5 min, Copy) */}
      {actionSheetMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={() => setActionSheetMsg(null)}
        >
          <div
            className="w-full max-w-xs bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-2 space-y-1 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate border-b border-[#EFF1F6] dark:border-[#212638]">
              {actionSheetMsg.senderName}: {actionSheetMsg.text || '📷 Gambar'}
            </div>
            <button
              type="button"
              onClick={() => {
                void handleToggleLikeMessage(actionSheetMsg);
                setActionSheetMsg(null);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#F3F4F9] dark:hover:bg-[#1E2233] cursor-pointer"
            >
              <Heart
                className={`w-4 h-4 text-[#C62C90] ${
                  Array.isArray(actionSheetMsg.likedBy) && actionSheetMsg.likedBy.includes(currentUser.uid)
                    ? 'fill-current'
                    : ''
                }`}
              />
              {Array.isArray(actionSheetMsg.likedBy) && actionSheetMsg.likedBy.includes(currentUser.uid)
                ? 'Batalkan Suka'
                : 'Sukai Pesan'}
            </button>
            <button
              type="button"
              onClick={() => startReply(actionSheetMsg)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#F3F4F9] dark:hover:bg-[#1E2233] cursor-pointer"
            >
              <CornerUpLeft className="w-4 h-4 text-[#3E4095] dark:text-[#A8ADF7]" />
              Balas Pesan
            </button>
            {canEditMessage(actionSheetMsg) && (
              <button
                type="button"
                onClick={() => startEdit(actionSheetMsg)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#F3F4F9] dark:hover:bg-[#1E2233] cursor-pointer"
              >
                <Pencil className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7]" />
                Ubah Pesan (5 mnt)
              </button>
            )}
            {actionSheetMsg.text && (
              <button
                type="button"
                onClick={() => copyMessageText(actionSheetMsg)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#F3F4F9] dark:hover:bg-[#1E2233] cursor-pointer"
              >
                <Copy className="w-4 h-4 text-[#585E75] dark:text-[#9AA1BA]" />
                Salin Teks
              </button>
            )}
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {lightboxImageUrl && (
        <div
          className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImageUrl(null)}
            aria-label="Tutup gambar"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImageUrl}
            alt="Gambar pesan"
            className="max-w-full max-h-[90vh] rounded-xl object-contain"
          />
        </div>
      )}

      {/* Group Photo Crop Modal */}
      {cropState && (
        <ImageCropModal
          src={cropState.src}
          mode="avatar"
          shape="circle"
          title="Atur Foto Grup"
          onCancel={() => setCropState(null)}
          onConfirm={handleConfirmGroupCrop}
        />
      )}
    </div>
  );
}
