/**
 * /api/admin — wish management (password protected).
 *
 *   POST   /api/admin?action=login      { password }            → { token, expiresAt }
 *   GET    /api/admin?page=1&pageSize=50&q=...&status=pending|approved
 *                                                               → { items, total, page, pageSize, pendingCount }
 *   POST   /api/admin?action=moderate  { ids, status }        → { updated }   status: 'approved' | 'pending'
 *   PATCH  /api/admin?id=<id>           { nickname, originalLang, content{original,zh,en,th}, frame?, photo? }
 *   DELETE /api/admin                   { ids: [...] }          → { deleted }
 *   POST   /api/admin?action=translate  { text }                → { originalLang, content }
 *   POST   /api/admin?action=create     { nickname, message, photo, frame } → { wish }  (added straight into the firework)
 *
 * Every call except login needs  Authorization: Bearer <token>.
 * Same-origin only (no CORS headers) and never cached.
 */
import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getWishesCollection, getCollection } from '../lib/db.js';
import { adminConfigured, checkPassword, issueToken, verifyToken, bearer } from '../lib/auth.js';
import { validateAdminEdit, validateWishInput, LIMITS, frameOf } from '../lib/sanitize.js';
import { photoSrc, deleteFromPicui } from '../lib/photo.js';
import { translateToAll } from '../lib/translate.js';
import { fixNames } from '../lib/names.js';

const MAX_BODY_BYTES = 256 * 1024;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;           // per IP per window
const MAX_PAGE_SIZE = 100;
const MAX_BULK_DELETE = 500;

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};
const reply = (statusCode, body) => ({ statusCode, headers: HEADERS, body: JSON.stringify(body) });

const isId = (v) => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function clientIpHash(event) {
  const h = event.headers || {};
  const ip = h['x-nf-client-connection-ip'] || (h['x-forwarded-for'] || '').split(',')[0].trim() || h['client-ip'] || 'unknown';
  return createHash('sha256').update(`${process.env.IP_HASH_SALT || 'wish-tree'}|${ip}`).digest('hex').slice(0, 32);
}

function parseBody(event) {
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body || '';
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) return { error: reply(413, { error: 'payload_too_large' }) };
  if (!raw) return { value: {} };
  try {
    return { value: JSON.parse(raw) };
  } catch {
    return { error: reply(400, { error: 'invalid_json' }) };
  }
}

function toAdminWish(doc) {
  const iso = (d) => (d instanceof Date ? d.toISOString() : d || null);
  return {
    _id: String(doc._id),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
    nickname: doc.nickname,
    ornamentType: doc.ornamentType,
    frame: frameOf(doc.frame),
    photo: photoSrc(doc.photo) ? { src: photoSrc(doc.photo) } : null,
    originalLang: doc.originalLang,
    content: fixNames(doc.content || {}),
    translationStatus: doc.translationStatus || null,
    status: doc.status === 'pending' ? 'pending' : 'approved',
  };
}

/* ------------------------------------------------------------------ login */
async function login(event) {
  const ipHash = clientIpHash(event);
  let attempts = null;
  try {
    attempts = await getCollection('admin_logins');
    attempts.createIndex({ createdAt: 1 }, { expireAfterSeconds: 24 * 3600 }).catch(() => {});
    const fails = await attempts.countDocuments({ ipHash, createdAt: { $gte: new Date(Date.now() - LOGIN_WINDOW_MS) } });
    if (fails >= LOGIN_MAX_FAILS) return reply(429, { error: 'too_many_attempts' });
  } catch (e) {
    console.warn('[admin] login throttle unavailable:', e.message); // still allow login if the DB is down
  }

  const { value, error } = parseBody(event);
  if (error) return error;
  if (!checkPassword(value.password)) {
    await attempts?.insertOne({ ipHash, createdAt: new Date() }).catch(() => {});
    await new Promise((r) => setTimeout(r, 400)); // slow down guessing a little more
    return reply(401, { error: 'wrong_password' });
  }
  await attempts?.deleteMany({ ipHash }).catch(() => {});
  return reply(200, issueToken());
}

/* ------------------------------------------------------------------ list */
async function list(event) {
  const qs = event.queryStringParameters || {};
  const pageSize = Math.min(Math.max(parseInt(qs.pageSize, 10) || 50, 1), MAX_PAGE_SIZE);
  const page = Math.max(parseInt(qs.page, 10) || 1, 1);
  const q = typeof qs.q === 'string' ? qs.q.trim().slice(0, 100) : '';

  const filter = {};
  if (qs.status === 'pending') filter.status = 'pending';
  else if (qs.status === 'approved') filter.status = { $ne: 'pending' };
  if (q) {
    const re = { $regex: escapeRegex(q), $options: 'i' };
    filter.$or = [{ nickname: re }, { 'content.original': re }, { 'content.zh': re }, { 'content.en': re }, { 'content.th': re }];
  }
  const col = await getWishesCollection();
  const [total, docs, pendingCount] = await Promise.all([
    col.countDocuments(filter),
    col.find(filter, { projection: { ipHash: 0 } }).sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
    col.countDocuments({ status: 'pending' }),
  ]);
  return reply(200, { items: docs.map(toAdminWish), total, page, pageSize, pendingCount });
}

