/**
 * Free, key-less translation with graceful degradation:
 *
 *   1. Google Translate public endpoint (translate.googleapis.com/translate_a/single, client=gtx)
 *      - also gives us automatic source-language detection
 *   2. MyMemory API (api.mymemory.translated.net) as a fallback
 *   3. If everything fails → keep the original text for that language
 *      (the wish is still saved; `translationStatus` records what happened)
 */
import { fixNames } from './names.js';

export const SUPPORTED_LANGS = ['zh', 'en', 'th'];
const TIMEOUT_MS = 4500;
const GOOGLE_CHUNK_CHARS = 600;     // keeps the GET URL well under URL-length limits
const MYMEMORY_CHUNK_BYTES = 480;   // MyMemory free tier rejects q > 500 bytes
const MYMEMORY_MAX_CHUNKS = 10;     // beyond this the fallback would be too slow / hit quota
const CONCURRENCY = 4;              // parallel requests per language
const BUDGET_MS = 7000;             // stay inside the Netlify function timeout (10 s)

/**
 * Split long text into chunks no larger than `fits(chunk)` allows, preferring paragraph and
 * sentence boundaries; whitespace between chunks is kept on the chunks themselves so the
 * translated pieces can be glued back together with the original spacing.
 */
export function splitText(text, fits) {
  if (fits(text)) return [text];
  const sentences = text.match(/[^\n。！？!?.;；]+[\n。！？!?.;；]*\s*|\s+/g) || [text];
  const pieces = [];
  for (const sen of sentences) {
    if (fits(sen)) { pieces.push(sen); continue; }
    // a single over-long "sentence": hard-split by code points
    let cur = '';
    for (const ch of Array.from(sen)) {
      if (cur && !fits(cur + ch)) { pieces.push(cur); cur = ''; }
      cur += ch;
    }
    if (cur) pieces.push(cur);
  }
  const chunks = [];
  let cur = '';
  for (const p of pieces) {
    if (cur && !fits(cur + p)) { chunks.push(cur); cur = ''; }
    cur += p;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

const byChars = (n) => (s) => s.length <= n;
const byBytes = (n) => (s) => Buffer.byteLength(s, 'utf8') <= n;

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Translate chunk by chunk, keeping each chunk's leading / trailing whitespace (incl. newlines). */
async function translateChunked(text, chunkFits, translateOne, target) {
  const chunks = splitText(text, chunkFits);
  let detected = null;
  const parts = await mapLimit(chunks, CONCURRENCY, async (chunk, i) => {
    const lead = chunk.match(/^\s*/)[0];
    const trail = chunk.slice(lead.length).match(/\s*$/)[0];
    const core = chunk.trim();
    if (!core) return chunk;
    const r = await translateOne(core);
    if (i === 0) detected = r.detected ?? null;
    return lead + r.text + trail;
  });
  // sentence boundaries without whitespace (e.g. Chinese "。") need a space in en / th
  let out = '';
  for (const p of parts) {
    if (out && target !== 'zh' && !/\s$/.test(out) && !/^\s/.test(p)) out += ' ';
    out += p;
  }
  return { text: out.trim(), detected, chunks: chunks.length };
}


/** Cheap script-based detection used when no service tells us the language. */
export function detectLangHeuristic(text) {
  const thai = (text.match(/[\u0E00-\u0E7F]/g) || []).length;
  const cjk = (text.match(/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const max = Math.max(thai, cjk, latin);
  if (max === 0) return 'en';
  if (max === thai) return 'th';
  if (max === cjk) return 'zh';
  return 'en';
}

/** Normalise any detected code ('zh-CN', 'zh-TW', 'th', 'en-US' ...) to zh|en|th or 'other' */
function normaliseLang(code) {
  if (!code) return null;
  const c = String(code).toLowerCase();
  if (c.startsWith('zh')) return 'zh';
  if (c.startsWith('th')) return 'th';
  if (c.startsWith('en')) return 'en';
  return 'other';
}

async function fetchWithTimeout(url, ms = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WishTree/1.0)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const GOOGLE_TL = { zh: 'zh-CN', en: 'en', th: 'th' };
const MYMEMORY_CODE = { zh: 'zh-CN', en: 'en-GB', th: 'th-TH' };

async function googleTranslateOne(text, target, source = 'auto') {
  const url =
    'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t' +
    `&sl=${encodeURIComponent(source)}&tl=${encodeURIComponent(GOOGLE_TL[target])}` +
    `&q=${encodeURIComponent(text)}`;
  const data = await fetchWithTimeout(url);
  // data[0] = [[translatedChunk, originalChunk, ...], ...]; data[2] = detected source lang
  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('google: bad payload');
  const translated = data[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('').trim();
  if (!translated) throw new Error('google: empty');
  return { text: translated, detected: normaliseLang(data[2]) };
}

async function myMemoryTranslateOne(text, target, source) {
  const url =
    'https://api.mymemory.translated.net/get' +
    `?q=${encodeURIComponent(text)}&langpair=${MYMEMORY_CODE[source]}|${MYMEMORY_CODE[target]}`;
  const data = await fetchWithTimeout(url);
  const out = data?.responseData?.translatedText;
  if (!out || Number(data.responseStatus) !== 200) throw new Error('mymemory: ' + (data?.responseDetails || 'failed'));
  if (/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(out)) throw new Error('mymemory: quota');
  return { text: decodeEntities(out).trim() };
}

function googleTranslate(text, target, source = 'auto') {
  return translateChunked(text, byChars(GOOGLE_CHUNK_CHARS), (c) => googleTranslateOne(c, target, source), target);
}

function myMemoryTranslate(text, target, source) {
  const fits = byBytes(MYMEMORY_CHUNK_BYTES);
  if (splitText(text, fits).length > MYMEMORY_MAX_CHUNKS) return Promise.reject(new Error('mymemory: text too long'));
  return translateChunked(text, fits, (c) => myMemoryTranslateOne(c, target, source), target);
}

function decodeEntities(s) {
  return s
    .replace(/&#39;|&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '')
    .replace(/&gt;/g, '')
    .replace(/&amp;/g, '&');
}

/** Strip anything a translation service could inject before storing it. */
function safe(s) {
  return String(s).replace(/[<>`]/g, '').slice(0, 60000);
}

/**
 * Translate `text` into zh, en and th.
 * @returns {Promise<{ originalLang: string, content: {original, zh, en, th}, translationStatus: Record<string,string> }>}
 */
export async function translateToAll(text) {
  const startedAt = Date.now();
  const heuristic = detectLangHeuristic(text);
  let originalLang = heuristic;
  const content = { original: text };
  const status = {};

  // Step 1 — try English first via Google with auto-detect to learn the real source language.
  let detected = null;
  try {
    const r = await googleTranslate(text, 'en', 'auto');
    detected = r.detected;
    content.en = safe(r.text);
    status.en = 'google';
  } catch (e) {
    console.warn('[translate] google en failed:', e.message);
  }
  if (detected && detected !== 'other') originalLang = detected;
  else if (detected === 'other') originalLang = 'other';

  // The source text is already in its own language — no translation needed.
  if (SUPPORTED_LANGS.includes(originalLang)) {
    content[originalLang] = text;
    status[originalLang] = 'original';
  }

  // Step 2 — fill the remaining languages in parallel, each with its own fallback chain.
  const pending = SUPPORTED_LANGS.filter((l) => !content[l]);
  await Promise.all(
    pending.map(async (target) => {
      try {
        const r = await googleTranslate(text, target, 'auto');
        content[target] = safe(r.text);
        status[target] = 'google';
        return;
      } catch (e) {
        console.warn(`[translate] google ${target} failed:`, e.message);
      }
      const myMemorySource = SUPPORTED_LANGS.includes(originalLang) ? originalLang : heuristic;
      if (myMemorySource !== target && Date.now() - startedAt < BUDGET_MS - TIMEOUT_MS) {
        try {
          const r = await myMemoryTranslate(text, target, myMemorySource);
          content[target] = safe(r.text);
          status[target] = 'mymemory';
          return;
        } catch (e) {
          console.warn(`[translate] mymemory ${target} failed:`, e.message);
        }
      }
      content[target] = text; // final degradation: show the original
      status[target] = 'fallback-original';
    })
  );

  return {
    originalLang,
    // the person's name, spelled the way each language should spell it (LatteKim in zh + en, ลาเต้คิม in th)
    content: fixNames({ original: content.original, zh: content.zh, en: content.en, th: content.th }),
    translationStatus: status,
  };
}
