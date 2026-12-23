/**
 * Input validation + XSS hardening.
 *
 * Defence in depth:
 *  1. Server strips HTML tags / dangerous characters & control chars and
 *     enforces length + whitelist rules (this file).
 *  2. The Vue front-end only renders wish text through `{{ }}` interpolation
 *     (textContent, auto-escaped) — never v-html.
 */
import { verifyPhotoUrl, isPreset } from './photo.js';

/** Every wish flies in the firework as a polaroid (its own uploaded photo or a built-in preset). */
export const POLAROID = 'polaroid';

/** Polaroid frame colours the visitor can choose (first = default, also for older wishes). */
export const FRAMES = ['gold', 'red', 'black'];
export const frameOf = (v) => (FRAMES.includes(v) ? v : FRAMES[0]);

// message: no visible limit; 10 000 code points is only an anti-abuse safety cap
export const LIMITS = { nickname: 24, message: 10000, messageMin: 200 };

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;
const HTML_TAGS = /<\/?[a-z!][^>]*>/gi;
const DANGEROUS = /[<>`]/g;
const JS_PROTOCOL = /(javascript|vbscript|data)\s*:/gi;

export function cleanText(input, maxLen) {
  if (typeof input !== 'string') return '';
  let s = input.normalize('NFC');
  s = s.replace(CONTROL_CHARS, '');
  s = s.replace(HTML_TAGS, '');
  s = s.replace(DANGEROUS, '');
  s = s.replace(JS_PROTOCOL, '');
  s = s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  // Count by code points so emoji / Thai combining marks are not split badly
  const chars = Array.from(s);
  if (chars.length > maxLen) s = chars.slice(0, maxLen).join('').trim();
  return s;
}

/**
 * A wish's photo: { preset: 'preset-07' } or { url, sig, key } signed by /api/upload.
 * An uploaded URL must come from our own /api/upload (signed), never from the client directly.
 * @returns {{ photo: object|null, error?: 'required'|'invalid' }}
 */
export function parsePhoto(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  if (p.preset !== undefined) return isPreset(p.preset) ? { photo: { preset: p.preset } } : { photo: null, error: 'invalid' };
  if (p.url !== undefined) {
    if (!verifyPhotoUrl(p.url, p.sig)) return { photo: null, error: 'invalid' };
    return { photo: { url: p.url, key: typeof p.key === 'string' && /^[\w-]{1,64}$/.test(p.key) ? p.key : null } };
  }
  return { photo: null, error: 'required' };
}

/**
 * body.photo: { preset: 'preset-07' }  or  { url, sig, key } signed by /api/upload
 * body.frame: 'gold' | 'red' | 'black' (anything else falls back to gold)
 * opts.minMessage: shortest letter accepted (public form: LIMITS.messageMin; admin: 1)
 * @returns {{ ok: true, value: {nickname, message, ornamentType, photo, frame} } | { ok: false, errors: Record<string,string> }}
 */
export function validateWishInput(body, { minMessage = LIMITS.messageMin } = {}) {
  const errors = {};
  if (!body || typeof body !== 'object') return { ok: false, errors: { body: 'invalid_body' } };

  const rawNick = typeof body.nickname === 'string' ? body.nickname : '';
  const rawMsg = typeof body.message === 'string' ? body.message : '';
  if (Array.from(rawNick.trim()).length > LIMITS.nickname * 2) errors.nickname = 'too_long';
  if (Array.from(rawMsg.trim()).length > LIMITS.message) errors.message = 'too_long';

  const nickname = cleanText(rawNick, LIMITS.nickname).replace(/\n/g, ' ');
  const message = cleanText(rawMsg, LIMITS.message);

  if (!nickname) errors.nickname = errors.nickname || 'required';
  if (!message) errors.message = errors.message || 'required';
  else if (Array.from(message).length < minMessage) errors.message = errors.message || 'too_short';
  const { photo, error: photoError } = parsePhoto(body.photo);
  if (photoError) errors.photo = photoError;

  // Honeypot field: real users never fill it (hidden input on the form)
  if (typeof body.website === 'string' && body.website.trim() !== '') errors.body = 'spam';

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { nickname, message, ornamentType: POLAROID, photo, frame: frameOf(body.frame) } };
}

const LANG_CODES = ['zh', 'en', 'th', 'other'];

/**
 * Admin edit of an existing wish. Everything except the submit date may change.
 * body.photo is optional: leave it out to keep the current photo.
 * Empty translations fall back to the original text.
 * @returns {{ ok: true, value: object } | { ok: false, errors: Record<string,string> }}
 */
export function validateAdminEdit(body) {
  const errors = {};
  if (!body || typeof body !== 'object') return { ok: false, errors: { body: 'invalid_body' } };
  const str = (v) => (typeof v === 'string' ? v : '');
  const c = body.content && typeof body.content === 'object' ? body.content : {};

  const rawNick = str(body.nickname);
  if (Array.from(rawNick.trim()).length > LIMITS.nickname) errors.nickname = 'too_long';
  const nickname = cleanText(rawNick, LIMITS.nickname).replace(/\n/g, ' ');
  if (!nickname) errors.nickname = errors.nickname || 'required';


  const originalLang = LANG_CODES.includes(body.originalLang) ? body.originalLang : 'other';

  const content = {};
  for (const k of ['original', 'zh', 'en', 'th']) {
    if (Array.from(str(c[k]).trim()).length > LIMITS.message) errors[k] = 'too_long';
    content[k] = cleanText(str(c[k]), LIMITS.message);
  }
  if (Array.from(content.original).length < 2) errors.original = errors.original || 'required';
  for (const k of ['zh', 'en', 'th']) if (!content[k]) content[k] = content.original;

  if (Object.keys(errors).length) return { ok: false, errors };
  const value = { nickname, originalLang, content };
  if (body.frame !== undefined) {
    if (FRAMES.includes(body.frame)) value.frame = body.frame;
    else errors.frame = 'invalid';
  }
  if (body.photo !== undefined) {
    const { photo, error } = parsePhoto(body.photo);
    if (error) errors.photo = error;
    else value.photo = photo;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value };
}
