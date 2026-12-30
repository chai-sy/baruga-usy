import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  BookOpen,
  CornerDownRight,
  ExternalLink,
  GraduationCap,
  Lock,
  RefreshCw,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatRelativeTime,
  hasAdminAccess,
  isUserOnline,
  makeSafeId,
  sanitizeUrl,
  VALIDATION_LIMITS,
} from '../lib/constants';
import { getVisibleGroupMembers } from '../lib/groups';
import { ClosedGroupInfo, GroupMessage, UserPresence, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

// Session-level message cache to avoid re-reading on quick open/close (60s TTL)
const GROUP_MSG_CACHE = new Map<string, { fetchedAt: number; exists: boolean; messages: GroupMessage[] }>();
const GROUP_CACHE_TTL_MS = 60_000;

interface GroupRoomModalProps {
  group: ClosedGroupInfo | null;
  currentUser: UserProfile;
  allUsers: UserProfile[];
  presenceMap: Record<string, UserPresence>;
  onClose: () => void;
  onOpenProfile: (uid: string, fallbackName?: string) => void;
}

export function GroupRoomModal({
  group,
  currentUser,
  allUsers,
  presenceMap,
  onClose,
  onOpenProfile,
}: GroupRoomModalProps) {
  const isAdmin = hasAdminAccess(currentUser);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [roomExists, setRoomExists] = useState(true);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showMembers, setShowMembers] = useState(false);

  const [text, setText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [replyTarget, setReplyTarget] = useState<{ id: string; sender: string; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const visibleMembers = useMemo(() => {
    if (!group) return [];
    return getVisibleGroupMembers(group, allUsers);
  }, [group, allUsers]);

  const cacheKey = group ? `${group.kind}:${group.id}` : '';

  const loadMessages = useCallback(
    async (force = false) => {
      if (!group) return;
      const key = `${group.kind}:${group.id}`;
      const cached = GROUP_MSG_CACHE.get(key);
      if (!force && cached && Date.now() - cached.fetchedAt < GROUP_CACHE_TTL_MS) {
        setRoomExists(cached.exists);
        setMessages(cached.messages);
        return;
      }

      if (force) setRefreshing(true);
      else setLoading(true);
      setErrorMsg('');

      try {
        if (group.kind === 'kelas') {
          const roomSnap = await getDoc(doc(db, 'class_rooms', group.id));
          if (!roomSnap.exists()) {
            setRoomExists(false);
            setMessages([]);
            GROUP_MSG_CACHE.set(key, { fetchedAt: Date.now(), exists: false, messages: [] });
            return;
          }
          setRoomExists(true);
        } else {
          setRoomExists(true);
        }

        const colPath =
          group.kind === 'kelas'
            ? collection(db, 'class_rooms', group.id, 'messages')
            : collection(db, 'courses', group.id, 'messages');

        const snap = await getDocs(query(colPath, orderBy('createdAt', 'desc'), limit(40)));
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<GroupMessage, 'id'>) }))
          .reverse();

        setMessages(list);
        GROUP_MSG_CACHE.set(key, { fetchedAt: Date.now(), exists: true, messages: list });
      } catch (err) {
        console.warn('[Baruga USY] Gagal memuat pesan grup:', err);
        setErrorMsg('Belum dapat memuat pesan grup ini. Pastikan Anda memiliki akses atau coba muat ulang.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [group]
  );

  useEffect(() => {
    if (!group) return;
    setShowMembers(false);
    setReplyTarget(null);
    setText('');
    setLinkUrl('');
    setShowLinkInput(false);
    void loadMessages(false);
  }, [group?.kind, group?.id, loadMessages]);

  useEffect(() => {
    if (!group || messages.length === 0) return;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, group]);

  useEffect(() => {
    if (!group) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [group, onClose]);

  if (!group) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = text.trim().slice(0, VALIDATION_LIMITS.messageMax);
    if (!cleanText || sending) return;
    const cleanLink = linkUrl.trim() ? sanitizeUrl(linkUrl) : '';
    if (linkUrl.trim() && !cleanLink) {
      setErrorMsg('Tautan harus diawali https:// atau http://');
      return;
    }

    setSending(true);
    setErrorMsg('');
    try {
      const msgId = makeSafeId('gm');
      const batch = writeBatch(db);

      if (group.kind === 'kelas' && !roomExists) {
        batch.set(doc(db, 'class_rooms', group.id), {
          roomId: group.id,
          studyProgram: group.studyProgram.slice(0, 100),
          batchYear: group.batchYear.slice(0, 10),
          classGroup: group.classGroup.slice(0, 20),
          createdAt: serverTimestamp(),
        });
      }

      const msgRef =
        group.kind === 'kelas'
          ? doc(db, 'class_rooms', group.id, 'messages', msgId)
          : doc(db, 'courses', group.id, 'messages', msgId);

      const payload: Record<string, unknown> = {
        groupId: group.id,
        senderId: currentUser.uid,
        senderName: currentUser.displayName.slice(0, 80),
        senderRole: currentUser.role,
        text: cleanText,
        linkUrl: cleanLink,
        createdAt: serverTimestamp(),
      };
      if (replyTarget) {
        payload.replyToId = replyTarget.id.slice(0, 128);
        payload.replyToSender = replyTarget.sender.slice(0, 80);
        payload.replyToText = replyTarget.text.slice(0, 200);
      }
      batch.set(msgRef, payload);
      await batch.commit();

      const optimistic: GroupMessage = {
        id: msgId,
        groupId: group.id,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        senderRole: currentUser.role,
        text: cleanText,
        linkUrl: cleanLink,
        ...(replyTarget
          ? {
              replyToId: replyTarget.id,
              replyToSender: replyTarget.sender,
              replyToText: replyTarget.text.slice(0, 200),
            }
          : {}),
        createdAt: null,
      };
      setRoomExists(true);
      setMessages((prev) => {
        const next = [...prev, optimistic];
        GROUP_MSG_CACHE.set(cacheKey, { fetchedAt: Date.now(), exists: true, messages: next });
        return next;
      });
      setText('');
      setLinkUrl('');
      setShowLinkInput(false);
      setReplyTarget(null);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        group.kind === 'kelas' ? `class_rooms/${group.id}/messages` : `courses/${group.id}/messages`
      );
      setErrorMsg('Gagal mengirim pesan. Silakan coba lagi.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msg: GroupMessage) => {
    try {
      const msgRef =
        group.kind === 'kelas'
          ? doc(db, 'class_rooms', group.id, 'messages', msg.id)
          : doc(db, 'courses', group.id, 'messages', msg.id);
      await deleteDoc(msgRef);
      setMessages((prev) => {
        const next = prev.filter((m) => m.id !== msg.id);
        GROUP_MSG_CACHE.set(cacheKey, { fetchedAt: Date.now(), exists: roomExists, messages: next });
        return next;
      });
    } catch {
      setErrorMsg('Gagal menghapus pesan.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      data-no-pull="true"
    >
      <div
        className="w-full h-full sm:h-[82vh] sm:max-w-2xl bg-white dark:bg-[#151824] sm:border border-[#E4E7F0] dark:border-[#262B3D] sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="px-4 py-3 border-b border-[#EFF1F6] dark:border-[#212638] flex items-center justify-between gap-3 bg-white dark:bg-[#151824]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                group.kind === 'kelas'
                  ? 'bg-[#673A94]/12 dark:bg-[#673A94]/28 text-[#673A94] dark:text-[#CFA6F7]'
                  : 'bg-[#3E4095]/12 dark:bg-[#3E4095]/28 text-[#3E4095] dark:text-[#A8ADF7]'
              }`}
            >
              {group.kind === 'kelas' ? (
                <GraduationCap className="w-5 h-5" />
              ) : (
                <BookOpen className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-sm font-bold truncate text-[#111322] dark:text-[#F1F3FA]">
                  {group.title}
                </h2>
                <Lock className="w-3.5 h-3.5 text-[#69708A] dark:text-[#8F96B2] shrink-0" />
              </div>
              <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                {group.subtitle}
                {group.kind === 'mk' && group.day ? ` · ${group.day} ${group.startTime || ''}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void loadMessages(true)}
              disabled={refreshing}
              title="Muat ulang pesan"
              className="p-2 rounded-xl text-[#585E75] dark:text-[#A4AAC2] hover:bg-[#F3F4F9] dark:hover:bg-[#1E2233] cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setShowMembers((v) => !v)}
              title="Daftar anggota grup"
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                showMembers
                  ? 'bg-[#673A94]/14 text-[#673A94] dark:text-[#D5B8FF]'
                  : 'text-[#585E75] dark:text-[#A4AAC2] hover:bg-[#F3F4F9] dark:hover:bg-[#1E2233]'
              }`}
            >
              <Users className="w-4 h-4" />
              <span className="tabular-nums">{visibleMembers.length}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup grup"
              className="p-2 rounded-xl text-[#585E75] dark:text-[#A4AAC2] hover:bg-[#F3F4F9] dark:hover:bg-[#1E2233] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body: either Members list OR Messages stream */}
        {showMembers ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#69708A] dark:text-[#8F96B2] pb-1">
              <span className="font-semibold">
                Anggota {group.kind === 'kelas' ? 'Kelas' : 'Mata Kuliah'} ({visibleMembers.length})
              </span>
              <span>Grup tertutup</span>
            </div>
            {visibleMembers.length === 0 ? (
              <div className="text-xs text-[#69708A] dark:text-[#8F96B2] py-8 text-center">
                Belum ada anggota terverifikasi lain yang cocok dengan atribut grup ini.
              </div>
            ) : (
              visibleMembers.map((m) => (
                <button
                  key={m.uid}
                  type="button"
                  onClick={() => {
                    onOpenProfile(m.uid, m.displayName);
                    onClose();
                  }}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] hover:bg-[#ECEDF5] dark:hover:bg-[#1A1F2E] text-left transition-colors cursor-pointer"
                >
                  <UserAvatar
                    name={m.displayName}
                    role={m.role}
                    photoUrl={m.photoUrl}
                    isOnline={isUserOnline(presenceMap[m.uid])}
                    onlineDevice={presenceMap[m.uid]?.device}
                    className="w-9 h-9"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate text-[#111322] dark:text-[#F1F3FA]">
                      {m.displayName}
                    </div>
                    <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                      {m.role === 'dosen' ? 'Dosen Pengampu' : `Mahasiswa · ${m.batchYear}`}
                      {m.role === 'mahasiswa' && m.classGroup ? ` · Kelas ${m.classGroup}` : ''}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F6F7FA] dark:bg-[#0F121D]">
            <div className="text-center">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#69708A] dark:text-[#8F96B2] bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] px-3 py-1 rounded-xl">
                <Lock className="w-3 h-3 shrink-0" />
                Ruang diskusi tertutup — hanya anggota{' '}
                {group.kind === 'kelas' ? 'kelas ini' : 'mata kuliah ini'} yang dapat melihat.
              </span>
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-[#69708A] dark:text-[#8F96B2]">
                Memuat percakapan...
              </div>
            ) : messages.length === 0 ? (
              <div className="py-12 text-center space-y-1">
                <div className="text-sm font-bold text-[#111322] dark:text-[#F1F3FA]">
                  Belum ada pesan di {group.title}
                </div>
                <p className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                  Mulai diskusi, bagikan catatan, atau kirim pengingat tugas untuk grup ini.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const mine = msg.senderId === currentUser.uid;
                const senderProf = allUsers.find((u) => u.uid === msg.senderId);
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                  >
                    {!mine && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenProfile(msg.senderId, msg.senderName);
                          onClose();
                        }}
                        className="text-[11px] font-semibold text-[#3E4095] dark:text-[#A8ADF7] mb-0.5 ml-1 hover:opacity-80 cursor-pointer"
                      >
                        {senderProf?.displayName || msg.senderName}
                        {msg.senderRole === 'dosen' ? ' · Dosen' : ''}
                      </button>
                    )}
                    <div
                      onClick={() =>
                        setReplyTarget({
                          id: msg.id,
                          sender: msg.senderName,
                          text: msg.text.slice(0, 120),
                        })
                      }
                      className={`group max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-sm space-y-1.5 cursor-pointer transition-opacity ${
                        mine
                          ? 'bg-pdti-gradient text-white rounded-br-md'
                          : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#111322] dark:text-[#F1F3FA] rounded-bl-md'
                      }`}
                    >
                      {msg.replyToText && (
                        <div
                          className={`text-[11px] rounded-lg px-2 py-1 border-l-2 ${
                            mine
                              ? 'bg-white/15 border-white/70 text-white/90'
                              : 'bg-[#F3F4F9] dark:bg-[#1D2132] border-[#673A94] text-[#585E75] dark:text-[#A4AAC2]'
                          }`}
                        >
                          <div className="font-bold truncate">{msg.replyToSender || 'Balasan'}</div>
                          <div className="truncate">{msg.replyToText}</div>
                        </div>
                      )}
                      <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>
                      {msg.linkUrl && (
                        <a
                          href={msg.linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={`inline-flex items-center gap-1 text-xs font-semibold break-all ${
                            mine
                              ? 'text-white/95 underline'
                              : 'text-[#3E4095] dark:text-[#A8ADF7]'
                          }`}
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          {msg.linkUrl}
                        </a>
                      )}
                      <div
                        className={`flex items-center justify-between gap-3 text-[10px] tabular-nums ${
                          mine ? 'text-white/80' : 'text-[#69708A] dark:text-[#8F96B2]'
                        }`}
                      >
                        <span>{formatRelativeTime(msg.createdAt)}</span>
                        {(mine || isAdmin) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteMessage(msg);
                            }}
                            title="Hapus pesan"
                            className={`opacity-80 hover:opacity-100 cursor-pointer ${
                              mine ? 'text-white' : 'text-[#C62C90]'
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>
        )}

        {/* Composer */}
        {!showMembers && (
          <form
            onSubmit={handleSend}
            className="p-3 border-t border-[#EFF1F6] dark:border-[#212638] bg-white dark:bg-[#151824] space-y-2"
          >
            {errorMsg && (
              <p className="text-xs font-medium text-[#C62C90]">{errorMsg}</p>
            )}
            {replyTarget && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#673A94]/10 text-xs text-[#673A94] dark:text-[#D5B8FF]">
                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                  <CornerDownRight className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    Membalas <strong>{replyTarget.sender}</strong>: {replyTarget.text}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  className="shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {showLinkInput && (
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                maxLength={VALIDATION_LIMITS.linkUrlMax}
                placeholder="https://drive.google.com/... (opsional)"
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/35"
              />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowLinkInput((v) => !v)}
                title="Lampirkan tautan"
                className={`p-2.5 rounded-xl border cursor-pointer shrink-0 ${
                  showLinkInput || linkUrl
                    ? 'border-[#673A94]/40 bg-[#673A94]/10 text-[#673A94] dark:text-[#CFA6F7]'
                    : 'border-[#DCE0EC] dark:border-[#2C3247] text-[#585E75] dark:text-[#A4AAC2]'
                }`}
              >
                <ExternalLink className="w-4 h-4" />
              </button>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.messageMax}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={`Tulis pesan ke ${group.title}...`}
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/35"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                aria-label="Kirim pesan"
                className="p-2.5 rounded-xl bg-pdti-gradient text-white disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
