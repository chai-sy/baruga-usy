const MAX_AVATAR_DATA_URL_LENGTH = 34000;

/**
 * Center-crops and compresses a chosen image file to a lightweight square JPEG data URL
 * so profile pictures work 100% free inside Firestore without Firebase Storage.
 */
export async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WebP).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gambar tidak dapat diproses.'));
    el.src = rawDataUrl;
  });

  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;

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
