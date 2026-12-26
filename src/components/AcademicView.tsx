import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { BarChart3, CalendarDays, Calculator, Plus, Save, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { ACCENT_SWATCHES, GRADE_POINTS, makeSafeId, WEEK_DAYS } from '../lib/constants';
import {
  AcademicDataDoc,
  GpaCourseEntry,
  PageAccent,
  TimetableEntry,
  UserProfile,
} from '../types';

interface AcademicViewProps {
  currentUser: UserProfile;
}

const ACCENT_KEYS: PageAccent[] = ['indigo', 'violet', 'magenta', 'emerald', 'amber', 'sky'];
const GRADE_KEYS = Object.keys(GRADE_POINTS) as GpaCourseEntry['grade'][];

export function AcademicView({ currentUser }: AcademicViewProps) {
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
    if (!courseName.trim() || timetable.length >= 30) return;
    const entry: TimetableEntry = {
      id: makeSafeId('cls'),
      courseName: courseName.trim().slice(0, 60),
      lecturer: lecturer.trim().slice(0, 60),
      room: room.trim().slice(0, 40),
      day,
      startTime,
      endTime,
      credits: isStaff ? 1 : Math.max(1, Math.min(8, Number(credits) || 2)),
      color,
    };
    const next = [...timetable, entry].sort((a, b) => a.startTime.localeCompare(b.startTime));
    await persistAcademic(next, gpaCourses);
    setCourseName('');
    setLecturer('');
    setRoom('');
    setSelectedDay(day);
    setShowAddClass(false);
  };

  const handleDeleteClass = async (id: string) => {
    await persistAcademic(
      timetable.filter((c) => c.id !== id),
      gpaCourses
    );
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

  const totalWeeklyCredits = useMemo(
    () => timetable.reduce((sum, item) => sum + (item.credits || 0), 0),
    [timetable]
  );

  const teachingByDay = useMemo(
    () =>
      WEEK_DAYS.map((d) => {
        const items = timetable
          .filter((item) => item.day === d)
          .sort((a, b) => a.startTime.localeCompare(b.startTime));
        const sks = items.reduce((s, item) => s + (item.credits || 0), 0);
        return { day: d, items, sks };
      }),
    [timetable]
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
      timetable
        .filter((item) => item.day === selectedDay)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [timetable, selectedDay]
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
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4">
            <div className="flex items-center gap-5 text-sm">
              <div>
                <div className="text-xs text-[#69708A] dark:text-[#8F96B2]">
                  {isDosen ? 'Kelas / MK' : isStaff ? 'Total Agenda' : 'Mata Kuliah'}
                </div>
                <div className="font-mono font-bold text-lg tabular-nums">{timetable.length}</div>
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
                  {isDosen ? 'Tambah Jadwal Mengajar' : isStaff ? 'Tambah Agenda Kerja' : 'Tambah Jadwal Kuliah'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddClass(false)}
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
                <input
                  type="text"
                  maxLength={60}
                  value={lecturer}
                  onChange={(e) => setLecturer(e.target.value)}
                  placeholder={
                    isDosen
                      ? 'Kelas / Semester (mis. Manajemen A · Smt 3)'
                      : isStaff
                      ? 'Penanggung jawab / catatan (opsional)'
                      : 'Nama dosen (opsional)'
                  }
                  className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                />
                <input
                  type="text"
                  maxLength={40}
                  value={room}
                  onChange={(e) => setRoom(e.target.value)}
                  placeholder={isStaff ? 'Lokasi / ruangan (mis. Ruang Rapat)' : 'Ruang / Gedung (mis. R.204)'}
                  className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                />
                <select
                  value={day}
                  onChange={(e) => setDay(e.target.value as TimetableEntry['day'])}
                  className="px-3 py-2 text-sm rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D] focus:outline-none"
                >
                  {WEEK_DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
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
                  {saving ? 'Menyimpan...' : 'Simpan ke Jadwal'}
                </button>
              </div>
            </form>
          )}

          {/* Mobile day picker */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar lg:hidden">
            {WEEK_DAYS.map((d) => {
              const count = timetable.filter((c) => c.day === d).length;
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
                    <button
                      type="button"
                      onClick={() => handleDeleteClass(item.id)}
                      className="p-1.5 text-[#69708A] hover:text-[#C62C90] cursor-pointer"
                      title="Hapus jadwal"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop 6-day Everytime-style grid */}
          <div className="hidden lg:grid grid-cols-6 gap-2.5">
            {WEEK_DAYS.map((d) => {
              const items = timetable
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
                      return (
                        <div
                          key={item.id}
                          className={`group rounded-xl border p-2.5 space-y-1 ${sw.soft} ${sw.border}`}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <span className={`text-[11px] font-mono font-semibold tabular-nums ${sw.text}`}>
                              {item.startTime}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteClass(item.id)}
                              className="opacity-0 group-hover:opacity-100 text-[#69708A] hover:text-[#C62C90] cursor-pointer"
                              title="Hapus"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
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
            <select
              value={gpaGrade}
              onChange={(e) => setGpaGrade(e.target.value as GpaCourseEntry['grade'])}
              className="sm:col-span-2 px-3 py-2 text-sm font-mono rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#F6F7FA] dark:bg-[#0F121D]"
            >
              {GRADE_KEYS.map((g) => (
                <option key={g} value={g}>
                  {g} ({GRADE_POINTS[g].toFixed(1)})
                </option>
              ))}
            </select>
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
