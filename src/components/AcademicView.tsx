import React, { useEffect, useMemo, useState } from 'react';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { BarChart3, BellRing, CalendarDays, Calculator, Lock, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ACCENT_SWATCHES,
  CLASS_GROUPS,
  formatClassLabel,
  formatStudyProgramLabel,
  GRADE_POINTS,
  makeSafeId,
  STUDY_PROGRAMS,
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
  const [day, setDay] = useState<TimetableEntry['day']>('Senin');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('09:40');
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

  const resetClassForm = () => {
    setEditingCourseId(null);
    setCourseName('');
    setLecturer('');
    setRoom('');
    setCredits(2);
    setColor('indigo');
  };

  const startEditClass = (item: TimetableEntry) => {
    const shared = sharedCourses.find((c) => c.id === item.id);
    setEditingCourseId(item.id);
    setCourseName(shared?.courseName || item.courseName);
    setRoom(shared?.room ?? item.room);
    setDay(shared?.day || item.day);
    setStartTime(shared?.startTime || item.startTime);
    setEndTime(shared?.endTime || item.endTime);
    setCredits(shared?.credits ?? item.credits);
    setColor(shared?.color || item.color);
    if (isDosen) {
      setTargetProdi(shared?.studyProgram || item.studyProgram || targetProdi);
      setTargetBatch(shared?.batchYear || item.batchYear || targetBatch);
      setTargetClassGroup(shared?.classGroup || item.classGroup || 'A');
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

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (courseName.trim().length < 2 || timetable.length >= 30) return;

    const cleanName = courseName.trim().slice(0, 60);
    const cleanRoom = room.trim().slice(0, 40);
    const cleanCredits = isStaff ? 1 : Math.max(1, Math.min(8, Math.round(Number(credits) || 2)));
    const cleanBatch = (targetBatch.trim().replace(/\D/g, '').slice(0, 4) || String(new Date().getFullYear()));
    const cleanClassLabel = isDosen ? formatClassLabel(targetProdi, targetClassGroup) : lecturer.trim().slice(0, 60);

    const isEditing = Boolean(editingCourseId);
    const id = editingCourseId || makeSafeId('cls');
    const existingShared = isEditing ? sharedCourses.find((c) => c.id === id) : undefined;
    const entry: TimetableEntry = {
      id,
      courseName: cleanName,
      lecturer: isDosen ? `${cleanClassLabel} · Angkatan ${cleanBatch}` : cleanClassLabel,
      room: cleanRoom,
      day,
      startTime,
      endTime,
      credits: cleanCredits,
      color,
      ...(isDosen
        ? {
            studyProgram: targetProdi,
            batchYear: cleanBatch,
            classGroup: targetClassGroup,
            isShared: true,
          }
        : {}),
    };

    const next = (
      isEditing ? timetable.map((item) => (item.id === id ? entry : item)) : [...timetable, entry]
    ).sort((a, b) => a.startTime.localeCompare(b.startTime));
    await persistAcademic(next, gpaCourses);

    if (isDosen) {
      try {
        if (isEditing) {
          await updateDoc(doc(db, 'courses', id), {
            courseName: cleanName,
            lecturerName: currentUser.displayName.slice(0, 80),
            studyProgram: targetProdi,
            batchYear: cleanBatch,
            classGroup: targetClassGroup,
            room: cleanRoom,
            day,
            startTime,
            endTime,
            credits: cleanCredits,
            color,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'courses', id), {
            courseName: cleanName,
            lecturerId: currentUser.uid,
            lecturerName: currentUser.displayName.slice(0, 80),
            studyProgram: targetProdi,
            batchYear: cleanBatch,
            classGroup: targetClassGroup,
            room: cleanRoom,
            day,
            startTime,
            endTime,
            credits: cleanCredits,
            color,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        const savedShared: SharedCourseSchedule = {
          id,
          courseName: cleanName,
          lecturerId: existingShared?.lecturerId || currentUser.uid,
          lecturerName: currentUser.displayName.slice(0, 80),
          studyProgram: targetProdi,
          batchYear: cleanBatch,
          classGroup: targetClassGroup,
          room: cleanRoom,
          day,
          startTime,
          endTime,
          credits: cleanCredits,
          color,
          ...(existingShared?.createdAt ? { createdAt: existingShared.createdAt } : {}),
        };
        onCourseCreated(savedShared);

        // Notify matching verified students (in-app)
        const matchingStudents = allUsers.filter((u) => {
          if (u.role !== 'mahasiswa' || u.verificationStatus !== 'verified') return false;
          if (u.studyProgram !== targetProdi) return false;
          if (u.batchYear !== cleanBatch) return false;
          if (targetClassGroup === 'Semua') return true;
          return !u.classGroup || u.classGroup === targetClassGroup;
        });
        const notifTitle = isEditing
          ? `Perubahan Jadwal: ${cleanName} (${cleanClassLabel})`
          : `Jadwal Baru: ${cleanName} (${cleanClassLabel})`;
        const notifBody = `${day}, ${startTime}–${endTime}${cleanRoom ? ` · ${cleanRoom}` : ''} oleh ${currentUser.displayName}.`;
        if (matchingStudents.length > 0) {
          await dispatchNotifications({
            recipientIds: matchingStudents.map((s) => s.uid),
            sender: currentUser,
            type: 'class_schedule',
            title: notifTitle,
            body: notifBody,
            targetType: 'academic',
            targetId: id,
          });
        }

        // Fire external Web Push notification via Cloudflare Worker (FCM HTTP v1 API)
        triggerClassSchedulePush({
          action: isEditing ? 'updated' : 'created',
          courseId: id,
          courseName: cleanName,
          studyProgram: targetProdi,
          batchYear: cleanBatch,
          classGroup: targetClassGroup,
          day,
          startTime,
          endTime,
          room: cleanRoom,
        }).catch(() => {});

        setScheduleNotice(
          matchingStudents.length > 0
            ? `${isEditing ? 'Perubahan tersinkron' : 'Tersinkron'} ke ${matchingStudents.length} mahasiswa ${cleanClassLabel} (${cleanBatch}).`
            : `Jadwal ${cleanClassLabel} (${cleanBatch}) ${isEditing ? 'diperbarui' : 'diterbitkan'}.`
        );
        setTimeout(() => setScheduleNotice(''), 4000);
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `courses/${id}`);
      }
    }

    resetClassForm();
    setSelectedDay(day);
    setShowAddClass(false);
  };

  const handleDeleteClass = async (id: string, isSharedDoc?: boolean) => {
    await persistAcademic(
      timetable.filter((c) => c.id !== id),
      gpaCourses
    );
    if (isDosen || isSharedDoc) {
      try {
        await deleteDoc(doc(db, 'courses', id));
        onCourseDeleted(id);
      } catch {
        // ignore if doc wasn't in shared courses collection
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
        if (c.classGroup === 'Semua') return true;
        if (!currentUser.classGroup) return true;
        return c.classGroup === currentUser.classGroup;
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

          {isStudent && onUpdateStudentClassGroup && (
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
            <button
              type="button"
              onClick={() => {
                setDay(selectedDay);
                setShowAddClass((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {isDosen ? 'Tambah Kelas' : isStaff ? 'Tambah Agenda' : 'Tambah Mata Kuliah'}
            </button>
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
                      : isStaff
                      ? 'Ubah Agenda Kerja'
                      : 'Ubah Jadwal Kuliah'
                    : isDosen
                    ? 'Tambah Jadwal Mengajar'
                    : isStaff
                    ? 'Tambah Agenda Kerja'
                    : 'Tambah Jadwal Kuliah'}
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
                        : 'Nama dosen (opsional)'
                    }
                    className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                  />
                ) : (
                  <input
                    type="text"
                    maxLength={40}
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    placeholder="Ruang / Gedung (mis. R.204)"
                    className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                  />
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
                    <div className="grid grid-cols-2 gap-2">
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
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-[#585E75] dark:text-[#A4AAC2]">
                          Kelas
                        </label>
                        <SelectDropdown
                          value={targetClassGroup}
                          onChange={setTargetClassGroup}
                          size="sm"
                          ariaLabel="Kelas"
                          options={COURSE_CLASS_OPTIONS.map((g) => ({
                            value: g,
                            label: g === 'Semua' ? 'Semua Kelas' : `Kelas ${g}`,
                          }))}
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#673A94]/[0.06] dark:bg-[#673A94]/20 text-xs text-[#4B2770] dark:text-[#DEC5FB]">
                      Otomatis muncul di tab Akademik &amp; mengirim pemberitahuan ke mahasiswa{' '}
                      <span className="font-bold">
                        {formatClassLabel(targetProdi, targetClassGroup)} · Angkatan {targetBatch || '—'}
                      </span>.
                    </div>
                  </>
                )}

                {!isDosen && (
                  <input
                    type="text"
                    maxLength={40}
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    placeholder={isStaff ? 'Lokasi / ruangan (mis. Ruang Rapat)' : 'Ruang / Gedung (mis. R.204)'}
                    className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                  />
                )}
                <SelectDropdown
                  value={day}
                  onChange={(v) => setDay(v as TimetableEntry['day'])}
                  size="sm"
                  ariaLabel="Hari"
                  options={WEEK_DAYS.map((d) => ({ value: d, label: d }))}
                />
                <div className={`flex items-center gap-2 ${isStaff ? 'sm:col-span-2' : ''}`}>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm font-mono rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                  />
                  <span className="text-xs text-[#69708A]">s/d</span>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm font-mono rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                  />
                </div>
                {!isStaff && (
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={credits}
                    onChange={(e) => setCredits(Number(e.target.value))}
                    placeholder="SKS"
                    className="px-3 py-2 text-sm font-mono rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
                  />
                )}
              </div>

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
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold cursor-pointer"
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
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-4 flex items-start justify-between gap-3 ${sw.soft} ${sw.border}`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className={`text-xs font-mono font-semibold tabular-nums ${sw.text}`}>
                        {item.startTime} – {item.endTime}
                        {!isStaff ? ` · ${item.credits} SKS` : ''}
                      </div>
                      <div className="font-bold text-sm text-[#111322] dark:text-[#F1F3FA]">
                        {item.courseName}
                      </div>
                      <div className="text-xs text-[#585E75] dark:text-[#A4AAC2]">
                        {[item.room, item.lecturer].filter(Boolean).join(' · ') ||
                          (isStaff ? 'Lokasi belum diisi' : 'Ruang belum diisi')}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {!(isStudent && item.isShared) && (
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
                        disabled={isStudent && item.isShared}
                        className={`p-1.5 shrink-0 ${
                          isStudent && item.isShared
                            ? 'text-[#69708A]/50 cursor-default'
                            : 'text-[#69708A] hover:text-[#C62C90] cursor-pointer'
                        }`}
                        title={isStudent && item.isShared ? 'Jadwal resmi dari dosen' : 'Hapus jadwal'}
                      >
                        {isStudent && item.isShared ? (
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
                      const readOnlyShared = isStudent && item.isShared;
                      return (
                        <div
                          key={item.id}
                          className={`group rounded-xl border p-2.5 space-y-1 ${sw.soft} ${sw.border}`}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <span className={`text-[11px] font-mono font-semibold tabular-nums ${sw.text}`}>
                              {item.startTime}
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
                            {item.room || (isStaff ? item.lecturer || 'Agenda' : `${item.credits} SKS`)}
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
