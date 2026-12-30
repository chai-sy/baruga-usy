import React, { useEffect, useMemo, useState } from 'react';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  CalendarDays,
  Calculator,
  Lock,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ACCENT_SWATCHES,
  CLASS_GROUPS,
  CLASS_TIME_SLOTS,
  doClassGroupsOverlap,
  doesCourseMatchStudentClass,
  findSlotNumberByTime,
  formatClassGroupValue,
  formatClassLabel,
  formatSlotRangeLabel,
  formatStudyProgramLabel,
  GRADE_POINTS,
  isClassRepAccount,
  ISHOMA_BREAK_LABEL,
  makeSafeId,
  parseClassGroups,
  STUDY_PROGRAMS,
  timesOverlap,
  WEEK_DAYS,
} from '../lib/constants';
import { dispatchNotifications } from '../lib/notifications';
import {
  enablePushNotifications,
  getPushPermission,
  getSavedPushTokenId,
  triggerClassSchedulePush,
} from '../lib/pushNotifications';
import {
  AcademicDataDoc,
  ClassReminderMode,
  ClassReminderPreference,
  GpaCourseEntry,
  PageAccent,
  SharedCourseSchedule,
  TimetableEntry,
  UserProfile,
} from '../types';
import { SelectDropdown } from './ui/SelectDropdown';

interface AcademicViewProps {
  currentUser: UserProfile;
  sharedCourses: SharedCourseSchedule[];
  allUsers: UserProfile[];
  reminderPref: ClassReminderPreference;
  onUpdateReminder: (pref: ClassReminderPreference) => void;
  onCourseCreated: (course: SharedCourseSchedule) => void;
  onCourseDeleted: (courseId: string) => void;
  onUpdateStudentClassGroup?: (classGroup: string) => Promise<void>;
}

const ACCENT_KEYS: PageAccent[] = ['indigo', 'violet', 'magenta', 'emerald', 'amber', 'sky'];
const GRADE_KEYS = Object.keys(GRADE_POINTS) as GpaCourseEntry['grade'][];
const COURSE_CLASS_OPTIONS = [...CLASS_GROUPS, 'Semua'];

interface SlotBlock {
  startSlot: number;
  endSlot: number;
  startTime: string;
  endTime: string;
  slotCount: number;
  label: string;
}

function groupContiguousSlots(slots: number[]): SlotBlock[] {
  const sorted = Array.from(new Set(slots))
    .filter((n) => n >= 1 && n <= CLASS_TIME_SLOTS.length)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const blocks: SlotBlock[] = [];
  let start = sorted[0];
  let end = sorted[0];
  const pushBlock = (s: number, e: number) => {
    const sObj = CLASS_TIME_SLOTS[s - 1];
    const eObj = CLASS_TIME_SLOTS[e - 1];
    blocks.push({
      startSlot: s,
      endSlot: e,
      startTime: sObj.start,
      endTime: eObj.end,
      slotCount: e - s + 1,
      label: s === e ? `Jam ${s}` : `Jam ${s}–${e}`,
    });
  };
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    // Respect ISHOMA break between Jam ke-6 (13:00) and Jam ke-7 (13:30)
    if (cur === end + 1 && cur !== 7) {
      end = cur;
    } else {
      pushBlock(start, end);
      start = cur;
      end = cur;
    }
  }
  pushBlock(start, end);
  return blocks;
}

