export const MAX_PROFILE_PHOTO_LENGTH = 40000;

export function isValidProfilePhotoUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > MAX_PROFILE_PHOTO_LENGTH) return false;
  if (
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  ) {
    return true;
  }
  if (/^https:\/\/[^\s<>"{}|\\^`[\]]+$/.test(trimmed)) {
    return true;
  }
  return false;
}

export async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a PNG, JPG, or WebP image file.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image is too large. Please select an image under 12 MB.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected image.'));
    };
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  const size = 160;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas unavailable.');
  }

  const srcW = img.naturalWidth || img.width || size;
  const srcH = img.naturalHeight || img.height || size;
  const side = Math.min(srcW, srcH);
  const sx = Math.max(0, (srcW - side) / 2);
  const sy = Math.max(0, (srcH - side) / 2);

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

  let encoded = canvas.toDataURL('image/jpeg', 0.8);
  if (encoded.length > MAX_PROFILE_PHOTO_LENGTH) {
    encoded = canvas.toDataURL('image/jpeg', 0.62);
  }
  if (encoded.length > MAX_PROFILE_PHOTO_LENGTH) {
    canvas.width = 120;
    canvas.height = 120;
    ctx.clearRect(0, 0, 120, 120);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, 120, 120);
    encoded = canvas.toDataURL('image/jpeg', 0.65);
  }
  if (!isValidProfilePhotoUrl(encoded) || !encoded) {
    throw new Error('Could not optimize this image cleanly.');
  }
  return encoded;
}
