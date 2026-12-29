import { ClosedGroupInfo, SharedCourseSchedule, UserProfile } from '../types';
import { formatStudyProgramLabel, hasAdminAccess, isDevAccount } from './constants';

function slugToken(value: string, maxLen = 40): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
}

/**
 * Deterministic safe Firestore document ID for a closed class group.
 * e.g. "D3 Keperawatan", "2024", "A" -> "kelas_d3_keperawatan_2024_a"
 */
export function makeClassRoomId(studyProgram: string, batchYear: string, classGroup: string): string {
  const prodi = formatStudyProgramLabel(studyProgram);
  const p = slugToken(prodi, 56);
  const b = slugToken(batchYear, 10);
  const c = slugToken(classGroup, 20);
  if (!p || !b || !c) return '';
  return `kelas_${p}_${b}_${c}`.slice(0, 128);
}

/**
 * Checks whether a student belongs to a given Kelas attribute set.
 */
export function isStudentInClass(
  user: UserProfile,
  studyProgram: string,
  batchYear: string,
  classGroup: string
): boolean {
  if (user.role !== 'mahasiswa' || user.verificationStatus !== 'verified') return false;
  return (
    formatStudyProgramLabel(user.studyProgram).toLowerCase() ===
      formatStudyProgramLabel(studyProgram).toLowerCase() &&
    (user.batchYear || '').trim() === batchYear.trim() &&
    (user.classGroup || '').trim().toLowerCase() === classGroup.trim().toLowerCase()
  );
}

/**
 * Checks whether a student matches a SharedCourseSchedule (MK).
 */
export function isStudentInCourse(user: UserProfile, course: SharedCourseSchedule): boolean {
  if (user.role !== 'mahasiswa' || user.verificationStatus !== 'verified') return false;
  const sameProdi =
    formatStudyProgramLabel(user.studyProgram).toLowerCase() ===
    formatStudyProgramLabel(course.studyProgram).toLowerCase();
  const sameBatch = (user.batchYear || '').trim() === (course.batchYear || '').trim();
  const sameClass =
    !course.classGroup ||
    course.classGroup === 'Semua' ||
    (user.classGroup || '').trim().toLowerCase() === course.classGroup.trim().toLowerCase();
  return sameProdi && sameBatch && sameClass;
}

/**
 * Computes visible members for a closed group while ALWAYS omitting dev-01 (admin)
 * so regular civitas never see the web admin listed inside private class/MK groups.
 */
export function getVisibleGroupMembers(
  group: ClosedGroupInfo,
  allUsers: UserProfile[]
): UserProfile[] {
  const members = allUsers.filter((u) => {
    if (isDevAccount(u)) return false;
    if (u.verificationStatus !== 'verified') return false;
    if (group.kind === 'kelas') {
      return isStudentInClass(u, group.studyProgram, group.batchYear, group.classGroup);
    }
    if (u.uid === group.lecturerId) return true;
    const sameProdi =
      formatStudyProgramLabel(u.studyProgram).toLowerCase() ===
      formatStudyProgramLabel(group.studyProgram).toLowerCase();
    const sameBatch = (u.batchYear || '').trim() === group.batchYear.trim();
    const sameClass =
      !group.classGroup ||
      group.classGroup === 'Semua' ||
      (u.classGroup || '').trim().toLowerCase() === group.classGroup.trim().toLowerCase();
    return u.role === 'mahasiswa' && sameProdi && sameBatch && sameClass;
  });

  // Sort lecturers first, then alphabetically by name
  return members.sort((a, b) => {
    const aLec = a.role === 'dosen' ? 0 : 1;
    const bLec = b.role === 'dosen' ? 0 : 1;
    if (aLec !== bLec) return aLec - bLec;
    return a.displayName.localeCompare(b.displayName, 'id');
  });
}

/**
 * Computes the list of closed Kelas & MK groups visible to the current user
 * purely from already-loaded users and courses (ZERO extra Firestore reads!).
 */
export function computeUserClosedGroups(
  currentUser: UserProfile,
  allUsers: UserProfile[],
  sharedCourses: SharedCourseSchedule[]
): { kelasGroups: ClosedGroupInfo[]; mkGroups: ClosedGroupInfo[] } {
  const isAdmin = hasAdminAccess(currentUser);
  const kelasGroups: ClosedGroupInfo[] = [];
  const mkGroups: ClosedGroupInfo[] = [];

  if (isAdmin) {
    // Admin silently monitors all existing student Kelas groups derived from verified students
    const roomMap = new Map<string, ClosedGroupInfo>();
    for (const u of allUsers) {
      if (isDevAccount(u) || u.role !== 'mahasiswa' || u.verificationStatus !== 'verified') continue;
      const prodi = formatStudyProgramLabel(u.studyProgram);
      const batch = (u.batchYear || '').trim();
      const cls = (u.classGroup || '').trim();
      if (!prodi || !batch || !cls) continue;
      const roomId = makeClassRoomId(prodi, batch, cls);
      if (!roomId || roomMap.has(roomId)) continue;
      roomMap.set(roomId, {
        kind: 'kelas',
        id: roomId,
        title: `Kelas ${prodi} · ${cls}`,
        subtitle: `Angkatan ${batch}`,
        studyProgram: prodi,
        batchYear: batch,
        classGroup: cls,
      });
    }
    kelasGroups.push(
      ...Array.from(roomMap.values()).sort((a, b) => a.title.localeCompare(b.title, 'id'))
    );
  } else if (currentUser.role === 'mahasiswa') {
    const prodi = formatStudyProgramLabel(currentUser.studyProgram);
    const batch = (currentUser.batchYear || '').trim();
    const cls = (currentUser.classGroup || '').trim();
    if (prodi && batch && cls) {
      const roomId = makeClassRoomId(prodi, batch, cls);
      if (roomId) {
        kelasGroups.push({
          kind: 'kelas',
          id: roomId,
          title: `Kelas ${prodi} · ${cls}`,
          subtitle: `Angkatan ${batch}`,
          studyProgram: prodi,
          batchYear: batch,
          classGroup: cls,
        });
      }
    }
  }

  for (const c of sharedCourses) {
    const canSee =
      isAdmin ||
      c.lecturerId === currentUser.uid ||
      (currentUser.role === 'mahasiswa' && isStudentInCourse(currentUser, c));
    if (!canSee) continue;
    const prodi = formatStudyProgramLabel(c.studyProgram);
    const classLabel = !c.classGroup || c.classGroup === 'Semua' ? 'Semua Kelas' : `Kelas ${c.classGroup}`;
    mkGroups.push({
      kind: 'mk',
      id: c.id,
      title: /^mk\b/i.test(c.courseName.trim()) ? c.courseName.trim() : `MK ${c.courseName.trim()}`,
      subtitle: `${prodi} · ${c.batchYear} · ${classLabel}`,
      studyProgram: prodi,
      batchYear: c.batchYear,
      classGroup: c.classGroup || 'Semua',
      lecturerId: c.lecturerId,
      lecturerName: c.lecturerName,
      room: c.room,
      day: c.day,
      startTime: c.startTime,
      endTime: c.endTime,
    });
  }

  mkGroups.sort((a, b) => a.title.localeCompare(b.title, 'id'));
  return { kelasGroups, mkGroups };
}
