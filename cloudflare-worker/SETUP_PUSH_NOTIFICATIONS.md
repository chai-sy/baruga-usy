# Panduan Manual Setup Web Push (FCM + Cloudflare Worker) — Baruga USY

Baruga USY tetap di **Firebase paket Spark (gratis, tanpa Cloud Functions)**. Semua perubahan sisi aplikasi Baruga dan aturan Firestore (`fcm_tokens`) **sudah selesai** dibuat. Ikuti langkah manual ini satu per satu agar notifikasi perangkat aktif penuh:

---

## Langkah 1 — Buat VAPID Key (Kunci Publik Web Push)
1. Buka **Firebase Console → Project Settings → Cloud Messaging**:  
   `https://console.firebase.google.com/project/gen-lang-client-0125110264/settings/cloudmessaging`
2. Gulir ke bagian **Web Push certificates**.
3. Klik **Generate key pair**.
4. Salin string **Key pair** yang muncul (panjang, mulai dengan huruf seperti `B...`).  
   > Kunci ini bersifat **publik**, aman dipakai di frontend Baruga sebagai `VITE_FIREBASE_VAPID_KEY`.

---

## Langkah 2 — Buat Kunci Service Account (RAHASIA)
1. Buka **Firebase Console → Project Settings → Service accounts**:  
   `https://console.firebase.google.com/project/gen-lang-client-0125110264/settings/serviceaccounts/adminsdk`
2. Klik **Generate new private key** → **Generate key**.
3. Sebuah file `.json` akan terunduh ke perangkat Anda.
4. **PERINGATAN KEAMANAN**:
   - **JANGAN** unggah file `.json` ini ke GitHub, chat, Google Drive publik, atau kode aplikasi Baruga!
   - Anda hanya akan menempel isinya sebagai **Secret** di Cloudflare pada Langkah 3.
   - Setelah ditempel di Cloudflare, simpan di tempat aman atau hapus dari folder *Downloads*.

---

## Langkah 3 — Deploy Cloudflare Worker (Gratis 100.000 request/hari)
1. Daftar / login ke **Cloudflare Dashboard**: `https://dash.cloudflare.com/`
2. Masuk ke menu **Workers & Pages → Create → Create Worker**.
3. Beri nama misalnya `baruga-usy-push`, lalu klik **Deploy**.
4. Klik **Edit code**, hapus isi bawaan, lalu salin-tempel seluruh isi file **`cloudflare-worker/worker.js`** dari project ini → klik **Deploy**.
5. Kembali ke halaman Worker → **Settings → Variables and Secrets → Add**:
   - **Secret** (klik *Encrypt* / pilih tipe *Secret*):
     - Name: `FIREBASE_SERVICE_ACCOUNT_JSON`
     - Value: seluruh isi file `.json` dari Langkah 2 (dari `{` sampai `}`).
   - **Text / Variable** (non-secret):
     - `FIREBASE_PROJECT_ID` = `gen-lang-client-0125110264`
     - `FIRESTORE_DATABASE_ID` = `ai-studio-532e3eb7-c80a-4d1d-98be-ece1e0968803`
     - `ADMIN_EMAIL` = `suspended.future@gmail.com`
     - `ALLOWED_ORIGINS` = domain Baruga Anda dipisah koma (mis. `https://ais-pre-mqxp4b5gwpfqqc2cth4yut-533272717113.asia-northeast1.run.app,https://domain-kampus-anda.com`).
6. Klik **Deploy / Save**.
7. Catat **URL Worker** Anda (contoh: `https://baruga-usy-push.nama-anda.workers.dev`).

*(Opsional: jika Anda pakai terminal/CLI, cukup masuk ke folder `cloudflare-worker/`, jalankan `npx wrangler deploy`, lalu `npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON`.)*

---

## Langkah 4 — Pasang 2 Variabel Publik di Baruga
Tambahkan dua environment variable publik berikut di AI Studio / hosting Vite Anda (lalu *build/restart* aplikasi):
- `VITE_FIREBASE_VAPID_KEY` = Key pair dari **Langkah 1**
- `VITE_PUSH_WORKER_URL` = URL Cloudflare Worker dari **Langkah 3** (tanpa tanda `/` di akhir)

---

## Langkah 5 — Uji Coba End-to-End
1. Buka Baruga menggunakan akun **mahasiswa** di Android/Chrome atau desktop.
2. Masuk ke **Pengaturan → Notifikasi Push Jadwal → Aktifkan notifikasi** (atau klik tombol langsung di tab **Akademik**) → pilih **Izinkan / Allow**.
   - Untuk **iPhone (iOS 16.4+)**: pasang Baruga ke **Layar Utama (Add to Home Screen)** dari Safari dulu, buka dari ikon layar utama, lalu klik **Aktifkan notifikasi**.
3. Tutup tab/aplikasi Baruga di perangkat mahasiswa.
4. Dari akun **dosen**, buka **Akademik → Jadwal → Tambah Kelas** (atau klik ikon **Ubah/Pensil** pada jadwal yang sudah ada) untuk `Prodi`, `Angkatan`, dan `Kelas` yang sama dengan mahasiswa tersebut → **Simpan**.
5. Notifikasi push akan langsung muncul di perangkat mahasiswa kelas tersebut (mahasiswa kelas lain **tidak** akan menerimanya!).

---

## Jenis Notifikasi yang Didukung
- **Jadwal Kuliah** (`/send-class-notification`) — hanya dari dosen terverifikasi/admin ke mahasiswa kelas terkait.
- **Pesan DM** (`/send-dm-notification`) — hanya ke 1 penerima (~1–2 read Firestore); Worker memastikan pengirim & penerima memang anggota ruang chat tersebut.
- **Komentar & Balasan** (`/send-comment-notification`) — hanya ke pemilik kiriman atau komentar yang dibalas (~1–2 read Firestore); Worker memastikan pengirim benar penulis komentar tersebut.
- **Like / Reaksi** sengaja **tidak** dikirim sebagai push agar tidak berisik dan tetap hemat kuota (cukup di tab Notifikasi dalam aplikasi).

## Catatan Hemat Kuota
- Token perangkat disimpan di koleksi `/fcm_tokens/{tokenId}` dengan ID deterministik (tidak menumpuk duplikat saat refresh).
- Worker memverifikasi ID token pengguna secara kriptografis + mengecek status verifikasi langsung ke Firestore.
- Worker memakai query terfilter sehingga tidak pernah membaca seluruh database.
- Token perangkat yang sudah mati/dicabut (`UNREGISTERED`) otomatis dihapus oleh Worker.
