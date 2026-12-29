import { CloudinaryImageKind, isCloudinaryConfigured, uploadImageToCloudinary } from './cloudinary';

const MAX_AVATAR_DATA_URL_LENGTH = 34000;
const MAX_BANNER_DATA_URL_LENGTH = 140000;
const MAX_CHAT_IMAGE_DATA_URL_LENGTH = 115000;

async function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

async function tryUploadCanvas(
  canvas: HTMLCanvasElement,
  kind: CloudinaryImageKind,
  quality: number
): Promise<string | null> {
  if (!isCloudinaryConfigured()) return null;
  try {
    const blob = await canvasToBlob(canvas, quality);
    if (!blob) return null;
    return await uploadImageToCloudinary(blob, kind);
  } catch (err) {
    console.warn(`[Baruga USY] Cloudinary upload (${kind}) gagal, fallback lokal:`, err);
    return null;
  }
}

/**
 * Center-crops and uploads a profile/page avatar to Cloudinary (returning a short HTTPS URL
 * to save Firestore quota). Falls back to compressed JPEG base64 only if upload fails.
 */
export async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WebP).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;

  // Primary: upload crisp 360x360 JPEG to Cloudinary CDN
  const hdCanvas = document.createElement('canvas');
  hdCanvas.width = 360;
  hdCanvas.height = 360;
  const hdCtx = hdCanvas.getContext('2d');
  if (hdCtx) {
    hdCtx.drawImage(img, sx, sy, side, side, 0, 0, 360, 360);
    const cloudUrl = await tryUploadCanvas(hdCanvas, 'avatar', 0.86);
    if (cloudUrl) return cloudUrl;
  }

  // Fallback: compact JPEG data URL if offline/unreachable
  const attempts: Array<{ size: number; quality: number }> = [
    { size: 160, quality: 0.78 },
    { size: 140, quality: 0.68 },
    { size: 120, quality: 0.56 },
  ];

  for (const { size, quality } of attempts) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= MAX_AVATAR_DATA_URL_LENGTH) {
      return out;
    }
  }

  throw new Error('Ukuran gambar terlalu besar setelah dikompresi. Coba pilih foto lain.');
}

export function sanitizeAvatarUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_AVATAR_DATA_URL_LENGTH) return '';
  if (trimmed.startsWith('data:image/')) {
    return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
      ? trimmed
      : '';
  }
  if (trimmed.length <= 500 && (trimmed.startsWith('https://') || trimmed.startsWith('http://'))) {
    return trimmed;
  }
  return '';
}

/**
 * Uploads a wide hero/profile banner to Cloudinary (max 1280px wide) to avoid base64 in Firestore.
 * Falls back to compressed JPEG data URL only if Cloudinary is temporarily unreachable.
 */
export async function compressBannerFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WebP).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const hdScale = Math.min(1, 1280 / img.width);
  const hdW = Math.max(1, Math.round(img.width * hdScale));
  const hdH = Math.max(1, Math.round(img.height * hdScale));
  const hdCanvas = document.createElement('canvas');
  hdCanvas.width = hdW;
  hdCanvas.height = hdH;
  const hdCtx = hdCanvas.getContext('2d');
  if (hdCtx) {
    hdCtx.drawImage(img, 0, 0, hdW, hdH);
    const cloudUrl = await tryUploadCanvas(hdCanvas, 'banner', 0.85);
    if (cloudUrl) return cloudUrl;
  }

  const attempts: Array<{ maxW: number; quality: number }> = [
    { maxW: 1200, quality: 0.78 },
    { maxW: 1000, quality: 0.7 },
    { maxW: 820, quality: 0.62 },
    { maxW: 680, quality: 0.54 },
  ];

  for (const { maxW, quality } of attempts) {
    const scale = Math.min(1, maxW / img.width);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
    ctx.drawImage(img, 0, 0, w, h);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= MAX_BANNER_DATA_URL_LENGTH) {
      return out;
    }
  }

  throw new Error('Ukuran banner terlalu besar. Coba gunakan tautan gambar https://.');
}

export function sanitizeBannerUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_BANNER_DATA_URL_LENGTH) return '';
  if (trimmed.startsWith('data:image/')) {
    return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
      ? trimmed
      : '';
  }
  if (trimmed.length <= 500 && (trimmed.startsWith('https://') || trimmed.startsWith('http://'))) {
    return trimmed;
  }
  return '';
}

/**
 * Uploads an attached chat image to Cloudinary (max 1080px) returning a short CDN URL.
 * Falls back to compressed JPEG data URL only if Cloudinary is temporarily unreachable.
 */
export async function compressChatImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WebP).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const hdScale = Math.min(1, 1080 / Math.max(img.width, img.height));
  const hdW = Math.max(1, Math.round(img.width * hdScale));
  const hdH = Math.max(1, Math.round(img.height * hdScale));
  const hdCanvas = document.createElement('canvas');
  hdCanvas.width = hdW;
  hdCanvas.height = hdH;
  const hdCtx = hdCanvas.getContext('2d');
  if (hdCtx) {
    hdCtx.drawImage(img, 0, 0, hdW, hdH);
    const cloudUrl = await tryUploadCanvas(hdCanvas, 'chat', 0.85);
    if (cloudUrl) return cloudUrl;
  }

  const attempts: Array<{ maxW: number; quality: number }> = [
    { maxW: 900, quality: 0.76 },
    { maxW: 720, quality: 0.68 },
    { maxW: 560, quality: 0.58 },
    { maxW: 440, quality: 0.5 },
  ];

  for (const { maxW, quality } of attempts) {
    const scale = Math.min(1, maxW / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
    ctx.drawImage(img, 0, 0, w, h);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= MAX_CHAT_IMAGE_DATA_URL_LENGTH) {
      return out;
    }
  }

  throw new Error('Ukuran gambar terlalu besar setelah dikompresi. Coba pilih foto lain.');
}

