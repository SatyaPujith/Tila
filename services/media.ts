// Image helpers for lecturer-authored content.
//
// Images are stored on the server (POST /api/media) and referenced inside the
// Markdown text as ![alt](/api/media/<key>), exactly where the lecturer put them.
import { API_BASE_URL } from './apiService';
import { platformApi } from './platformApi';

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const MAX_SIDE = 2400;

const apiOrigin = (() => {
  try { return new URL(API_BASE_URL, window.location.href).origin; } catch { return window.location.origin; }
})();

const SAFE_DATA_URL = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i;

/** Turns an image reference from Markdown into a URL safe to put in <img src>, or null. */
export const resolveMediaUrl = (src: string): string | null => {
  const s = String(src || '').trim();
  if (!s) return null;
  if (s.startsWith('/api/media/')) return apiOrigin + s;
  if (SAFE_DATA_URL.test(s)) return s;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) ? u.href : null;
  } catch {
    return null;
  }
};

export const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error('Could not read the image'));
  r.readAsDataURL(blob);
});

// Large photos/screenshots are scaled down so they stay under the upload limit.
// GIFs are left alone (re-encoding would drop the animation).
const shrinkIfNeeded = async (blob: Blob): Promise<Blob> => {
  if (blob.type === 'image/gif') return blob;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(blob); } catch { return blob; }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  if (scale === 1 && blob.size <= MAX_UPLOAD_BYTES) { bmp.close(); return blob; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  for (const q of [0.9, 0.8, 0.65, 0.5]) {
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', q));
    if (out && out.size <= MAX_UPLOAD_BYTES) return out;
  }
  return blob;
};

const dataUrlToBlob = async (dataUrl: string) => (await fetch(dataUrl)).blob();

/** Uploads one image (File/Blob or data: URL) and returns its /api/media URL. */
export const uploadImage = async (input: Blob | string): Promise<string> => {
  let blob = typeof input === 'string' ? await dataUrlToBlob(input) : input;
  if (blob.type && !IMAGE_TYPES.includes(blob.type)) throw new Error('Only PNG, JPEG, GIF and WebP images are supported');
  blob = await shrinkIfNeeded(blob);
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error('Image is larger than 3 MB');
  const { url } = await platformApi.media.upload(await blobToDataUrl(blob));
  return url;
};

const DATA_IMG_IN_MD = /!\[([^\]]*)\]\((data:image\/[a-z]+;base64,[^)\s]+)\)/gi;

/** Collects every distinct inline data: image found in the given texts. */
export const findDataImages = (texts: string[]) => {
  const set = new Set<string>();
  for (const t of texts) for (const m of String(t || '').matchAll(DATA_IMG_IN_MD)) set.add(m[2]);
  return [...set];
};

/** Uploads data: images (each distinct image once) and returns a map data URL -> media URL. */
export const uploadDataImages = async (dataUrls: string[], onProgress?: (done: number, total: number) => void) => {
  const map = new Map<string, string>();
  let done = 0;
  const queue = [...dataUrls];
  const worker = async () => {
    while (queue.length) {
      const d = queue.shift()!;
      map.set(d, await uploadImage(d));
      onProgress?.(++done, dataUrls.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return map;
};

export const replaceDataImages = (text: string, map: Map<string, string>) =>
  String(text || '').replace(DATA_IMG_IN_MD, (all, alt, d) => (map.has(d) ? `![${alt}](${map.get(d)})` : all));
