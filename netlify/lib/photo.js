/**
 * Polaroid photos: upload to picui.cn, sign the resulting URL, proxy it back same-origin.
 *
 *  - The browser never talks to picui directly. /api/upload forwards the image with the
 *    server-side PICUI_TOKEN (or as a guest upload when no token is set).
 *  - Every URL that picui returns is signed with an HMAC. create-wish only accepts a photo
 *    whose signature checks out, so nobody can hang an arbitrary third-party URL in the firework.
 *  - picui does not send CORS headers, and WebGL refuses cross-origin pixels without them,
 *    so images are served back through /api/photo (same origin, cached by Netlify's CDN).
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const PICUI_API = (process.env.PICUI_API_BASE || 'https://picui.cn/api/v1').replace(/\/+$/, '');
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // the client compresses to well under this

function secret() {
  return (
    process.env.PHOTO_SIGNING_SECRET ||
    createHash('sha256').update(`wish-tree-photo|${process.env.IP_HASH_SALT || ''}|${process.env.MONGODB_URI || ''}`).digest()
  );
}

export function signPhotoUrl(url) {
  return createHmac('sha256', secret()).update(String(url)).digest('base64url').slice(0, 32);
}

export function verifyPhotoUrl(url, sig) {
  if (typeof url !== 'string' || typeof sig !== 'string' || !isHttpsUrl(url)) return false;
  const a = Buffer.from(signPhotoUrl(url));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isHttpsUrl(s) {
  if (typeof s !== 'string' || s.length > 600) return false;
  try {
    return new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Same-origin path the front end loads the picture from. */
/** Built-in default photos (public/presets/preset-01.webp …), chosen instead of uploading. */
export const PRESET_COUNT = 18;
export const isPreset = (v) => typeof v === 'string' && /^preset-\d{2}$/.test(v) && +v.slice(7) >= 1 && +v.slice(7) <= PRESET_COUNT;
export const presetPath = (id) => `/presets/${id}.webp`;

/** Public URL of a stored photo: a built-in preset, or an uploaded photo via the signed proxy. */
export function photoSrc(photo) {
  if (!photo) return null;
  if (isPreset(photo.preset)) return presetPath(photo.preset);
  return photo.url ? photoProxyPath(photo.url) : null;
}

export function photoProxyPath(url) {
  return `/api/photo?u=${encodeURIComponent(url)}&s=${signPhotoUrl(url)}`;
}

/** Magic-byte sniffing: only real JPEG / PNG / WebP / GIF bytes are forwarded. */
export function sniffImage(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (buf.toString('ascii', 0, 4) === 'GIF8') return { mime: 'image/gif', ext: 'gif' };
  return null;
}

function authHeaders() {
  const h = { Accept: 'application/json' };
  const token = (process.env.PICUI_TOKEN || '').trim();
  if (token) h.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
  return h;
}

/**
 * Upload one image to picui.
 * @returns {Promise<{ url: string, key: string|null }>}
 */
export async function uploadToPicui(buf, { mime, ext }) {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime }), `wish-${Date.now().toString(36)}.${ext}`);
  form.append('permission', '1'); // public
  if (process.env.PICUI_STRATEGY_ID) form.append('strategy_id', process.env.PICUI_STRATEGY_ID);
  if (process.env.PICUI_ALBUM_ID) form.append('album_id', process.env.PICUI_ALBUM_ID);

  const res = await fetch(`${PICUI_API}/upload`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  const url = data?.data?.links?.url;
  if (!res.ok || data.status === false || !isHttpsUrl(url)) {
    const err = new Error(`picui upload failed: HTTP ${res.status} ${data?.message || ''}`.trim());
    err.status = res.status;
    throw err;
  }
  return { url, key: typeof data.data.key === 'string' ? data.data.key : null };
}

/** Best effort: remove images from picui (only works for images owned by PICUI_TOKEN). */
export async function deleteFromPicui(keys) {
  if (!process.env.PICUI_TOKEN) return;
  await Promise.allSettled(
    keys.filter((k) => typeof k === 'string' && /^[\w-]{1,64}$/.test(k)).map((key) =>
      fetch(`${PICUI_API}/images/${key}`, { method: 'DELETE', headers: authHeaders(), signal: AbortSignal.timeout(8000) })
    )
  );
}