export function AcademicView({
  currentUser,
  sharedCourses,
  allUsers,
  reminderPref,
  onUpdateReminder,
  onCourseCreated,
  onCourseDeleted,
  onUpdateStudentClassGroup,
}: AcademicViewProps) {
  const isDosen = currentUser.role === 'dosen';
  const isStaff = currentUser.role === 'staf' || currentUser.role === 'admin';
  const isStudent = !isDosen && !isStaff;
  const isClassRep = isClassRepAccount(currentUser);

  const getRawCourseId = (id: string) => (id.startsWith('shared_') ? id.slice(7) : id);
  const canClassRepManageCourse = (c: {
    studyProgram?: string;
    batchYear?: string;
    classGroup?: string;
  }) =>
    Boolean(
      isClassRep &&
        currentUser.classGroup &&
        c.studyProgram === currentUser.studyProgram &&
        c.batchYear === currentUser.batchYear &&
        c.classGroup === currentUser.classGroup
    );
  const canEditTimetableItem = (item: TimetableEntry) => {
    if (!item.isShared) return true;
    if (isDosen) return true;
    return canClassRepManageCourse(item);
  };

  const [subTab, setSubTab] = useState<'jadwal' | 'ipk' | 'beban'>('jadwal');
  const [selectedDay, setSelectedDay] = useState<TimetableEntry['day']>('Senin');
  const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
  const [gpaCourses, setGpaCourses] = useState<GpaCourseEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  // Timetable form
  const [showAddClass, setShowAddClass] = useState(false);
  const [courseName, setCourseName] = useState('');
  const [lecturer, setLecturer] = useState('');
  const [room, setRoom] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<'luring' | 'daring'>('luring');
  const [day, setDay] = useState<TimetableEntry['day']>('Senin');
  const [selectedSlots, setSelectedSlots] = useState<number[]>([1, 2]);
  const [startTime, setStartTime] = useState(CLASS_TIME_SLOTS[0].start);
  const [endTime, setEndTime] = useState(CLASS_TIME_SLOTS[1].end);
  const [credits, setCredits] = useState(2);
  const [color, setColor] = useState<PageAccent>('indigo');
  const [targetProdi, setTargetProdi] = useState<string>(
    currentUser.studyProgram && STUDY_PROGRAMS.includes(currentUser.studyProgram as typeof STUDY_PROGRAMS[number])
      ? currentUser.studyProgram
      : STUDY_PROGRAMS[0]
  );
  const [targetBatch, setTargetBatch] = useState<string>(String(new Date().getFullYear()));
  const [targetClassGroup, setTargetClassGroup] = useState<string>('A');
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingPersonalOnly, setEditingPersonalOnly] = useState(false);
  const [formError, setFormError] = useState('');
  const [scheduleNotice, setScheduleNotice] = useState('');
  const [updatingClassGroup, setUpdatingClassGroup] = useState(false);
  const [pushEnabledHere, setPushEnabledHere] = useState(() =>
    Boolean(getSavedPushTokenId(currentUser.uid) && getPushPermission() === 'granted')
  );
  const [pushBusy, setPushBusy] = useState(false);
  const [pushHint, setPushHint] = useState('');

  const handleEnablePushInline = async () => {
    setPushBusy(true);
    setPushHint('');
    try {
      const res = await enablePushNotifications(currentUser);
      setPushEnabledHere(res.ok);
      setPushHint(res.message);
      if (res.ok) setTimeout(() => setPushHint(''), 4500);
    } catch (err) {
      setPushHint(err instanceof Error ? err.message : 'Gagal mengaktifkan notifikasi.');
    } finally {
      setPushBusy(false);
    }
  };

  const getConflictForContext = (
    checkDay: TimetableEntry['day'],
    checkStart: string,
    checkEnd: string,
    checkProdi: string,
    checkBatch: string,
    checkClassGroup: string,
    checkRoom: string,
    checkLecturer: string,
    checkDeliveryMode: 'luring' | 'daring',
    ignoreId: string | null
  ): { course: SharedCourseSchedule; reasons: string[] } | null => {
    const cleanRoomLower = checkRoom.trim().toLowerCase();
    const cleanLecturerLower = checkLecturer.trim().toLowerCase();

    for (const c of sharedCourses) {
      if (ignoreId && c.id === ignoreId) continue;
      if (c.day !== checkDay) continue;
      if (!timesOverlap(checkStart, checkEnd, c.startTime, c.endTime)) continue;

      const reasons: string[] = [];
      const sameClass =
        c.studyProgram === checkProdi &&
        c.batchYear === checkBatch &&
        doClassGroupsOverlap(c.classGroup, checkClassGroup);
      if (sameClass) reasons.push('Kelas bentrok');

      const existingIsDaring = c.deliveryMode === 'daring';
      const sameRoom =
        checkDeliveryMode !== 'daring' &&
        !existingIsDaring &&
        Boolean(cleanRoomLower && c.room.trim().toLowerCase() === cleanRoomLower);
      if (sameRoom) reasons.push(`Ruang ${c.room} terpakai`);

      const sameLecturer = isDosen
        ? c.lecturerId === currentUser.uid
        : Boolean(cleanLecturerLower && c.lecturerName.trim().toLowerCase() === cleanLecturerLower);
      if (sameLecturer) reasons.push('Dosen sedang mengajar');

      if (reasons.length > 0) {
        return { course: c, reasons };
      }
    }
    return null;
  };

  const pickDefaultFreeSlots = (targetDay: TimetableEntry['day']): number[] => {
    const prodi = isDosen ? targetProdi : currentUser.studyProgram;
    const batch = isDosen
      ? targetBatch.trim().replace(/\D/g, '').slice(0, 4) || String(new Date().getFullYear())
      : currentUser.batchYear || String(new Date().getFullYear());
    const cg = isDosen ? targetClassGroup : currentUser.classGroup || 'A';
    const isFree = (slotNum: number) => {
      const s = CLASS_TIME_SLOTS[slotNum - 1];
      return !getConflictForContext(targetDay, s.start, s.end, prodi, batch, cg, '', '', 'luring', null);
    };
    const segments = [
      [1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10],
    ];
    for (const seg of segments) {
      for (let i = 0; i < seg.length - 1; i++) {
        if (isFree(seg[i]) && isFree(seg[i + 1])) return [seg[i], seg[i + 1]];
      }
    }
    const single = CLASS_TIME_SLOTS.find((s) => isFree(s.slot));
    return single ? [single.slot] : [];
  };

  const resetClassForm = (preferredDay?: TimetableEntry['day']) => {
    const nextDay = preferredDay || day;
    const freeSlots = isDosen || isClassRep ? pickDefaultFreeSlots(nextDay) : [1, 2];
    const blocks = groupContiguousSlots(freeSlots);
    setEditingCourseId(null);
    setEditingPersonalOnly(false);
    setFormError('');
    setCourseName('');
    setLecturer('');
    setRoom('');
    setDeliveryMode('luring');
    setSelectedSlots(freeSlots);
    setStartTime(blocks[0]?.startTime || CLASS_TIME_SLOTS[0].start);
    setEndTime(blocks[blocks.length - 1]?.endTime || CLASS_TIME_SLOTS[0].end);
    setCredits(Math.max(1, freeSlots.length));
    setColor('indigo');
  };

  const handleToggleSlot = (slotNum: number) => {
    setFormError('');
    setSelectedSlots((prev) => {
      let next: number[];
      if (editingCourseId) {
        // Editing a single existing session: keep selection contiguous (respecting ISHOMA split)
        if (prev.includes(slotNum)) {
          next = prev.length === 1 ? prev : prev.filter((n) => n !== slotNum);
          // If removing a middle slot breaks contiguity, keep the larger half nearest the start
          if (groupContiguousSlots(next).length > 1) {
            next = groupContiguousSlots(next)[0]
              ? Array.from(
                  { length: groupContiguousSlots(next)[0].endSlot - groupContiguousSlots(next)[0].startSlot + 1 },
                  (_, idx) => groupContiguousSlots(next)[0].startSlot + idx
                )
              : [slotNum];
          }
        } else if (prev.length === 0) {
          next = [slotNum];
        } else {
          const min = Math.min(...prev);
          const max = Math.max(...prev);
          const isAdjLow = slotNum === min - 1 && min !== 7;
          const isAdjHigh = slotNum === max + 1 && slotNum !== 7;
          next = isAdjLow || isAdjHigh ? [...prev, slotNum].sort((a, b) => a - b) : [slotNum];
        }
      } else {
        // Creating: freely pick any combination of slots (e.g. Jam ke-1 AND Jam ke-6 on Monday)
        next = prev.includes(slotNum)
          ? prev.filter((n) => n !== slotNum)
          : [...prev, slotNum].sort((a, b) => a - b);
      }
      const blocks = groupContiguousSlots(next);
      if (blocks.length > 0) {
        setStartTime(blocks[0].startTime);
        setEndTime(blocks[blocks.length - 1].endTime);
        setCredits(Math.max(1, Math.min(8, next.length)));
      }
      return next;
    });
  };

  const startEditClass = (item: TimetableEntry) => {
    if (item.isShared && !canEditTimetableItem(item)) return;
    const rawId = getRawCourseId(item.id);
    const shared = sharedCourses.find((c) => c.id === rawId);
    const nextStart = shared?.startTime || item.startTime;
    const nextEnd = shared?.endTime || item.endTime;
    const matchedStartSlot = findSlotNumberByTime(nextStart, 'start');
    const matchedEndSlot = findSlotNumberByTime(nextEnd, 'end');
    const editingShared = Boolean(shared && (isDosen || (isClassRep && canClassRepManageCourse(shared))));
    const initialSlots =
      matchedStartSlot && matchedEndSlot && matchedEndSlot >= matchedStartSlot
        ? Array.from({ length: matchedEndSlot - matchedStartSlot + 1 }, (_, i) => matchedStartSlot + i)
        : [];

    setFormError('');
    setEditingCourseId(editingShared ? rawId : item.id);
    setEditingPersonalOnly(isClassRep && !item.isShared && !shared);
    setCourseName(shared?.courseName || item.courseName);
    setRoom(shared?.room ?? item.room);
    setDeliveryMode(shared?.deliveryMode || item.deliveryMode || 'luring');
    setDay(shared?.day || item.day);
    setStartTime(nextStart);
    setEndTime(nextEnd);
    setSelectedSlots(initialSlots);
    setCredits(shared?.credits ?? item.credits);
    setColor(shared?.color || item.color);
    if (isDosen) {
      setTargetProdi(shared?.studyProgram || item.studyProgram || targetProdi);
      setTargetBatch(shared?.batchYear || item.batchYear || targetBatch);
      setTargetClassGroup(shared?.classGroup || item.classGroup || 'A');
    } else if (isClassRep && shared) {
      setLecturer(shared.lecturerName || '');
    } else {
      setLecturer(item.lecturer);
    }
    setShowAddClass(true);
  };

  // GPA form
  const [selectedSemester, setSelectedSemester] = useState<number>(1);
  const [gpaCourseName, setGpaCourseName] = useState('');
  const [gpaCredits, setGpaCredits] = useState(3);
  const [gpaGrade, setGpaGrade] = useState<GpaCourseEntry['grade']>('A');

  const cacheKey = `usy_link_academic_${currentUser.uid}`;

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as { timetable: TimetableEntry[]; gpaCourses: GpaCourseEntry[] };
          if (active) {
            setTimetable(parsed.timetable || []);
            setGpaCourses(parsed.gpaCourses || []);
          }
        }
      } catch {
        // ignore bad cache
      }
      try {
        const snap = await getDoc(doc(db, 'users', currentUser.uid, 'academic', 'data'));
        if (snap.exists() && active) {
          const data = snap.data() as AcademicDataDoc;
          const nextTable = Array.isArray(data.timetable) ? data.timetable : [];
          const nextGpa = Array.isArray(data.gpaCourses) ? data.gpaCourses : [];
          setTimetable(nextTable);
          setGpaCourses(nextGpa);
          localStorage.setItem(cacheKey, JSON.stringify({ timetable: nextTable, gpaCourses: nextGpa }));
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `users/${currentUser.uid}/academic/data`);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [currentUser.uid, cacheKey]);

  const persistAcademic = async (nextTable: TimetableEntry[], nextGpa: GpaCourseEntry[]) => {
    setTimetable(nextTable);
    setGpaCourses(nextGpa);
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ timetable: nextTable, gpaCourses: nextGpa }));
    } catch {
      // ignore storage quota
    }
    setSaving(true);
    try {
      await setDoc(doc(db, 'users', currentUser.uid, 'academic', 'data'), {
        uid: currentUser.uid,
        timetable: nextTable.slice(0, 30),
        gpaCourses: nextGpa.slice(0, 60),
        updatedAt: serverTimestamp(),
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${currentUser.uid}/academic/data`);
    } finally {
      setSaving(false);
    }
  };

  const effectiveTargetProdi = isDosen ? targetProdi : currentUser.studyProgram;
  const effectiveTargetBatch = isDosen
    ? targetBatch.trim().replace(/\D/g, '').slice(0, 4) || String(new Date().getFullYear())
    : currentUser.batchYear || String(new Date().getFullYear());
  const effectiveTargetClassGroup = isDosen ? targetClassGroup : currentUser.classGroup || 'A';
  const effectiveFormSharesCourse = isDosen || (isClassRep && !editingPersonalOnly);

  const findScheduleConflict = (
    checkStart: string,
    checkEnd: string
  ): { course: SharedCourseSchedule; reasons: string[] } | null => {
    if (!effectiveFormSharesCourse) return null;
    return getConflictForContext(
      day,
      checkStart,
      checkEnd,
      effectiveTargetProdi,
      effectiveTargetBatch,
      effectiveTargetClassGroup,
      room,
      lecturer,
      deliveryMode,
      editingCourseId
    );
  };

  const slotBlocks = useMemo(() => groupContiguousSlots(selectedSlots), [selectedSlots]);

  const scheduleConflict = useMemo(() => {
    if (!effectiveFormSharesCourse) return null;
    if (slotBlocks.length > 0) {
      for (const b of slotBlocks) {
        const hit = findScheduleConflict(b.startTime, b.endTime);
        if (hit) return hit;
      }
      return null;
    }
    return editingCourseId ? findScheduleConflict(startTime, endTime) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    effectiveFormSharesCourse,
    slotBlocks,
    sharedCourses,
    editingCourseId,
    day,
    startTime,
    endTime,
    effectiveTargetProdi,
    effectiveTargetBatch,
    effectiveTargetClassGroup,
    room,
    lecturer,
    deliveryMode,
    isDosen,
    currentUser.uid,
  ]);

  const slotOccupancy = useMemo(() => {
    const map: Record<number, { course: SharedCourseSchedule; reasons: string[] } | null> = {};
    for (const s of CLASS_TIME_SLOTS) {
      map[s.slot] = effectiveFormSharesCourse ? findScheduleConflict(s.start, s.end) : null;
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    effectiveFormSharesCourse,
    sharedCourses,
    editingCourseId,
    day,
    effectiveTargetProdi,
    effectiveTargetBatch,
    effectiveTargetClassGroup,
    room,
    lecturer,
    deliveryMode,
    isDosen,
    currentUser.uid,
  ]);

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (courseName.trim().length < 2) return;
    if (!effectiveFormSharesCourse && !editingCourseId && timetable.length >= 30) return;

    const cleanName = courseName.trim().slice(0, 60);
    const cleanRoom = room.trim().slice(0, 40);
    const cleanBatch = effectiveTargetBatch;
    const cleanClassLabel = formatClassLabel(effectiveTargetProdi, effectiveTargetClassGroup);
    const effectiveLecturerName = isDosen
      ? currentUser.displayName.slice(0, 80)
      : lecturer.trim().slice(0, 80) || currentUser.displayName.slice(0, 80);

    const isEditing = Boolean(editingCourseId);

    if (!effectiveFormSharesCourse) {
      if (startTime >= endTime) {
        setFormError('Jam selesai harus lebih besar dari jam mulai.');
        return;
      }
      const cleanCredits = isStaff ? 1 : Math.max(1, Math.min(8, Math.round(Number(credits) || 2)));
      const id = editingCourseId || makeSafeId('cls');
      const entry: TimetableEntry = {
        id,
        courseName: cleanName,
        lecturer: lecturer.trim().slice(0, 60),
        room: cleanRoom,
        day,
        startTime,
        endTime,
        credits: cleanCredits,
        color,
        ...(!isStaff ? { deliveryMode } : {}),
      };
      const next = (
        isEditing ? timetable.map((item) => (item.id === id ? entry : item)) : [...timetable, entry]
      ).sort((a, b) => a.startTime.localeCompare(b.startTime));
      await persistAcademic(next, gpaCourses);
      resetClassForm(day);
      setSelectedDay(day);
      setShowAddClass(false);
      return;
    }

    const blocksToSave: Array<{
      startTime: string;
      endTime: string;
      credits: number;
      label: string;
    }> =
      slotBlocks.length > 0
        ? slotBlocks.map((b) => ({
            startTime: b.startTime,
            endTime: b.endTime,
            credits:
              slotBlocks.length === 1
                ? Math.max(1, Math.min(8, Math.round(Number(credits) || b.slotCount)))
                : Math.max(1, Math.min(8, b.slotCount)),
            label: b.label,
          }))
        : isEditing && startTime < endTime
        ? [
            {
              startTime,
              endTime,
              credits: Math.max(1, Math.min(8, Math.round(Number(credits) || 2))),
              label: formatSlotRangeLabel(startTime, endTime) || `${startTime}–${endTime}`,
            },
          ]
        : [];

    if (blocksToSave.length === 0) {
      setFormError('Pilih minimal satu slot jam kuliah terlebih dahulu.');
      return;
    }

    if (scheduleConflict) {
      setFormError(
        `Tidak bisa disimpan: ${scheduleConflict.reasons.join(', ')} dengan "${scheduleConflict.course.courseName}" (${scheduleConflict.course.startTime}–${scheduleConflict.course.endTime}).`
      );
      return;
    }

    const savedIds: string[] = [];
    const newPersonalEntries: TimetableEntry[] = [];
    const firstId = editingCourseId || makeSafeId('cls');
    const existingShared = isEditing ? sharedCourses.find((c) => c.id === firstId) : undefined;

    try {
      for (let i = 0; i < blocksToSave.length; i++) {
        const block = blocksToSave[i];
        const id = i === 0 && isEditing ? firstId : makeSafeId('cls');
        savedIds.push(id);

        if (isDosen) {
          newPersonalEntries.push({
            id,
            courseName: cleanName,
            lecturer: `${cleanClassLabel} · Angkatan ${cleanBatch}`,
            room: cleanRoom,
            day,
            startTime: block.startTime,
            endTime: block.endTime,
            credits: block.credits,
            color,
            studyProgram: effectiveTargetProdi,
            batchYear: cleanBatch,
            classGroup: effectiveTargetClassGroup,
            deliveryMode,
            isShared: true,
          });
        }

        if (i === 0 && isEditing && existingShared) {
          await updateDoc(doc(db, 'courses', id), {
            courseName: cleanName,
            lecturerName: effectiveLecturerName,
            studyProgram: effectiveTargetProdi,
            batchYear: cleanBatch,
            classGroup: effectiveTargetClassGroup,
            room: cleanRoom,
            deliveryMode,
            day,
            startTime: block.startTime,
            endTime: block.endTime,
            credits: block.credits,
            color,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'courses', id), {
            courseName: cleanName,
            lecturerId: currentUser.uid,
            lecturerName: effectiveLecturerName,
            studyProgram: effectiveTargetProdi,
            batchYear: cleanBatch,
            classGroup: effectiveTargetClassGroup,
            room: cleanRoom,
            deliveryMode,
            day,
            startTime: block.startTime,
            endTime: block.endTime,
            credits: block.credits,
            color,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const savedShared: SharedCourseSchedule = {
          id,
          courseName: cleanName,
          lecturerId: i === 0 && existingShared ? existingShared.lecturerId : currentUser.uid,
          lecturerName: effectiveLecturerName,
          studyProgram: effectiveTargetProdi,
          batchYear: cleanBatch,
          classGroup: effectiveTargetClassGroup,
          room: cleanRoom,
          deliveryMode,
          day,
          startTime: block.startTime,
          endTime: block.endTime,
          credits: block.credits,
          color,
          ...(i === 0 && existingShared?.createdAt ? { createdAt: existingShared.createdAt } : {}),
        };
        onCourseCreated(savedShared);
      }

      if (isDosen && newPersonalEntries.length > 0) {
        const replacedId = isEditing ? firstId : null;
        const baseList = replacedId ? timetable.filter((item) => item.id !== replacedId) : timetable;
        const nextPersonal = [...baseList, ...newPersonalEntries].sort((a, b) =>
          a.startTime.localeCompare(b.startTime)
        );
        await persistAcademic(nextPersonal, gpaCourses);
      }

      // Notify matching verified classmates (1 combined notification batch)
      const matchingStudents = allUsers.filter((u) => {
        if (u.uid === currentUser.uid) return false;
        if (u.role !== 'mahasiswa' || u.verificationStatus !== 'verified') return false;
        if (u.studyProgram !== effectiveTargetProdi) return false;
        if (u.batchYear !== cleanBatch) return false;
        return doesCourseMatchStudentClass(effectiveTargetClassGroup, u.classGroup);
      });
      const combinedTimeLabel = blocksToSave
        .map((b) => `${b.label} (${b.startTime}–${b.endTime})`)
        .join(' & ');
      const modeLabel = deliveryMode === 'daring' ? 'Daring' : 'Luring';
      const roomNotifLabel =
        deliveryMode === 'daring'
          ? cleanRoom
            ? `Daring (${cleanRoom})`
            : 'Daring'
          : cleanRoom
          ? `${cleanRoom} · ${modeLabel}`
          : modeLabel;
      const notifTitle = isEditing
        ? `Perubahan Jadwal: ${cleanName} (${cleanClassLabel})`
        : `Jadwal Baru: ${cleanName} (${cleanClassLabel})`;
      const notifBody = `${day}, ${combinedTimeLabel} · ${roomNotifLabel} oleh ${
        isClassRep ? `${currentUser.displayName} (Ketua Tingkat)` : currentUser.displayName
      }.`;
      if (matchingStudents.length > 0) {
        await dispatchNotifications({
          recipientIds: matchingStudents.map((s) => s.uid),
          sender: currentUser,
          type: 'class_schedule',
          title: notifTitle,
          body: notifBody,
          targetType: 'academic',
          targetId: savedIds[0],
        });
      }

      // External Web Push (Worker currently authorizes dosen/admin senders)
      if (isDosen) {
        triggerClassSchedulePush({
          action: isEditing ? 'updated' : 'created',
          courseId: savedIds[0],
          courseName: cleanName,
          studyProgram: effectiveTargetProdi,
          batchYear: cleanBatch,
          classGroup: effectiveTargetClassGroup,
          day,
          startTime: blocksToSave[0].startTime,
          endTime: blocksToSave[blocksToSave.length - 1].endTime,
          room: roomNotifLabel,
        }).catch(() => {});
      }

      const sessionText = blocksToSave.length > 1 ? ` (${blocksToSave.length} sesi)` : '';
      setScheduleNotice(
        matchingStudents.length > 0
          ? `${isEditing ? 'Perubahan tersinkron' : 'Tersinkron'}${sessionText} ke ${matchingStudents.length} mahasiswa ${cleanClassLabel} (${cleanBatch}).`
          : `Jadwal ${cleanClassLabel} (${cleanBatch})${sessionText} ${isEditing ? 'diperbarui' : 'diterbitkan'}.`
      );
      setTimeout(() => setScheduleNotice(''), 4000);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `courses/${savedIds[0] || firstId}`);
    }

    resetClassForm(day);
    setSelectedDay(day);
    setShowAddClass(false);
  };

  const handleDeleteClass = async (id: string, isSharedDoc?: boolean) => {
    const rawId = getRawCourseId(id);
    const inPersonal = timetable.some((c) => c.id === id || c.id === rawId);
    if (inPersonal) {
      await persistAcademic(
        timetable.filter((c) => c.id !== id && c.id !== rawId),
        gpaCourses
      );
    }
    if (isDosen || (isClassRep && isSharedDoc)) {
      try {
        await deleteDoc(doc(db, 'courses', rawId));
        onCourseDeleted(rawId);
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `courses/${rawId}`);
      }
    }
  };

  const handleAddGpaCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gpaCourseName.trim() || gpaCourses.length >= 60) return;
    const entry: GpaCourseEntry = {
      id: makeSafeId('mk'),
      semester: selectedSemester,
      courseName: gpaCourseName.trim().slice(0, 60),
      credits: Math.max(1, Math.min(8, Number(gpaCredits) || 3)),
      grade: gpaGrade,
    };
    await persistAcademic(timetable, [...gpaCourses, entry]);
    setGpaCourseName('');
  };

  const handleDeleteGpaCourse = async (id: string) => {
    await persistAcademic(
      timetable,
      gpaCourses.filter((c) => c.id !== id)
    );
  };

  const matchedSharedEntries = useMemo<TimetableEntry[]>(() => {
    if (!isStudent) return [];
    const personalIds = new Set(timetable.map((t) => t.id));
    return sharedCourses
      .filter((c) => {
        if (personalIds.has(c.id)) return false;
        if (c.studyProgram !== currentUser.studyProgram) return false;
        if (currentUser.batchYear && c.batchYear !== currentUser.batchYear) return false;
        return doesCourseMatchStudentClass(c.classGroup, currentUser.classGroup);
      })
      .map((c) => ({
        id: `shared_${c.id}`,
        courseName: c.courseName,
        lecturer: `${c.lecturerName} · ${formatClassLabel(c.studyProgram, c.classGroup)}`,
        room: c.room,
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
      }));
  }, [isStudent, sharedCourses, timetable, currentUser.studyProgram, currentUser.batchYear, currentUser.classGroup]);

  const effectiveTimetable = useMemo(
    () =>
      [...timetable, ...matchedSharedEntries].sort((a, b) =>
        a.startTime.localeCompare(b.startTime)
      ),
    [timetable, matchedSharedEntries]
  );

  const totalWeeklyCredits = useMemo(
    () => effectiveTimetable.reduce((sum, item) => sum + (item.credits || 0), 0),
    [effectiveTimetable]
  );

  const teachingByDay = useMemo(
    () =>
      WEEK_DAYS.map((d) => {
        const items = effectiveTimetable
          .filter((item) => item.day === d)
          .sort((a, b) => a.startTime.localeCompare(b.startTime));
        const sks = items.reduce((s, item) => s + (item.credits || 0), 0);
        return { day: d, items, sks };
      }),
    [effectiveTimetable]
  );

  const activeTeachingDays = useMemo(
    () => teachingByDay.filter((entry) => entry.items.length > 0).length,
    [teachingByDay]
  );

  const maxDailySks = useMemo(
    () => Math.max(1, ...teachingByDay.map((entry) => entry.sks)),
    [teachingByDay]
  );

  const gpaStats = useMemo(() => {
    const calc = (list: GpaCourseEntry[]) => {
      const totalSks = list.reduce((s, c) => s + c.credits, 0);
      if (totalSks === 0) return { sks: 0, gpa: 0 };
      const points = list.reduce((s, c) => s + c.credits * (GRADE_POINTS[c.grade] ?? 0), 0);
      return { sks: totalSks, gpa: points / totalSks };
    };
    const cumulative = calc(gpaCourses);
    const semList = gpaCourses.filter((c) => c.semester === selectedSemester);
    const semester = calc(semList);
    return { cumulative, semester, semList };
  }, [gpaCourses, selectedSemester]);

  const semesters = useMemo(() => {
    const set = new Set<number>([1, 2, 3, 4, selectedSemester]);
    gpaCourses.forEach((c) => set.add(c.semester));
    return Array.from(set).sort((a, b) => a - b);
  }, [gpaCourses, selectedSemester]);

  const dayClasses = useMemo(
    () =>
      effectiveTimetable
        .filter((item) => item.day === selectedDay)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [effectiveTimetable, selectedDay]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            {isDosen ? 'Ruang Mengajar' : isStaff ? 'Agenda Kerja' : 'Ruang Akademik'}
          </h1>
          <p className="text-xs sm:text-sm text-[#585E75] dark:text-[#9AA1BA]">
            {isDosen
              ? 'Jadwal mengajar mingguan dan rekap beban SKS kelas yang Anda ampu.'
              : isStaff
              ? 'Jadwal kegiatan, rapat, dan layanan unit kerja Anda.'
              : 'Jadwal kuliah mingguan dan kalkulator IPK pribadi tersinkron gratis.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D7A58] dark:text-[#7CD7B3]">
              <Save className="w-3.5 h-3.5" />
              Tersimpan
            </span>
          )}
          {!isStaff && (
            <div className="inline-flex p-1 rounded-xl bg-[#ECEEF5] dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D]">
              <button
                type="button"
                onClick={() => setSubTab('jadwal')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  subTab === 'jadwal'
                    ? 'bg-white dark:bg-[#23283B] text-[#3E4095] dark:text-[#C7CCFF] shadow-xs'
                    : 'text-[#585E75] dark:text-[#9AA1BA]'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                Jadwal
              </button>
              {isStudent ? (
                <button
                  type="button"
                  onClick={() => setSubTab('ipk')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    subTab === 'ipk'
                      ? 'bg-white dark:bg-[#23283B] text-[#673A94] dark:text-[#E2C2FF] shadow-xs'
                      : 'text-[#585E75] dark:text-[#9AA1BA]'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" />
                  IPK &amp; SKS
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSubTab('beban')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    subTab === 'beban'
                      ? 'bg-white dark:bg-[#23283B] text-[#673A94] dark:text-[#E2C2FF] shadow-xs'
                      : 'text-[#585E75] dark:text-[#9AA1BA]'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  Beban SKS
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div className="h-64 rounded-2xl bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] animate-pulse" />
      ) : subTab === 'jadwal' ? (
        <div className="space-y-4">
          {scheduleNotice && (
            <div className="px-4 py-2.5 rounded-xl bg-[#2E7D5E]/10 border border-[#2E7D5E]/25 text-xs font-semibold text-[#1D7A58] dark:text-[#7CD7B3]">
              {scheduleNotice}
            </div>
          )}

          {/* Compact Reminder & Student Class Bar */}
          {!isStaff && (
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing className="w-4 h-4 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold">Pengingat Kelas Mendatang</div>
                  <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                    {reminderPref.mode === 'off'
                      ? 'Nonaktif'
                      : reminderPref.mode === 'custom_time'
                      ? `Sehari sebelumnya pukul ${reminderPref.specificTime || '19:00'}`
                      : reminderPref.mode === '24h'
                      ? '1 hari sebelumnya'
                      : reminderPref.mode === '6h'
                      ? '6 jam sebelumnya'
                      : reminderPref.mode === '1h'
                      ? '1 jam sebelumnya'
                      : '30 menit sebelumnya'}
                  </div>
                </div>
              </div>
              <div
                className={
                  reminderPref.mode === 'custom_time'
                    ? 'grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:items-center'
                    : 'w-full sm:w-auto'
                }
              >
                <SelectDropdown
                  value={reminderPref.mode}
                  onChange={(v) =>
                    onUpdateReminder({
                      ...reminderPref,
                      mode: v as ClassReminderMode,
                    })
                  }
                  size="sm"
                  ariaLabel="Atur Pengingat Kelas"
                  className="w-full sm:w-44"
                  buttonClassName="bg-[#FAFBFD] dark:bg-[#0F121D] h-9 w-full"
                  options={[
                    { value: 'off', label: 'Nonaktif' },
                    { value: '24h', label: '1 hari sebelum' },
                    { value: '6h', label: '6 jam sebelum' },
                    { value: '1h', label: '1 jam sebelum' },
                    { value: '30m', label: '30 menit sebelum' },
                    { value: 'custom_time', label: 'Jam spesifik (H-1)' },
                  ]}
                />
                {reminderPref.mode === 'custom_time' && (
                  <input
                    type="time"
                    value={reminderPref.specificTime || '19:00'}
                    onChange={(e) =>
                      onUpdateReminder({
                        ...reminderPref,
                        specificTime: e.target.value || '19:00',
                      })
                    }
                    className="h-9 w-full sm:w-28 px-2.5 text-xs font-mono rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#FAFBFD] dark:bg-[#0F121D]"
                  />
                )}
              </div>
            </div>
          )}

          {isStudent && (!pushEnabledHere || pushHint) && (
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="text-xs text-[#4F556D] dark:text-[#AEB4CC] leading-snug">
                <span className="font-bold text-[#111322] dark:text-[#F1F3FA]">Notifikasi Push Jadwal:</span>{' '}
                {pushHint || 'Aktifkan agar kabar perubahan jadwal dari dosen langsung muncul di perangkat Anda.'}
              </div>
              {!pushEnabledHere && (
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleEnablePushInline()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  {pushBusy ? 'Mengaktifkan...' : 'Aktifkan notifikasi'}
                </button>
              )}
            </div>
          )}

          {isStudent && isClassRep && (
            <div className="bg-[#673A94]/[0.07] dark:bg-[#673A94]/20 border border-[#673A94]/25 rounded-2xl p-3.5 text-xs text-[#4B2770] dark:text-[#DEC5FB] leading-snug">
              <span className="font-bold">Mode Ketua Tingkat:</span>{' '}
              Anda dapat mengatur jadwal kelas{' '}
              <span className="font-semibold">
                {formatClassLabel(formatStudyProgramLabel(currentUser.studyProgram), currentUser.classGroup || 'A')}
                {currentUser.batchYear ? ` · Angkatan ${currentUser.batchYear}` : ''}
              </span>{' '}
              agar otomatis tampil di akun seluruh teman sekelas. Jadwal gabungan lintas kelas tetap dikunci oleh dosen.
            </div>
          )}

          {isStudent && !isClassRep && onUpdateStudentClassGroup && (
            <div className="bg-[#3E4095]/[0.06] dark:bg-[#3E4095]/20 border border-[#3E4095]/20 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="text-xs text-[#2D2F73] dark:text-[#D5D8FF] leading-snug">
                <span className="font-bold">Sinkronisasi Jadwal Dosen:</span>{' '}
                Menampilkan jadwal {formatClassLabel(formatStudyProgramLabel(currentUser.studyProgram), currentUser.classGroup || 'A')}
                {currentUser.batchYear ? ` · Angkatan ${currentUser.batchYear}` : ''}.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-semibold text-[#4F556D] dark:text-[#AEB4CC]">Kelas:</span>
                <SelectDropdown
                  value={currentUser.classGroup || 'A'}
                  onChange={async (val) => {
                    setUpdatingClassGroup(true);
                    try {
                      await onUpdateStudentClassGroup(val);
                    } finally {
                      setUpdatingClassGroup(false);
                    }
                  }}
                  size="sm"
                  ariaLabel="Pilih Kelas Mahasiswa"
                  buttonClassName="bg-white dark:bg-[#151824]"
                  options={CLASS_GROUPS.map((g) => ({ value: g, label: `Kelas ${g}` }))}
                />
                {updatingClassGroup && <span className="text-[11px] text-[#69708A]">...</span>}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4">
            <div className="flex items-center gap-5 text-sm">
              <div>
                <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                  {isDosen ? 'Kelas / MK' : isStaff ? 'Total Agenda' : 'Mata Kuliah'}
                </div>
                <div className="font-mono font-bold text-lg tabular-nums">{effectiveTimetable.length}</div>
              </div>
              {!isStaff && (
                <>
                  <div className="h-8 w-px bg-[#E4E7F0] dark:bg-[#262B3D]" />
                  <div>
                    <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                      {isDosen ? 'Beban SKS' : 'Total SKS'}
                    </div>
                    <div className="font-mono font-bold text-lg tabular-nums">{totalWeeklyCredits}</div>
                  </div>
                </>
              )}
              {isStaff && (
                <>
                  <div className="h-8 w-px bg-[#E4E7F0] dark:bg-[#262B3D]" />
                  <div>
                    <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">Hari Aktif</div>
                    <div className="font-mono font-bold text-lg tabular-nums">{activeTeachingDays}</div>
                  </div>
                </>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {isClassRep && (
                <button
                  type="button"
                  onClick={() => {
                    resetClassForm();
                    setEditingPersonalOnly(true);
                    setDay(selectedDay);
                    setShowAddClass(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Catatan Pribadi
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!showAddClass) {
                    setDay(selectedDay);
                    resetClassForm(selectedDay);
                  } else {
                    resetClassForm(selectedDay);
                  }
                  setShowAddClass((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {isDosen
                  ? 'Tambah Kelas'
                  : isClassRep
                  ? 'Tambah Jadwal Kelas'
                  : isStaff
                  ? 'Tambah Agenda'
                  : 'Tambah Catatan Pribadi'}
              </button>
            </div>
          </div>

          {showAddClass && (
            <form
              onSubmit={handleAddClass}
              className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold">
                  {editingCourseId
                    ? isDosen
                      ? 'Ubah Jadwal Mengajar'
                      : isClassRep && !editingPersonalOnly
                      ? 'Ubah Jadwal Kelas'
                      : isStaff
                      ? 'Ubah Agenda Kerja'
                      : 'Ubah Catatan Pribadi'
                    : isDosen
                    ? 'Tambah Jadwal Mengajar'
                    : isClassRep && !editingPersonalOnly
                    ? 'Tambah Jadwal Kelas'
                    : isStaff
                    ? 'Tambah Agenda Kerja'
                    : 'Tambah Catatan Pribadi'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    resetClassForm();
                    setShowAddClass(false);
                  }}
                  className="p-1 text-[#69708A] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  placeholder={isStaff ? 'Nama kegiatan / rapat' : 'Nama mata kuliah'}
                  className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                />
                {!isDosen ? (
                  <input
                    type="text"
                    maxLength={60}
                    value={lecturer}
                    onChange={(e) => setLecturer(e.target.value)}
                    placeholder={
                      isStaff
                        ? 'Penanggung jawab / catatan (opsional)'
                        : isClassRep && !editingPersonalOnly
                        ? 'Nama dosen pengampu'
                        : 'Keterangan / catatan pribadi (opsional)'
                    }
                    className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                  />
                ) : (
                  <input
                    type="text"
                    maxLength={40}
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    placeholder={
                      deliveryMode === 'daring'
                        ? 'Platform / link singkat (mis. Zoom / Meet)'
                        : 'Ruang / Gedung (mis. R.204)'
                    }
                    className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                  />
                )}

                {!isStaff && (
                  <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#A4AAC2] mr-1">
                      Metode:
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeliveryMode('luring')}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                        deliveryMode === 'luring'
                          ? 'bg-[#3E4095] dark:bg-[#673A94] border-[#3E4095] dark:border-[#673A94] text-white'
                          : 'bg-[#F6F7FA] dark:bg-[#0F121D] border-[#DCE0EC] dark:border-[#2C3247] text-[#4F556D] dark:text-[#AEB4CC]'
                      }`}
                    >
                      Luring (Tatap Muka)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryMode('daring')}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                        deliveryMode === 'daring'
                          ? 'bg-[#0284C7] border-[#0284C7] text-white'
                          : 'bg-[#F6F7FA] dark:bg-[#0F121D] border-[#DCE0EC] dark:border-[#2C3247] text-[#4F556D] dark:text-[#AEB4CC]'
                      }`}
                    >
                      Daring (Online)
                    </button>
                  </div>
                )}

                {isDosen && (
                  <>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-[#585E75] dark:text-[#A4AAC2]">
                        Program Studi
                      </label>
                      <SelectDropdown
                        value={targetProdi}
                        onChange={setTargetProdi}
                        size="sm"
                        ariaLabel="Program Studi Kelas"
                        options={STUDY_PROGRAMS.map((p) => ({ value: p, label: p }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-[#585E75] dark:text-[#A4AAC2]">
                        Angkatan
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={4}
                        value={targetBatch}
                        onChange={(e) => setTargetBatch(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="2024"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="block text-[11px] font-semibold text-[#585E75] dark:text-[#A4AAC2]">
                        Kelas (bisa pilih lebih dari satu untuk kelas gabungan, mis. A &amp; B)
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {COURSE_CLASS_OPTIONS.map((g) => {
                          const selectedList = parseClassGroups(targetClassGroup);
                          const isAll = targetClassGroup === 'Semua';
                          const active = g === 'Semua' ? isAll : !isAll && selectedList.includes(g);
                          return (
                            <button
                              key={g}
                              type="button"
                              onClick={() => {
                                if (g === 'Semua') {
                                  setTargetClassGroup('Semua');
                                  return;
                                }
                                const base = isAll ? [] : selectedList;
                                const next = base.includes(g)
                                  ? base.filter((x) => x !== g)
                                  : [...base, g];
                                if (next.length === 0) return;
                                const candidate = formatClassGroupValue(next);
                                if (candidate.length <= 40) {
                                  setTargetClassGroup(candidate);
                                }
                              }}
                              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#3E4095] dark:bg-[#673A94] border-[#3E4095] dark:border-[#673A94] text-white'
                                  : 'bg-[#F6F7FA] dark:bg-[#0F121D] border-[#DCE0EC] dark:border-[#2C3247] text-[#4F556D] dark:text-[#AEB4CC] hover:border-[#3E4095] dark:hover:border-[#673A94]'
                              }`}
                            >
                              {g === 'Semua' ? 'Semua Kelas' : `Kelas ${g}`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#673A94]/[0.06] dark:bg-[#673A94]/20 text-xs text-[#4B2770] dark:text-[#DEC5FB]">
                      Otomatis muncul di tab Akademik &amp; mengirim pemberitahuan ke mahasiswa{' '}
                      <span className="font-bold">
                        {formatClassLabel(targetProdi, targetClassGroup)} · Angkatan {targetBatch || '—'}
                      </span>{' '}
                      ({deliveryMode === 'daring' ? 'Daring' : 'Luring'}).
                    </div>
                  </>
                )}

                {isClassRep && !editingPersonalOnly && (
                  <div className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#673A94]/[0.06] dark:bg-[#673A94]/20 text-xs text-[#4B2770] dark:text-[#DEC5FB]">
                    Berlaku untuk seluruh kelas{' '}
                    <span className="font-bold">
                      {formatClassLabel(effectiveTargetProdi, effectiveTargetClassGroup)} · Angkatan {effectiveTargetBatch}
                    </span>{' '}
                    ({deliveryMode === 'daring' ? 'Daring' : 'Luring'}).
                  </div>
                )}

                {!isDosen && (
                  <input
                    type="text"
                    maxLength={40}
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    placeholder={
                      isStaff
                        ? 'Lokasi / ruangan (mis. Ruang Rapat)'
                        : deliveryMode === 'daring'
                        ? 'Platform / link singkat (mis. Zoom / Meet)'
                        : 'Ruang / Gedung (mis. R.204)'
                    }
                    className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                  />
                )}
                <SelectDropdown
                  value={day}
                  onChange={(v) => {
                    setDay(v as TimetableEntry['day']);
                    setFormError('');
                  }}
                  size="sm"
                  ariaLabel="Hari"
                  options={WEEK_DAYS.map((d) => ({ value: d, label: d }))}
                />
                {effectiveFormSharesCourse ? (
                  <div className="sm:col-span-2 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#585E75] dark:text-[#A4AAC2]">
                        {editingCourseId
                          ? 'Pilih slot jam (mode ubah 1 sesi)'
                          : 'Pilih slot jam (bisa pilih terpisah, mis. Jam 1 & Jam 6)'}
                      </span>
                      <span className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                        50 menit/jam
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {CLASS_TIME_SLOTS.slice(0, 6).map((s) => {
                        const selected = selectedSlots.includes(s.slot);
                        const conflict = slotOccupancy[s.slot];
                        const disabled = Boolean(conflict && !selected);
                        return (
                          <button
                            key={s.slot}
                            type="button"
                            disabled={disabled}
                            onClick={() => handleToggleSlot(s.slot)}
                            title={
                              conflict
                                ? `${conflict.reasons.join(', ')} — ${conflict.course.courseName} (${conflict.course.lecturerName})`
                                : `${s.label} (${s.start}–${s.end})`
                            }
                            className={`px-2.5 py-2 rounded-xl border text-left transition-colors ${
                              selected
                                ? 'bg-[#3E4095] dark:bg-[#673A94] border-[#3E4095] dark:border-[#673A94] text-white cursor-pointer'
                                : disabled
                                ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200/80 dark:border-rose-900/50 text-rose-500/80 dark:text-rose-300/70 cursor-not-allowed'
                                : 'bg-[#F6F7FA] dark:bg-[#0F121D] border-[#DCE0EC] dark:border-[#2C3247] text-[#111322] dark:text-[#F1F3FA] hover:border-[#3E4095] dark:hover:border-[#673A94] cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-bold">{s.label}</span>
                              {conflict && !selected && (
                                <span className="text-[10px] font-semibold">Terisi</span>
                              )}
                            </div>
                            <div
                              className={`text-[11px] font-mono tabular-nums ${
                                selected ? 'text-white/85' : 'text-[#69708A] dark:text-[#8F96B2]'
                              }`}
                            >
                              {s.start}–{s.end}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2 py-0.5 text-[11px] font-medium text-[#69708A] dark:text-[#8F96B2]">
                      <span className="flex-1 h-px bg-[#E4E7F0] dark:bg-[#262B3D]" />
                      <span>{ISHOMA_BREAK_LABEL}</span>
                      <span className="flex-1 h-px bg-[#E4E7F0] dark:bg-[#262B3D]" />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {CLASS_TIME_SLOTS.slice(6).map((s) => {
                        const selected = selectedSlots.includes(s.slot);
                        const conflict = slotOccupancy[s.slot];
                        const disabled = Boolean(conflict && !selected);
                        return (
                          <button
                            key={s.slot}
                            type="button"
                            disabled={disabled}
                            onClick={() => handleToggleSlot(s.slot)}
                            title={
                              conflict
                                ? `${conflict.reasons.join(', ')} — ${conflict.course.courseName} (${conflict.course.lecturerName})`
                                : `${s.label} (${s.start}–${s.end})`
                            }
                            className={`px-2.5 py-2 rounded-xl border text-left transition-colors ${
                              selected
                                ? 'bg-[#3E4095] dark:bg-[#673A94] border-[#3E4095] dark:border-[#673A94] text-white cursor-pointer'
                                : disabled
                                ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200/80 dark:border-rose-900/50 text-rose-500/80 dark:text-rose-300/70 cursor-not-allowed'
                                : 'bg-[#F6F7FA] dark:bg-[#0F121D] border-[#DCE0EC] dark:border-[#2C3247] text-[#111322] dark:text-[#F1F3FA] hover:border-[#3E4095] dark:hover:border-[#673A94] cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-bold">{s.label}</span>
                              {conflict && !selected && (
                                <span className="text-[10px] font-semibold">Terisi</span>
                              )}
                            </div>
                            <div
                              className={`text-[11px] font-mono tabular-nums ${
                                selected ? 'text-white/85' : 'text-[#69708A] dark:text-[#8F96B2]'
                              }`}
                            >
                              {s.start}–{s.end}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="text-[11px] text-[#585E75] dark:text-[#9AA1BA]">
                      {slotBlocks.length === 0 ? (
                        editingCourseId ? (
                          <span>
                            Jam tersimpan saat ini:{' '}
                            <strong className="font-mono text-[#111322] dark:text-[#F1F3FA]">
                              {startTime}–{endTime}
                            </strong>{' '}
                            (pilih slot di atas jika ingin memindahkan).
                          </span>
                        ) : (
                          <span>Belum ada slot dipilih. Ketuk salah satu jam yang kosong di atas.</span>
                        )
                      ) : slotBlocks.length === 1 ? (
                        <span>
                          Slot terpilih:{' '}
                          <strong className="font-mono text-[#111322] dark:text-[#F1F3FA]">
                            {slotBlocks[0].label} ({slotBlocks[0].startTime}–{slotBlocks[0].endTime})
                          </strong>
                        </span>
                      ) : (
                        <span>
                          {slotBlocks.length} sesi terpisah:{' '}
                          <strong className="font-mono text-[#111322] dark:text-[#F1F3FA]">
                            {slotBlocks
                              .map((b) => `${b.label} (${b.startTime}–${b.endTime})`)
                              .join(' · ')}
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className={`flex items-center gap-2 ${isStaff ? 'sm:col-span-2' : ''}`}>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => {
                        setStartTime(e.target.value);
                        setFormError('');
                      }}
                      className="flex-1 px-3 py-2 text-sm font-mono rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                    />
                    <span className="text-xs text-[#69708A]">s/d</span>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => {
                        setEndTime(e.target.value);
                        setFormError('');
                      }}
                      className="flex-1 px-3 py-2 text-sm font-mono rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                    />
                  </div>
                )}
                {!isStaff && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={slotBlocks.length > 1 ? selectedSlots.length : credits}
                      disabled={effectiveFormSharesCourse && slotBlocks.length > 1}
                      onChange={(e) => setCredits(Number(e.target.value))}
                      placeholder="SKS"
                      className="w-24 px-3 py-2 text-sm font-mono rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] disabled:opacity-60"
                    />
                    <span className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                      {effectiveFormSharesCourse && slotBlocks.length > 1
                        ? 'SKS total otomatis dibagi per sesi'
                        : 'SKS'}
                    </span>
                  </div>
                )}
              </div>

              {effectiveFormSharesCourse && scheduleConflict && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Jadwal bentrok — tidak dapat disimpan</div>
                    <div>
                      {scheduleConflict.reasons.join(' · ')} dengan{' '}
                      <span className="font-semibold">{scheduleConflict.course.courseName}</span> (
                      {scheduleConflict.course.day}, {scheduleConflict.course.startTime}–{scheduleConflict.course.endTime}
                      {scheduleConflict.course.room ? ` · ${scheduleConflict.course.room}` : ''} ·{' '}
                      {scheduleConflict.course.lecturerName}).
                    </div>
                  </div>
                </div>
              )}

              {formError && !scheduleConflict && (
                <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs font-medium text-rose-700 dark:text-rose-200">
                  {formError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#585E75] dark:text-[#9AA1BA]">Warna:</span>
                  {ACCENT_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setColor(key)}
                      title={ACCENT_SWATCHES[key].label}
                      className={`w-6 h-6 rounded-full ${ACCENT_SWATCHES[key].bg} cursor-pointer transition-transform ${
                        color === key ? 'ring-2 ring-offset-2 ring-[#673A94] scale-110' : 'opacity-70'
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={
                    saving ||
                    Boolean(effectiveFormSharesCourse && scheduleConflict) ||
                    Boolean(effectiveFormSharesCourse && !editingCourseId && slotBlocks.length === 0)
                  }
                  className="px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {saving ? 'Menyimpan...' : editingCourseId ? 'Simpan Perubahan' : 'Simpan ke Jadwal'}
                </button>
              </div>
            </form>
          )}

          {/* Mobile day picker */}
          <div className="flex flex-wrap items-center gap-1.5 lg:hidden">
            {WEEK_DAYS.map((d) => {
              const count = effectiveTimetable.filter((c) => c.day === d).length;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedDay(d)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedDay === d
                      ? 'bg-[#3E4095] dark:bg-[#673A94] text-white'
                      : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC]'
                  }`}
                >
                  {d}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>

          {/* Mobile day list */}
          <div className="space-y-2.5 lg:hidden">
            {dayClasses.length === 0 ? (
              <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-6 text-center text-sm text-[#585E75] dark:text-[#9AA1BA]">
                {isDosen
                  ? `Tidak ada jadwal mengajar pada hari ${selectedDay}.`
                  : isStaff
                  ? `Tidak ada agenda kerja pada hari ${selectedDay}.`
                  : `Tidak ada jadwal kuliah pada hari ${selectedDay}.`}
              </div>
            ) : (
              dayClasses.map((item) => {
                const sw = ACCENT_SWATCHES[item.color] || ACCENT_SWATCHES.indigo;
                const readOnlyShared = !canEditTimetableItem(item);
                const slotBadge = formatSlotRangeLabel(item.startTime, item.endTime);
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-4 flex items-start justify-between gap-3 ${sw.soft} ${sw.border}`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className={`text-xs font-mono font-semibold tabular-nums ${sw.text}`}>
                        {slotBadge ? `${slotBadge} · ` : ''}
                        {item.startTime} – {item.endTime}
                        {!isStaff ? ` · ${item.credits} SKS` : ''}
                      </div>
                      <div className="font-bold text-sm text-[#111322] dark:text-[#F1F3FA]">
                        {item.courseName}
                      </div>
                      <div className="text-xs text-[#585E75] dark:text-[#A4AAC2]">
                        {[
                          !isStaff && item.deliveryMode === 'daring'
                            ? 'Daring'
                            : !isStaff && item.deliveryMode === 'luring'
                            ? 'Luring'
                            : '',
                          item.room,
                          item.lecturer,
                        ]
                          .filter(Boolean)
                          .join(' · ') || (isStaff ? 'Lokasi belum diisi' : 'Ruang belum diisi')}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {!readOnlyShared && (
                        <button
                          type="button"
                          onClick={() => startEditClass(item)}
                          className="p-1.5 text-[#69708A] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] cursor-pointer"
                          title="Ubah jadwal"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteClass(item.id, item.isShared)}
                        disabled={readOnlyShared}
                        className={`p-1.5 shrink-0 ${
                          readOnlyShared
                            ? 'text-[#69708A]/50 cursor-default'
                            : 'text-[#69708A] hover:text-[#C62C90] cursor-pointer'
                        }`}
                        title={
                          readOnlyShared
                            ? 'Jadwal resmi kelas (terkunci)'
                            : 'Hapus jadwal'
                        }
                      >
                        {readOnlyShared ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop 6-day Everytime-style grid */}
          <div className="hidden lg:grid grid-cols-6 gap-2.5">
            {WEEK_DAYS.map((d) => {
              const items = effectiveTimetable
                .filter((c) => c.day === d)
                .sort((a, b) => a.startTime.localeCompare(b.startTime));
              return (
                <div
                  key={d}
                  className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-3 space-y-2 min-h-[260px]"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-[#EFF1F6] dark:border-[#212638]">
                    <span className="text-xs font-bold">{d}</span>
                    <span className="text-xs font-mono tabular-nums text-[#69708A] dark:text-[#8F96B2]">
                      {items.length}
                    </span>
                  </div>
                  {items.length === 0 ? (
                    <div className="text-[11px] text-[#8E95AE] py-6 text-center">Kosong</div>
                  ) : (
                    items.map((item) => {
                      const sw = ACCENT_SWATCHES[item.color] || ACCENT_SWATCHES.indigo;
                      const readOnlyShared = !canEditTimetableItem(item);
                      const slotBadge = formatSlotRangeLabel(item.startTime, item.endTime);
                      return (
                        <div
                          key={item.id}
                          className={`group rounded-xl border p-2.5 space-y-1 ${sw.soft} ${sw.border}`}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <span className={`text-[11px] font-mono font-semibold tabular-nums ${sw.text}`}>
                              {slotBadge || item.startTime}
                            </span>
                            {readOnlyShared ? (
                              <Lock className="w-3 h-3 text-[#69708A]/60 shrink-0" />
                            ) : (
                              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditClass(item)}
                                  className="text-[#69708A] hover:text-[#3E4095] dark:hover:text-[#A8ADF7] cursor-pointer"
                                  title="Ubah"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteClass(item.id, item.isShared)}
                                  className="text-[#69708A] hover:text-[#C62C90] cursor-pointer"
                                  title="Hapus"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="text-xs font-bold leading-snug text-[#111322] dark:text-[#F1F3FA]">
                            {item.courseName}
                          </div>
                          <div className="text-[11px] text-[#585E75] dark:text-[#A4AAC2] truncate">
                            {!isStaff && item.deliveryMode === 'daring'
                              ? item.room
                                ? `Daring · ${item.room}`
                                : 'Daring'
                              : item.room || (isStaff ? item.lecturer || 'Agenda' : `${item.credits} SKS`)}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : isDosen && subTab === 'beban' ? (
        /* Dosen Teaching Load & Class Summary */
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4">
              <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">Total Beban</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-pdti-gradient mt-0.5">
                {totalWeeklyCredits} <span className="text-xs font-semibold">SKS</span>
              </div>
            </div>
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4">
              <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">Kelas Diampu</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">
                {timetable.length}
              </div>
            </div>
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4">
              <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">Hari Mengajar</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">
                {activeTeachingDays}
              </div>
            </div>
          </div>

          {/* Weekly teaching load distribution */}
          <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 space-y-3">
            <div className="text-sm font-bold">Distribusi SKS per Hari</div>
            <div className="space-y-2.5">
              {teachingByDay.map((entry) => (
                <div key={entry.day} className="grid grid-cols-12 items-center gap-2.5 text-xs">
                  <span className="col-span-3 sm:col-span-2 font-semibold text-[#4F556D] dark:text-[#AEB4CC]">
                    {entry.day}
                  </span>
                  <div className="col-span-6 sm:col-span-8 h-2.5 rounded-full bg-[#ECEEF5] dark:bg-[#0F121D] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-pdti-gradient transition-all"
                      style={{ width: entry.sks > 0 ? `${Math.round((entry.sks / maxDailySks) * 100)}%` : '0%' }}
                    />
                  </div>
                  <span className="col-span-3 sm:col-span-2 text-right font-mono tabular-nums text-[#69708A] dark:text-[#8F96B2]">
                    {entry.sks} SKS
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Full list of classes taught */}
          <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFF1F6] dark:border-[#212638] flex items-center justify-between">
              <span className="text-sm font-bold">Daftar Kelas &amp; Mata Kuliah</span>
              <button
                type="button"
                onClick={() => {
                  setSubTab('jadwal');
                  setShowAddClass(true);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#3E4095] dark:text-[#C7CCFF] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Kelas
              </button>
            </div>
            {timetable.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#585E75] dark:text-[#9AA1BA]">
                Belum ada kelas mengajar. Tambahkan kelas dari tab Jadwal agar rekap beban SKS tampil otomatis.
              </div>
            ) : (
              <div className="divide-y divide-[#EFF1F6] dark:divide-[#212638]">
                {teachingByDay
                  .flatMap((entry) => entry.items)
                  .map((item) => {
                    const sw = ACCENT_SWATCHES[item.color] || ACCENT_SWATCHES.indigo;
                    return (
                      <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{item.courseName}</div>
                          <div className="text-xs text-[#69708A] dark:text-[#8F96B2] truncate">
                            {item.day}, <span className="font-mono tabular-nums">{item.startTime}–{item.endTime}</span>
                            {item.lecturer ? ` · ${item.lecturer}` : ''}
                            {item.room ? ` · ${item.room}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className={`font-mono font-bold text-xs tabular-nums ${sw.text}`}>
                            {item.credits} SKS
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteClass(item.id)}
                            className="p-1.5 text-[#69708A] hover:text-[#C62C90] cursor-pointer"
                            title="Hapus kelas"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Student GPA & SKS Calculator */
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4">
              <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">IPK Kumulatif</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-pdti-gradient mt-0.5">
                {gpaStats.cumulative.gpa.toFixed(2)}
              </div>
            </div>
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4">
              <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">IPS Smt {selectedSemester}</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">
                {gpaStats.semester.gpa.toFixed(2)}
              </div>
            </div>
            <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4">
              <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">Total SKS</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">
                {gpaStats.cumulative.sks}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {semesters.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSelectedSemester(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedSemester === s
                    ? 'bg-[#673A94] text-white'
                    : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC]'
                }`}
              >
                Semester {s}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedSemester(Math.max(...semesters) + 1)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-dashed border-[#C7CCE0] dark:border-[#373E56] text-[#585E75] dark:text-[#9AA1BA] whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Semester
            </button>
          </div>

          <form
            onSubmit={handleAddGpaCourse}
            className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5"
          >
            <input
              type="text"
              required
              maxLength={60}
              value={gpaCourseName}
              onChange={(e) => setGpaCourseName(e.target.value)}
              placeholder={`Tambah mata kuliah Semester ${selectedSemester}`}
              className="sm:col-span-6 px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
            />
            <input
              type="number"
              min={1}
              max={8}
              value={gpaCredits}
              onChange={(e) => setGpaCredits(Number(e.target.value))}
              className="sm:col-span-2 px-3 py-2 text-sm font-mono rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
            />
            <SelectDropdown
              value={gpaGrade}
              onChange={(v) => setGpaGrade(v as GpaCourseEntry['grade'])}
              size="sm"
              ariaLabel="Nilai huruf"
              className="sm:col-span-2"
              buttonClassName="font-mono"
              options={GRADE_KEYS.map((g) => ({
                value: g,
                label: `${g} (${GRADE_POINTS[g].toFixed(1)})`,
              }))}
            />
            <button
              type="submit"
              disabled={saving}
              className="sm:col-span-2 py-2 px-3 rounded-xl bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
            >
              Tambah
            </button>
          </form>

          <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl overflow-hidden">
            {gpaStats.semList.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#585E75] dark:text-[#9AA1BA]">
                Belum ada mata kuliah di Semester {selectedSemester}.
              </div>
            ) : (
              <div className="divide-y divide-[#EFF1F6] dark:divide-[#212638]">
                {gpaStats.semList.map((course) => (
                  <div key={course.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{course.courseName}</div>
                      <div className="text-xs font-mono tabular-nums text-[#69708A] dark:text-[#8F96B2]">
                        {course.credits} SKS &middot; Bobot {GRADE_POINTS[course.grade].toFixed(1)}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-bold text-sm text-[#3E4095] dark:text-[#A8ADF7]">
                        {course.grade}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteGpaCourse(course.id)}
                        className="p-1.5 text-[#69708A] hover:text-[#C62C90] cursor-pointer"
                        title="Hapus"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