export function sanitizeChatImageUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_CHAT_IMAGE_DATA_URL_LENGTH) return '';
  if (trimmed.startsWith('data:image/')) {
    return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
      ? trimmed
      : '';
  }
  if (trimmed.length <= 500 && (trimmed.startsWith('https://') || trimmed.startsWith('http://'))) {
    return trimmed;
  }
  return '';
}

export async function readFileAsDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WebP).');
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gambar tidak dapat diproses.'));
    el.src = src;
  });
}

/**
 * Exports a cropped image from normalized pan/zoom parameters (sx, sy, sw, sh in natural image pixels),
 * uploading directly to Cloudinary for razor-sharp quality and near-zero Firestore storage cost.
 * Falls back to compressed JPEG data URL only if Cloudinary upload fails.
 */
export async function exportCroppedImage(params: {
  img: HTMLImageElement;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  mode: 'avatar' | 'banner';
}): Promise<string> {
  const { img, sx, sy, sw, sh, mode } = params;

  // Primary: crisp upload to Cloudinary CDN
  const hdW = mode === 'avatar' ? 360 : 1280;
  const hdH = mode === 'avatar' ? 360 : 480;
  const hdCanvas = document.createElement('canvas');
  hdCanvas.width = hdW;
  hdCanvas.height = hdH;
  const hdCtx = hdCanvas.getContext('2d');
  if (hdCtx) {
    hdCtx.drawImage(img, sx, sy, sw, sh, 0, 0, hdW, hdH);
    const cloudUrl = await tryUploadCanvas(hdCanvas, mode, 0.86);
    if (cloudUrl) return cloudUrl;
  }

  // Fallback: compact JPEG data URL if offline/unreachable
  const maxBytes = mode === 'avatar' ? MAX_AVATAR_DATA_URL_LENGTH : MAX_BANNER_DATA_URL_LENGTH;
  const attempts =
    mode === 'avatar'
      ? [
          { w: 180, h: 180, quality: 0.8 },
          { w: 150, h: 150, quality: 0.72 },
          { w: 120, h: 120, quality: 0.58 },
        ]
      : [
          { w: 1080, h: 405, quality: 0.78 },
          { w: 900, h: 338, quality: 0.7 },
          { w: 720, h: 270, quality: 0.6 },
          { w: 600, h: 225, quality: 0.52 },
        ];

  for (const { w, h, quality } of attempts) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= maxBytes) {
      return out;
    }
  }
  throw new Error('Ukuran gambar terlalu besar setelah dikompresi. Coba pilih foto lain.');
}

export const MAX_DAILY_POST_IMAGE_UPLOADS = 3;
export const MAX_POST_IMAGE_RAW_BYTES = 5 * 1024 * 1024;
const ALLOWED_POST_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function getLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPostQuotaStorageKey(uid: string): string {
  return `baruga_post_img_quota_${uid}_${getLocalDateKey()}`;
}

export function getUsedPostImageUploadsToday(uid: string): number {
  if (!uid || typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(getPostQuotaStorageKey(uid));
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function getRemainingPostImageUploads(uid: string, isAdmin = false): number {
  if (isAdmin) return Number.POSITIVE_INFINITY;
  const used = getUsedPostImageUploadsToday(uid);
  return Math.max(0, MAX_DAILY_POST_IMAGE_UPLOADS - used);
}

export function recordPostImageUpload(uid: string): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    const used = getUsedPostImageUploadsToday(uid);
    window.localStorage.setItem(getPostQuotaStorageKey(uid), String(used + 1));
  } catch {
    // Ignore storage quota errors
  }
}

export function validatePostImageFile(file: File): string | null {
  if (!ALLOWED_POST_IMAGE_TYPES.has(file.type.toLowerCase())) {
    return 'Pilih file gambar JPG, PNG, atau WebP.';
  }
  if (file.size > MAX_POST_IMAGE_RAW_BYTES) {
    return 'Ukuran file maksimal 5 MB.';
  }
  return null;
}

/**
 * Resizes a post image client-side (max 1080px JPEG q=0.82, ~80-160 KB) and uploads
 * ONLY to Cloudinary (no base64 fallback) to keep Firestore feed reads ultra-cheap
 * and Cloudinary free-tier usage minimal.
 */
export async function uploadPostImageFile(file: File): Promise<string> {
  const validationError = validatePostImageFile(file);
  if (validationError) throw new Error(validationError);
  if (!isCloudinaryConfigured()) {
    throw new Error('Layanan penyimpanan gambar belum dikonfigurasi.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const maxSide = 1080;
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
  ctx.drawImage(img, 0, 0, w, h);

  const blob = await canvasToBlob(canvas, 0.82);
  if (!blob) throw new Error('Gagal mengompresi gambar sebelum diunggah.');

  const url = await uploadImageToCloudinary(blob, 'post');
  const safe = sanitizePostImageUrl(url);
  if (!safe) throw new Error('Tautan gambar hasil unggah tidak valid.');
  return safe;
}

export function sanitizePostImageUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 500) return '';
  if (!trimmed.startsWith('https://')) return '';
  return trimmed;
}

