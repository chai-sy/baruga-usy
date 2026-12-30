import { Timestamp } from 'firebase/firestore';

export type UserRole = 'mahasiswa' | 'dosen' | 'staf' | 'admin';
export type VerificationStatus = 'pending' | 'verified' | 'rejected';

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  faculty: string;
  studyProgram: string;
  staffUnit?: string;
  isAdmin?: boolean;
  nimNidn: string;
  batchYear: string;
  classGroup?: string;
  isClassRep?: boolean;
  bio: string;
  photoUrl?: string;
  bannerUrl?: string;
  verificationStatus: VerificationStatus;
  claimStatus?: 'unclaimed' | 'claimed';
  claimedProfileId?: string;
  claimedBy?: string;
  rejectionReason?: string;
  verifiedBy?: string;
  verifiedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type PageCategory =
  | 'Lembaga'
  | 'Fakultas'
  | 'Prodi'
  | 'Organisasi'
  | 'UKM'
  | 'Akademik'
  | 'Info Kampus';

export type PageStatus = 'pending' | 'approved' | 'rejected';
export type PageAccent = 'indigo' | 'violet' | 'magenta' | 'emerald' | 'amber' | 'sky';

export interface CampusPage {
  id: string;
  name: string;
  handle: string;
  category: PageCategory;
  description: string;
  creatorId: string;
  creatorName: string;
  status: PageStatus;
  isOfficial: boolean;
  followerCount: number;
  postCount: number;
  accent: PageAccent;
  photoUrl?: string;
  bannerUrl?: string;
  managersOnly?: boolean;
  managerIds?: string[];
  rejectionReason?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type PostCategory =
  | 'Umum'
  | 'Akademik'
  | 'Pengumuman'
  | 'Tanya Tugas'
  | 'Beasiswa'
  | 'Lost & Found';

export type ReactionEmoji = '👍' | '❤️' | '😂' | '😮' | '🙏' | '🎉';

export interface PostItem {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  authorFaculty: string;
  authorStudyProgram: string;
  postedAs?: 'personal' | 'unit';
  postedAsLabel?: string;
  category: PostCategory;
  content: string;
  linkUrl: string;
  linkTitle: string;
  imageUrl?: string;
  pageId: string;
  pageName: string;
  isPinned: boolean;
  likeCount: number;
  reactionCounts?: Record<string, number>;
  commentCount: number;
  status: 'active' | 'hidden';
  expiresAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CommentItem {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  content: string;
  parentId: string;
  replyToName: string;
  likeCount?: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ChatRoom {
  id: string;
  type: 'dm' | 'group';
  name: string;
  description: string;
  photoUrl?: string;
  participantIds: string[];
  participantLabels: Record<string, string>;
  hiddenBy?: string[];
  readBy?: Record<string, Timestamp | null>;
  creatorId: string;
  lastMessage: string;
  lastSenderName: string;
  lastMessageAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface UserPresence {
  uid: string;
  isOnline: boolean;
  device?: 'mobile' | 'web';
  lastSeenAt?: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  linkUrl: string;
  imageUrl?: string;
  replyToId?: string;
  replyToSender?: string;
  replyToText?: string;
  likedBy?: string[];
  editedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export type NotificationType =
  | 'mention'
  | 'reaction'
  | 'comment'
  | 'page_broadcast'
  | 'campus_broadcast'
  | 'class_schedule'
  | 'system';

export interface NotificationItem {
  id: string;
  recipientId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  type: NotificationType;
  title: string;
  body: string;
  targetType: 'post' | 'chat' | 'page' | 'academic' | 'profile' | '';
  targetId: string;
  commentId?: string;
  read: boolean;
  createdAt?: Timestamp | null;
  expiresAt?: Timestamp | null;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'post' | 'comment' | 'page' | 'user';
  targetId: string;
  postId: string;
  targetPreview: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  adminNote: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ProfileInvite {
  token: string;
  presetId: string;
  targetName: string;
  targetRole: 'dosen' | 'staf' | 'mahasiswa';
  targetStudyProgram: string;
  targetStaffUnit: string;
  status: 'active' | 'used' | 'revoked';
  createdBy: string;
  usedBy: string;
  createdAt?: Timestamp | null;
  usedAt?: Timestamp | null;
}

export interface TimetableEntry {
  id: string;
  courseName: string;
  lecturer: string;
  room: string;
  day: 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu';
  startTime: string;
  endTime: string;
  credits: number;
  color: PageAccent;
  studyProgram?: string;
  batchYear?: string;
  classGroup?: string;
  deliveryMode?: 'luring' | 'daring';
  isShared?: boolean;
}

export interface SharedCourseSchedule {
  id: string;
  courseName: string;
  lecturerId: string;
  lecturerName: string;
  studyProgram: string;
  batchYear: string;
  classGroup: string;
  room: string;
  deliveryMode?: 'luring' | 'daring';
  day: 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu';
  startTime: string;
  endTime: string;
  credits: number;
  color: PageAccent;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface GpaCourseEntry {
  id: string;
  semester: number;
  courseName: string;
  credits: number;
  grade: 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+' | 'C' | 'D' | 'E';
}

export interface AcademicDataDoc {
  uid: string;
  timetable: TimetableEntry[];
  gpaCourses: GpaCourseEntry[];
  updatedAt?: Timestamp | null;
}

export type ClassReminderMode = 'off' | '24h' | '6h' | '1h' | '30m' | 'custom_time';

export interface ClassReminderPreference {
  mode: ClassReminderMode;
  /** Used when mode === 'custom_time', format 'HH:MM' on the day before the class */
  specificTime: string;
  /** Optional custom minutes before class if needed */
  minutesBefore?: number;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  linkUrl: string;
  replyToId?: string;
  replyToSender?: string;
  replyToText?: string;
  createdAt?: Timestamp | null;
}

export interface ClosedGroupInfo {
  kind: 'kelas' | 'mk';
  id: string; // roomId for kelas, courseId for mk
  title: string; // e.g. "Kelas D3 Keperawatan · 2024 A" or "MK Anatomi"
  subtitle: string;
  studyProgram: string;
  batchYear: string;
  classGroup: string;
  lecturerId?: string;
  lecturerName?: string;
  room?: string;
  day?: TimetableEntry['day'];
  startTime?: string;
  endTime?: string;
}

export type AppTab = 'beranda' | 'notifikasi' | 'akademik' | 'page' | 'pesan' | 'profil' | 'admin';
