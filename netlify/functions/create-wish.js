/**
 * POST /api/wishes  (also /api/create-wish)
 * Body: { nickname, message, photo: { preset } | { url, sig, key }, frame?: 'gold'|'red'|'black', website? (honeypot) }
 *   Every wish is a polaroid: a built-in preset photo or an upload signed by /api/upload.
 *
 * Flow: validate + sanitise → rate-limit → auto-translate (zh/en/th) → insert as 'pending' → 201
 *   A new wish only appears in the public firework after an admin approves it (/api/admin).
 */
import { createHash } from 'node:crypto';
import { getWishesCollection } from '../lib/db.js';
import { json, preflight, toPublicWish } from '../lib/http.js';
import { validateWishInput } from '../lib/sanitize.js';
import { translateToAll } from '../lib/translate.js';
import { isSubmitOpen } from '../lib/deadline.js';

const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_MAX = 5;                    // max wishes per IP per window
const MAX_BODY_BYTES = 96 * 1024; // 10 000 code points × up to 4 UTF-8 bytes + JSON overhead

function clientIp(event) {
  const h = event.headers || {};
  return (
    h['x-nf-client-connection-ip'] ||
    (h['x-forwarded-for'] || '').split(',')[0].trim() ||
    h['client-ip'] ||
    'unknown'
  );
}

export const handler = async (event, context) => {
  if (context) context.callbackWaitsForEmptyEventLoop = false;

  if (event.httpMethod === 'OPTIONS') return preflight();
  if (event.httpMethod !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!isSubmitOpen()) return json(403, { error: 'closed' });

  const rawBody = event.isBase64Encoded
    ? Buffer.from(event.body || '', 'base64').toString('utf8')
    : event.body || '';
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) return json(413, { error: 'payload_too_large' });

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const check = validateWishInput(body);
  if (!check.ok) return json(400, { error: 'validation_failed', fields: check.errors });
  const { nickname, message, ornamentType, photo, frame } = check.value;

  try {
    const col = await getWishesCollection();

    const ipHash = createHash('sha256')
      .update(`${process.env.IP_HASH_SALT || 'wish-tree'}:${clientIp(event)}`)
      .digest('hex')
      .slice(0, 32);
    const recent = await col.countDocuments({
      ipHash,
      createdAt: { $gte: new Date(Date.now() - RATE_WINDOW_MS) },
    });
    if (recent >= RATE_MAX) return json(429, { error: 'rate_limited' });

    // Translation never blocks saving: translateToAll() always resolves.
    const { originalLang, content, translationStatus } = await translateToAll(message);

    const doc = {
      nickname,
      originalLang,
      content,
      ornamentType,
      photo,
      frame,
      translationStatus,
      status: 'pending',
      ipHash,
      createdAt: new Date(),
    };
    const { insertedId } = await col.insertOne(doc);
    doc._id = insertedId;

    return json(201, { wish: toPublicWish(doc), pending: true });
  } catch (err) {
    console.error('[create-wish]', err);
    return json(500, { error: 'server_error', message: 'Failed to save wish' });
  }
};
