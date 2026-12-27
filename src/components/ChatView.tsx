import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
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
  LogOut,
  MessageSquarePlus,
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
import { resolveAndSendMentionNotifications } from '../lib/notifications';
import { ChatMessage, ChatRoom, UserPresence, UserProfile } from '../types';
import { MentionPopover, RichTextWithMentionsAndLinks } from './MentionTools';
import { UserAvatar } from './UserAvatar';

interface ChatViewProps {
  currentUser: UserProfile;
  chats: ChatRoom[];
  members: UserProfile[];
  presenceMap?: Record<string, UserPresence>;
  activeChatId: string | null;
  onSelectChat: (chatId: string | null) => void;
  onChatCreated: (room: ChatRoom) => void;
  onChatDeleted: (chatId: string) => void;
  onChatUpdated: (chatId: string, patch: Partial<ChatRoom>) => void;
}

export function ChatView({
  currentUser,
  chats,
  members,
  presenceMap,
  activeChatId,
  onSelectChat,
  onChatCreated,
  onChatDeleted,
  onChatUpdated,
}: ChatViewProps) {
  const [filterType, setFilterType] = useState<'all' | 'dm' | 'group'>('all');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const [showNewModal, setShowNewModal] = useState<'dm' | 'group' | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [confirmAction, setConfirmAction] = useState<'delete' | 'leave' | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setConfirmAction(null);
  }, [activeChatId]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || null,
    [chats, activeChatId]
  );

  // Real-time listener strictly scoped ONLY to the currently open chat room (quota-efficient!)
  useEffect(() => {
    if (!activeChatId) {
      setMessages([]);
      return;
    }
    setLoadingMsgs(true);
    const q = query(
      collection(db, 'chats', activeChatId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(50)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        setMessages(list);
        setLoadingMsgs(false);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      },
      (error) => {
        setLoadingMsgs(false);
        handleFirestoreError(error, OperationType.LIST, `chats/${activeChatId}/messages`);
      }
    );
    return unsubscribe;
  }, [activeChatId]);

  const visibleChats = useMemo(
    () => chats.filter((c) => !Array.isArray(c.hiddenBy) || !c.hiddenBy.includes(currentUser.uid)),
    [chats, currentUser.uid]
  );

  const filteredChats = useMemo(
    () => visibleChats.filter((c) => filterType === 'all' || c.type === filterType),
    [visibleChats, filterType]
  );

  const otherMembers = useMemo(
    () =>
      members.filter(
        (m) =>
          m.uid !== currentUser.uid &&
          m.verificationStatus === 'verified' &&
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
    return (otherUid && room.participantLabels?.[otherUid]) || 'Pesan Langsung';
  };

  const chatAvatarPhoto = (room: ChatRoom): string => {
    if (room.type === 'group') return '';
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

  const getRoomPeerStatusText = (room: ChatRoom): string => {
    const otherUid = getOtherUid(room);
    if (!otherUid) return 'Pesan langsung privat';
    const pres = presenceMap?.[otherUid];
    if (isUserOnline(pres)) return 'Aktif sekarang';
    if (pres?.lastSeenAt) return `Terakhir aktif ${formatRelativeTime(pres.lastSeenAt)}`;
    return 'Pesan langsung privat';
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
    setCreatingRoom(true);
    try {
      const data = {
        type: 'dm' as const,
        name: '',
        description: '',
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
    const clean = draft.trim().slice(0, VALIDATION_LIMITS.messageMax);
    if (!clean) return;
    setSending(true);
    try {
      const msgId = makeSafeId('m');
      const batch = writeBatch(db);
      batch.set(doc(db, 'chats', activeChat.id, 'messages', msgId), {
        chatId: activeChat.id,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        senderRole: currentUser.role,
        text: clean,
        linkUrl: '',
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'chats', activeChat.id), {
        lastMessage: clean.slice(0, 180),
        lastSenderName: currentUser.displayName,
        lastMessageAt: serverTimestamp(),
        hiddenBy: [],
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setDraft('');
      onChatUpdated(activeChat.id, {
        lastMessage: clean.slice(0, 180),
        lastSenderName: currentUser.displayName,
        hiddenBy: [],
      });

      resolveAndSendMentionNotifications({
        text: clean,
        sender: currentUser,
        allUsers: members,
        targetType: 'chat',
        targetId: activeChat.id,
        contextTitle: activeChat.type === 'group' ? `di grup ${activeChat.name}` : 'di pesan',
        chatRoom: activeChat,
      }).catch(() => {});
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `chats/${activeChat.id}/messages`);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteOrHideChat = async () => {
    if (!activeChat) return;
    setActionBusy(true);
    try {
      const isCreatorOfGroup = activeChat.type === 'group' && activeChat.creatorId === currentUser.uid;
      if (isCreatorOfGroup) {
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

  const toggleMember = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : prev.length < 29 ? [...prev, uid] : prev
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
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
              <div className="space-y-2">
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.chatNameMax}
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Nama grup (mis. Kelas Basis Data A)"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                />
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

      {/* Split Workspace: desktop 2-pane, mobile stack */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-[480px]">
        {/* Chat List */}
        <div
          className={`lg:col-span-4 bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-3 flex flex-col gap-3 ${
            activeChat ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F0F2F7] dark:bg-[#0F121D]">
            {([
              ['all', 'Semua'],
              ['dm', 'Pribadi'],
              ['group', 'Grup'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterType(key)}
                className={`py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                  filterType === key
                    ? 'bg-white dark:bg-[#1E2233] text-[#3E4095] dark:text-[#C7CCFF] shadow-xs'
                    : 'text-[#585E75] dark:text-[#9AA1BA]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto">
            {filteredChats.length === 0 ? (
              <div className="py-10 px-3 text-center text-xs text-[#69708A] dark:text-[#8F96B2]">
                Belum ada percakapan. Klik <strong>Pesan Baru</strong> atau <strong>Grup Baru</strong> untuk mulai mengobrol.
              </div>
            ) : (
              filteredChats.map((room) => {
                const title = chatDisplayName(room);
                const selected = room.id === activeChatId;
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => onSelectChat(room.id)}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#3E4095]/10 dark:bg-[#673A94]/25'
                        : 'hover:bg-[#F5F6FA] dark:hover:bg-[#1B1F2E]'
                    }`}
                  >
                    <UserAvatar
                      name={title}
                      photoUrl={chatAvatarPhoto(room)}
                      variant={room.type === 'group' ? 'pdti-gradient' : 'default'}
                      isOnline={room.type === 'dm' && presenceMap ? isRoomPeerOnline(room) : undefined}
                      className="w-10 h-10"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold truncate">{title}</span>
                        <span className="text-[11px] text-[#69708A] dark:text-[#8F96B2] tabular-nums shrink-0">
                          {formatRelativeTime(room.lastMessageAt)}
                        </span>
                      </div>
                      <div className="text-xs text-[#585E75] dark:text-[#9AA1BA] truncate">
                        {room.type === 'group' && room.lastSenderName
                          ? `${room.lastSenderName}: ${room.lastMessage}`
                          : room.lastMessage}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Conversation */}
        <div
          className={`lg:col-span-8 bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl flex flex-col overflow-hidden ${
            activeChat ? 'flex min-h-[70vh] lg:min-h-[480px]' : 'hidden lg:flex'
          }`}
        >
          {!activeChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-sm text-[#585E75] dark:text-[#9AA1BA] gap-2">
              <MessageSquarePlus className="w-7 h-7 text-[#673A94]/60" />
              <div>Pilih percakapan atau mulai obrolan baru sesama civitas USY.</div>
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-[#EFF1F6] dark:border-[#212638] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectChat(null)}
                    className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-[#585E75] cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <UserAvatar
                    name={chatDisplayName(activeChat)}
                    photoUrl={chatAvatarPhoto(activeChat)}
                    variant={activeChat.type === 'group' ? 'pdti-gradient' : 'default'}
                    isOnline={activeChat.type === 'dm' && presenceMap ? isRoomPeerOnline(activeChat) : undefined}
                    className="w-9 h-9"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">{chatDisplayName(activeChat)}</div>
                    <div
                      className={`text-xs truncate ${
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
                <div className="px-4 py-2.5 bg-[#FDF0F8] dark:bg-[#C62C90]/15 border-b border-[#C62C90]/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#8C1D64] dark:text-[#F4A6D6]">
                    {confirmAction === 'leave'
                      ? 'Keluar dari grup ini?'
                      : activeChat.type === 'group' && activeChat.creatorId === currentUser.uid
                      ? 'Hapus grup ini secara permanen untuk semua anggota?'
                      : 'Hapus percakapan ini dari daftar chat Anda? (Muncul lagi jika ada pesan baru.)'}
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

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 max-h-[58vh]">
                {loadingMsgs ? (
                  <div className="text-xs text-[#69708A] text-center py-8">Memuat pesan...</div>
                ) : messages.length === 0 ? (
                  <div className="text-xs text-[#69708A] text-center py-8">
                    Belum ada pesan. Sapa duluan!
                  </div>
                ) : (
                  messages.map((msg) => {
                    const mine = msg.senderId === currentUser.uid;
                    return (
                      <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                        {!mine && activeChat.type === 'group' && (
                          <span className="text-[11px] font-semibold text-[#69708A] dark:text-[#8F96B2] mb-0.5 px-1">
                            {msg.senderName}
                          </span>
                        )}
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words ${
                            mine
                              ? 'bg-pdti-gradient text-white'
                              : 'bg-[#F0F2F7] dark:bg-[#1E2233] text-[#111322] dark:text-[#F1F3FA]'
                          }`}
                        >
                          <RichTextWithMentionsAndLinks
                            text={msg.text}
                            users={members}
                            inverse={mine}
                          />
                        </div>
                        <span className="text-[10px] text-[#8E95AE] mt-0.5 px-1 tabular-nums">
                          {formatRelativeTime(msg.createdAt)}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form
                onSubmit={handleSendMessage}
                className="relative p-3 border-t border-[#EFF1F6] dark:border-[#212638] flex items-center gap-2"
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
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.messageMax}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    activeChat.type === 'group'
                      ? 'Tulis pesan (ketik @semua atau @ + 3 huruf)...'
                      : 'Tulis pesan...'
                  }
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/35"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  aria-label="Kirim pesan"
                  className="p-2.5 rounded-xl bg-pdti-gradient text-white disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