/* ------------------------------------------------------------------ edit */
async function edit(event) {
  const id = event.queryStringParameters?.id;
  if (!isId(id)) return reply(400, { error: 'invalid_id' });
  const { value, error } = parseBody(event);
  if (error) return error;
  const check = validateAdminEdit(value);
  if (!check.ok) return reply(400, { error: 'validation', fields: check.errors });

  const col = await getWishesCollection();
  // a replaced upload is removed from picui afterwards (best effort)
  const oldKey = check.value.photo ? (await col.findOne({ _id: new ObjectId(id) }, { projection: { photo: 1 } }))?.photo?.key : null;
  const res = await col.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: { ...check.value, translationStatus: { edited: 'admin' }, updatedAt: new Date() } }, // createdAt never changes
    { returnDocument: 'after', projection: { ipHash: 0 } }
  );
  const doc = res && 'value' in res ? res.value : res; // driver v5 vs v6+ return shape
  if (!doc) return reply(404, { error: 'not_found' });
  if (oldKey && oldKey !== doc.photo?.key) await deleteFromPicui([oldKey]).catch(() => {});
  return reply(200, { wish: toAdminWish(doc) });
}

/* ------------------------------------------------------------------ delete */
async function remove(event) {
  const { value, error } = parseBody(event);
  if (error) return error;
  const ids = Array.isArray(value.ids) ? [...new Set(value.ids)] : [];
  if (!ids.length || ids.length > MAX_BULK_DELETE || !ids.every(isId)) return reply(400, { error: 'invalid_ids' });
  const col = await getWishesCollection();
  const filter = { _id: { $in: ids.map((i) => new ObjectId(i)) } };
  const photoKeys = (await col.find({ ...filter, 'photo.key': { $type: 'string' } }, { projection: { 'photo.key': 1 } }).toArray()).map((d) => d.photo.key);
  const res = await col.deleteMany(filter);
  await deleteFromPicui(photoKeys).catch(() => {}); // best effort; never blocks the delete
  return reply(200, { deleted: res.deletedCount });
}

/* ------------------------------------------------------------------ approve / unpublish */
async function moderate(event) {
  const { value, error } = parseBody(event);
  if (error) return error;
  const ids = Array.isArray(value.ids) ? [...new Set(value.ids)] : [];
  if (!ids.length || ids.length > MAX_BULK_DELETE || !ids.every(isId)) return reply(400, { error: 'invalid_ids' });
  if (value.status !== 'approved' && value.status !== 'pending') return reply(400, { error: 'invalid_status' });
  const col = await getWishesCollection();
  const res = await col.updateMany(
    { _id: { $in: ids.map((i) => new ObjectId(i)) } },
    { $set: { status: value.status, reviewedAt: new Date() } }
  );
  return reply(200, { updated: res.modifiedCount });
}

/* ------------------------------------------------------------------ add a polaroid */
// For letters sent to an admin privately: no deadline, no minimum length, no rate limit,
// and it goes straight into the firework (status 'approved').
async function create(event) {
  const { value, error } = parseBody(event);
  if (error) return error;
  const check = validateWishInput(value, { minMessage: 1 });
  if (!check.ok) return reply(400, { error: 'validation', fields: check.errors });
  const { nickname, message, ornamentType, photo, frame } = check.value;
  const { originalLang, content, translationStatus } = await translateToAll(message);
  const now = new Date();
  const doc = { nickname, originalLang, content, ornamentType, photo, frame, translationStatus, status: 'approved', source: 'admin', createdAt: now, reviewedAt: now };
  const { insertedId } = await (await getWishesCollection()).insertOne(doc);
  doc._id = insertedId;
  return reply(201, { wish: toAdminWish(doc) });
}

/* ------------------------------------------------------------------ re-translate */
async function retranslate(event) {
  const { value, error } = parseBody(event);
  if (error) return error;
  const text = typeof value.text === 'string' ? value.text.trim() : '';
  if (Array.from(text).length < 2 || Array.from(text).length > LIMITS.message) return reply(400, { error: 'invalid_text' });
  const r = await translateToAll(text);
  return reply(200, { originalLang: r.originalLang, content: r.content, translationStatus: r.translationStatus });
}

export const handler = async (event, context) => {
  if (context) context.callbackWaitsForEmptyEventLoop = false;
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: HEADERS, body: '' };
  if (!adminConfigured()) return reply(503, { error: 'admin_not_configured' });

  const action = event.queryStringParameters?.action;
  try {
    if (event.httpMethod === 'POST' && action === 'login') return await login(event);
    if (!verifyToken(bearer(event))) return reply(401, { error: 'unauthorized' });

    switch (event.httpMethod) {
      case 'GET': return await list(event);
      case 'PATCH': return await edit(event);
      case 'DELETE': return await remove(event);
      case 'POST':
        if (action === 'translate') return await retranslate(event);
        if (action === 'moderate') return await moderate(event);
        if (action === 'create') return await create(event);
        return reply(400, { error: 'unknown_action' });
      default:
        return reply(405, { error: 'method_not_allowed' });
    }
  } catch (err) {
    console.error('[admin]', err);
    return reply(500, { error: 'server_error' });
  }
};
