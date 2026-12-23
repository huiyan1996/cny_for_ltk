/**
 * API client. Falls back to "demo mode" (sample + localStorage wishes) when the
 * Netlify Functions backend is unreachable — e.g. running plain `vite` locally.
 */
import { DEMO_WISHES } from './demoWishes.js';
import { PREVIEW_ONLY } from '../constants.js';
import { compressPhoto, blobToDataUrl } from '../photo/compress.js';

const API = '/api/wishes';
const UPLOAD_API = '/api/upload';
const LOCAL_KEY = 'wishtree.localWishes';

function localWishes() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
  } catch {
    return [];
  }
}

/** localStorage is ~5 MB: drop the oldest local photos first if it is full. */
function saveLocal(wish) {
  let list = [wish, ...localWishes()].slice(0, 50);
  for (let i = 0; i < 50; i++) {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
      return;
    } catch {
      const idx = list.findLastIndex((w, j) => j > 0 && w.photo);
      if (idx < 0) return;
      list = list.filter((_, j) => j !== idx);
    }
  }
}

export class ApiError extends Error {
  constructor(code, status, fields) {
    super(code);
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

/** @returns {Promise<{ wishes: any[], demo: boolean }>} */
export async function fetchWishes() {
  if (PREVIEW_ONLY) return { wishes: DEMO_WISHES, demo: false }; // static preview: sample wishes, no warning
  try {
    const res = await fetch(API, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.includes('application/json')) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    return { wishes: Array.isArray(data.wishes) ? data.wishes : [], demo: false };
  } catch (e) {
    console.warn('[api] backend unavailable, using demo data:', e.message);
    return { wishes: [...localWishes(), ...DEMO_WISHES], demo: true };
  }
}

/**
 * Upload a (compressed) photo to picui via /api/upload. Pass the admin token to upload after the deadline.
 * @returns {Promise<{ url, sig, key, src, demo: boolean }>}
 */
export async function uploadPhoto(blob, { token = '' } = {}) {
  let res;
  try {
    const headers = { 'Content-Type': blob.type || 'image/jpeg', Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) };
    res = await fetch(UPLOAD_API, { method: 'POST', headers, body: blob });
  } catch {
    throw new ApiError('network', 0);
  }
  const type = res.headers.get('content-type') || '';
  // No functions running (vite only) → demo mode: keep a small copy inside this browser
  if (!type.includes('application/json') && (res.status === 404 || res.status === 405 || res.ok)) {
    const small = await compressPhoto(new File([blob], 'p.jpg', { type: blob.type || 'image/jpeg' }), { maxEdge: 640 });
    return { src: await blobToDataUrl(small.blob), demo: true };
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return { ...data, demo: false };
  if (data.error === 'closed') throw new ApiError('closed', res.status);
  if (res.status === 429) throw new ApiError('rate_limited', 429);
  if (res.status === 413 || res.status === 415) throw new ApiError('photo_invalid', res.status);
  throw new ApiError('upload_failed', res.status);
}

/** @returns {Promise<{ wish: any, demo: boolean }>} */
/**
 * @param photo  { preset, src } for a built-in picture, or the uploadPhoto() result
 */
export async function createWish({ nickname, message, photo = null, frame = 'gold', website = '' }) {
  const sent = photo?.preset ? { preset: photo.preset } : photo && !photo.demo ? { url: photo.url, sig: photo.sig, key: photo.key } : null;
  let res;
  try {
    res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ nickname, message, frame, website, ...(sent ? { photo: sent } : {}) }),
    });
  } catch {
    throw new ApiError('network', 0);
  }

  const type = res.headers.get('content-type') || '';
  // No functions running (vite only / 404 HTML) → demo mode, keep it in this browser
  if (!type.includes('application/json') && (res.status === 404 || res.status === 405 || res.ok)) {
    const wish = {
      _id: 'local-' + Date.now().toString(36),
      nickname,
      originalLang: 'other',
      content: { original: message, zh: message, en: message, th: message },
      ornamentType: 'polaroid',
      frame,
      ...(photo?.src ? { photo: { src: photo.src } } : {}),
      createdAt: new Date().toISOString(),
    };
    saveLocal(wish);
    return { wish, demo: true };
  }

  const data = await res.json().catch(() => ({}));
  if (res.ok) return { wish: data.wish, demo: false, pending: !!data.pending };
  if (data.error === 'closed') throw new ApiError('closed', res.status);
  if (res.status === 429) throw new ApiError('rate_limited', 429);
  if (res.status === 400) throw new ApiError('validation', 400, data.fields || {});
  throw new ApiError('server', res.status);
}
