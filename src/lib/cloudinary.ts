export type CloudinaryImageKind = 'avatar' | 'banner' | 'chat' | 'post';

const DEFAULT_CLOUD_NAME = 'bz08ifae';
const DEFAULT_UPLOAD_PRESET = 'baruga_usy_images';
const UPLOAD_TIMEOUT_MS = 20_000;

export function getCloudinaryConfig(): { cloudName: string; uploadPreset: string } {
  const cloudName = (
    (import.meta.env?.VITE_CLOUDINARY_CLOUD_NAME as string | undefined) || DEFAULT_CLOUD_NAME
  ).trim();
  const uploadPreset = (
    (import.meta.env?.VITE_CLOUDINARY_UPLOAD_PRESET as string | undefined) || DEFAULT_UPLOAD_PRESET
  ).trim();
  return { cloudName, uploadPreset };
}

export function isCloudinaryConfigured(): boolean {
  const { cloudName, uploadPreset } = getCloudinaryConfig();
  return Boolean(cloudName && uploadPreset);
}

/**
 * Injects lightweight Cloudinary delivery transformations (`f_auto,q_auto` + resize bounds)
 * so images load fast in WebP/AVIF while keeping URLs well under the 500-char Firestore limit.
 */
function optimizeCloudinaryUrl(secureUrl: string, kind: CloudinaryImageKind): string {
  const transform =
    kind === 'avatar'
      ? 'f_auto,q_auto,w_320,h_320,c_fill'
      : kind === 'banner'
      ? 'f_auto,q_auto,w_1280,c_limit'
      : kind === 'post'
      ? 'f_auto,q_auto'
      : 'f_auto,q_auto,w_1080,c_limit';
  const marker = '/image/upload/';
  if (!secureUrl.includes(marker)) return secureUrl;
  const optimized = secureUrl.replace(marker, `${marker}${transform}/`);
  return optimized.length <= 500 ? optimized : secureUrl;
}

/**
 * Uploads an image Blob/File to Cloudinary using an unsigned upload preset
 * and returns a compact, CDN-optimized HTTPS URL to store in Firestore
 * (saving 99%+ Firestore read/write unit overhead compared to inline base64).
 */
export async function uploadImageToCloudinary(
  blob: Blob | File,
  kind: CloudinaryImageKind
): Promise<string> {
  const { cloudName, uploadPreset } = getCloudinaryConfig();
  if (!cloudName || !uploadPreset) {
    throw new Error('Konfigurasi Cloudinary belum tersedia.');
  }

  const formData = new FormData();
  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
  const filename = blob instanceof File && blob.name ? blob.name : `baruga_${kind}_${Date.now()}.${ext}`;
  formData.append('file', blob, filename);
  formData.append('upload_preset', uploadPreset);
  formData.append('folder', `baruga_usy/${kind}`);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);

  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Upload Cloudinary gagal (${res.status}).`);
    }
    const data = (await res.json()) as { secure_url?: string };
    const secureUrl = typeof data.secure_url === 'string' ? data.secure_url.trim() : '';
    if (!secureUrl.startsWith('https://')) {
      throw new Error('URL hasil unggah Cloudinary tidak valid.');
    }
    return optimizeCloudinaryUrl(secureUrl, kind);
  } finally {
    window.clearTimeout(timer);
  }
}
