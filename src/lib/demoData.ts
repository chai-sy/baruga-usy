import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export const DEMO_USER_IDS = [
  'demo_dosen_andi',
  'demo_mhs_siti',
  'demo_mhs_fajar',
  'demo_mhs_pending',
];

export const DEMO_PAGE_IDS = [
  'demo_pg_pdti',
  'demo_pg_ukm_foto',
  'demo_pg_pending',
];

export const DEMO_POST_IDS = [
  'demo_post_pengumuman',
  'demo_post_akademik',
  'demo_post_tanya',
  'demo_post_beasiswa',
  'demo_post_lost',
];

export const DEMO_COMMENTS = [
  { postId: 'demo_post_tanya', id: 'demo_c_1' },
  { postId: 'demo_post_tanya', id: 'demo_c_2' },
];

export async function hasDemoData(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'posts', 'demo_post_pengumuman'));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function seedDemoData(adminUid: string): Promise<'seeded' | 'exists'> {
  if (await hasDemoData()) {
    return 'exists';
  }

  try {
    const batch = writeBatch(db);

    // 4 Akun Bot Demo menggunakan prodi asli USY (tanpa fakultas fiktif)
    batch.set(doc(db, 'users', 'demo_dosen_andi'), {
      uid: 'demo_dosen_andi',
      displayName: 'Ns. Andi Rahmat, S.Kep., M.Kep',
      role: 'dosen',
      faculty: '',
      studyProgram: 'Keperawatan (DIII)',
      staffUnit: 'Staf PDTI',
      isAdmin: false,
      nimNidn: 'DEMO-09120881',
      batchYear: '',
      bio: 'Akun demo dosen Keperawatan (DIII) sekaligus contoh peran ganda unit PDTI.',
      verificationStatus: 'verified',
      verifiedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', 'demo_mhs_siti'), {
      uid: 'demo_mhs_siti',
      displayName: 'Siti Aisyah Putri',
      role: 'mahasiswa',
      faculty: '',
      studyProgram: 'Manajemen (S1)',
      staffUnit: '',
      isAdmin: false,
      nimNidn: 'DEMO-23010142',
      batchYear: '2023',
      bio: 'Akun demo mahasiswa Manajemen (S1). Aktif berbagi info beasiswa & diskusi kelas.',
      verificationStatus: 'verified',
      verifiedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', 'demo_mhs_fajar'), {
      uid: 'demo_mhs_fajar',
      displayName: 'Muhammad Fajar Pratama',
      role: 'mahasiswa',
      faculty: '',
      studyProgram: 'Desain Komunikasi Visual (S1)',
      staffUnit: '',
      isAdmin: false,
      nimNidn: 'DEMO-24020088',
      batchYear: '2024',
      bio: 'Akun demo mahasiswa DKV (S1). Suka fotografi kampus & desain visual.',
      verificationStatus: 'verified',
      verifiedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', 'demo_mhs_pending'), {
      uid: 'demo_mhs_pending',
      displayName: 'Nurul Hidayah (Demo Pending)',
      role: 'staf',
      faculty: '',
      studyProgram: 'Unit Kampus (Non-Prodi)',
      staffUnit: 'Perpustakaan',
      isAdmin: false,
      nimNidn: 'DEMO-STF-019',
      batchYear: '',
      bio: 'Akun demo Staf / Tendik untuk menguji antrean Verifikasi Civitas oleh Admin.',
      verificationStatus: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 3 Page Kampus Demo
    batch.set(doc(db, 'pages', 'demo_pg_pdti'), {
      name: 'PDTI & Info Akademik',
      handle: 'pdti_usy_demo',
      category: 'Akademik',
      description: 'Kanal contoh informasi layanan Pangkalan Data, kalender akademik, dan panduan sistem kampus USY.',
      creatorId: 'demo_dosen_andi',
      creatorName: 'Ns. Andi Rahmat, S.Kep., M.Kep',
      status: 'approved',
      isOfficial: true,
      followerCount: 42,
      postCount: 2,
      accent: 'indigo',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'pages', 'demo_pg_ukm_foto'), {
      name: 'UKM Lensa & Kreatif USY',
      handle: 'ukm_lensa_demo',
      category: 'UKM',
      description: 'Ruang berkumpul mahasiswa lintas prodi (DKV, Keperawatan, Hukum, dll) pecinta fotografi dan desain.',
      creatorId: 'demo_mhs_fajar',
      creatorName: 'Muhammad Fajar Pratama',
      status: 'approved',
      isOfficial: false,
      followerCount: 27,
      postCount: 1,
      accent: 'magenta',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'pages', 'demo_pg_pending'), {
      name: 'Forum Riset Lingkungan & Kimia',
      handle: 'forum_riset_demo',
      category: 'Organisasi',
      description: 'Pengajuan Laman contoh dari mahasiswa Teknik Lingkungan (S1) & Kimia (S1) untuk menguji persetujuan Admin.',
      creatorId: 'demo_mhs_siti',
      creatorName: 'Siti Aisyah Putri',
      status: 'pending',
      isOfficial: false,
      followerCount: 0,
      postCount: 0,
      accent: 'violet',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 5 Postingan Dummy (termasuk contoh postingan sebagai Unit PDTI USY & postingan panjang Selengkapnya)
    batch.set(doc(db, 'posts', 'demo_post_pengumuman'), {
      authorId: 'demo_dosen_andi',
      authorName: 'Ns. Andi Rahmat, S.Kep., M.Kep',
      authorRole: 'dosen',
      authorFaculty: '',
      authorStudyProgram: 'Keperawatan (DIII)',
      postedAs: 'unit',
      postedAsLabel: 'PDTI USY',
      category: 'Pengumuman',
      content:
        'Selamat datang di uji coba Baruga USY! Ini adalah contoh pengumuman resmi yang dikirim menggunakan identitas Unit PDTI USY dan disematkan. Anda dapat memasang aplikasi ini langsung ke layar utama ponsel lewat menu browser ("Tambahkan ke Layar Utama") tanpa mengunduh APK.',
      linkUrl: '',
      linkTitle: '',
      pageId: 'demo_pg_pdti',
      pageName: 'PDTI & Info Akademik',
      isPinned: true,
      likeCount: 14,
      commentCount: 0,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'posts', 'demo_post_akademik'), {
      authorId: 'demo_dosen_andi',
      authorName: 'Ns. Andi Rahmat, S.Kep., M.Kep',
      authorRole: 'dosen',
      authorFaculty: '',
      authorStudyProgram: 'Keperawatan (DIII)',
      postedAs: 'personal',
      postedAsLabel: '',
      category: 'Akademik',
      content:
        'Pengingat praktik laboratorium & persiapan UTS untuk mahasiswa Keperawatan (DIII), Kebidanan (DIII), dan Administrasi Kesehatan (S1):\n\n1. Pastikan seluruh laporan pendahuluan sudah dirapikan dalam format PDF dengan penamaan file NIM_Nama_Laporan.\n2. Periksa kembali jadwal masing-masing di tab Akademik agar tidak bentrok dengan praktik klinik.\n3. Bagi kelompok yang masih memerlukan bimbingan revisi askep atau daftar pustaka, silakan manfaatkan fitur DM atau Grup Chat kelas untuk mengatur jadwal konsultasi.\n4. Tetap jaga kesehatan, cukup istirahat, dan utamakan kejujuran akademik saat ujian berlangsung.',
      linkUrl: 'https://pddikti.kemdiktisaintek.go.id',
      linkTitle: 'Portal PDDikti Kemdiktisaintek',
      pageId: 'demo_pg_pdti',
      pageName: 'PDTI & Info Akademik',
      isPinned: false,
      likeCount: 19,
      commentCount: 0,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'posts', 'demo_post_tanya'), {
      authorId: 'demo_mhs_fajar',
      authorName: 'Muhammad Fajar Pratama',
      authorRole: 'mahasiswa',
      authorFaculty: '',
      authorStudyProgram: 'Desain Komunikasi Visual (S1)',
      postedAs: 'personal',
      postedAsLabel: '',
      category: 'Tanya Tugas',
      content:
        'Teman-teman dari prodi Kimia (S1), Hukum (S1), dan Teknik Lingkungan (S1) yang sedang ambil Metode Penelitian: untuk tinjauan pustaka, jurnal 5 tahun terakhir wajib minimal 5 atau boleh digabung dengan buku teks utama?',
      linkUrl: '',
      linkTitle: '',
      pageId: '',
      pageName: '',
      isPinned: false,
      likeCount: 6,
      commentCount: 2,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'posts', 'demo_post_beasiswa'), {
      authorId: 'demo_mhs_siti',
      authorName: 'Siti Aisyah Putri',
      authorRole: 'mahasiswa',
      authorFaculty: '',
      authorStudyProgram: 'Manajemen (S1)',
      postedAs: 'personal',
      postedAsLabel: '',
      category: 'Beasiswa',
      content:
        'Info untuk angkatan 2023–2024 semua prodi: pendaftaran beasiswa prestasi biasanya mulai dibuka 3 minggu sebelum pengisian KRS. Siapkan transkrip sementara dan sertifikat kegiatan sejak sekarang ya!',
      linkUrl: '',
      linkTitle: '',
      pageId: '',
      pageName: '',
      isPinned: false,
      likeCount: 23,
      commentCount: 0,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'posts', 'demo_post_lost'), {
      authorId: 'demo_mhs_fajar',
      authorName: 'Muhammad Fajar Pratama',
      authorRole: 'mahasiswa',
      authorFaculty: '',
      authorStudyProgram: 'Desain Komunikasi Visual (S1)',
      postedAs: 'personal',
      postedAsLabel: '',
      category: 'Lost & Found',
      content:
        'Ditemukan tumbler hitam doff di ruang baca perpustakaan sekitar pukul 15.30 WITA. Sudah dititipkan ke meja petugas. Silakan kirim DM kalau ada yang merasa kehilangan.',
      linkUrl: '',
      linkTitle: '',
      pageId: 'demo_pg_ukm_foto',
      pageName: 'UKM Lensa & Kreatif USY',
      isPinned: false,
      likeCount: 8,
      commentCount: 0,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 1 komentar + 1 balasan komentar bersarang
    batch.set(doc(db, 'posts', 'demo_post_tanya', 'comments', 'demo_c_1'), {
      postId: 'demo_post_tanya',
      authorId: 'demo_dosen_andi',
      authorName: 'Ns. Andi Rahmat, S.Kep., M.Kep',
      authorRole: 'dosen',
      content:
        'Boleh digabung dengan buku teks utama sebagai landasan teori, sementara artikel jurnal 5 tahun terakhir dipakai untuk memperkuat penelitian terdahulu.',
      parentId: '',
      replyToName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'posts', 'demo_post_tanya', 'comments', 'demo_c_2'), {
      postId: 'demo_post_tanya',
      authorId: 'demo_mhs_siti',
      authorName: 'Siti Aisyah Putri',
      authorRole: 'mahasiswa',
      content:
        'Terima kasih banyak penjelasannya Pak, sangat membantu untuk penyusunan bab 2 kelompok kami juga!',
      parentId: 'demo_c_1',
      replyToName: 'Ns. Andi Rahmat, S.Kep., M.Kep',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return 'seeded';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'demo_seed');
  }
}

export async function clearDemoData(): Promise<void> {
  try {
    const batch = writeBatch(db);
    DEMO_COMMENTS.forEach((c) => {
      batch.delete(doc(db, 'posts', c.postId, 'comments', c.id));
    });
    DEMO_POST_IDS.forEach((id) => {
      batch.delete(doc(db, 'posts', id));
    });
    DEMO_PAGE_IDS.forEach((id) => {
      batch.delete(doc(db, 'pages', id));
    });
    DEMO_USER_IDS.forEach((id) => {
      batch.delete(doc(db, 'users', id));
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'demo_seed');
  }
}
