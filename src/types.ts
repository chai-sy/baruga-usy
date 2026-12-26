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
  bio: string;
  photoUrl?: string;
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
  pageId: string;
  pageName: string;
  isPinned: boolean;
  likeCount: number;
  commentCount: number;
  status: 'active' | 'hidden';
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
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ChatRoom {
  id: string;
  type: 'dm' | 'group';
  name: string;
  description: string;
  participantIds: string[];
  participantLabels: Record<string, string>;
  hiddenBy?: string[];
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
  createdAt?: Timestamp | null;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'post' | 'comment' | 'page';
  targetId: string;
  postId: string;
  targetPreview: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  adminNote: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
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
  color: 'indigo' | 'violet' | 'magenta' | 'emerald' | 'amber' | 'sky';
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

export type AppTab = 'beranda' | 'akademik' | 'page' | 'pesan' | 'profil';
