/**
 * MongoDB connection helper for Netlify Functions (AWS Lambda under the hood).
 *
 * Serverless rule #1: create the MongoClient ONCE per container and reuse it.
 * The module scope survives between "warm" invocations, so we cache the
 * connect() *promise* (not just the client) — concurrent cold-start requests
 * then share a single handshake instead of opening N pools.
 */
import { MongoClient, ServerApiVersion } from 'mongodb';

const DB_NAME = process.env.MONGODB_DB || 'cny2027';
const COLLECTION = process.env.MONGODB_COLLECTION || 'wishes';

let clientPromise = null;
let indexesPromise = null;

function getClientPromise() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    const err = new Error('MONGODB_URI is not configured');
    err.statusCode = 500;
    throw err;
  }
  if (!clientPromise) {
    const client = new MongoClient(uri, {
      serverApi: { version: ServerApiVersion.v1, strict: false, deprecationErrors: true },
      maxPoolSize: 5,          // small pool: one Lambda handles one request at a time
      minPoolSize: 0,
      maxIdleTimeMS: 60_000,
      serverSelectionTimeoutMS: 8_000,
      connectTimeoutMS: 8_000,
      socketTimeoutMS: 20_000,
      appName: 'cny-wish-firework',
    });
    clientPromise = client.connect().catch((err) => {
      clientPromise = null;    // allow a retry on the next invocation
      throw err;
    });
  }
  return clientPromise;
}

export async function getWishesCollection() {
  const client = await getClientPromise();
  const col = client.db(DB_NAME).collection(COLLECTION);
  if (!indexesPromise) {
    indexesPromise = Promise.all([
      col.createIndex({ createdAt: -1 }),
      col.createIndex({ ipHash: 1, createdAt: -1 }),
    ]).catch((err) => {
      indexesPromise = null;
      console.warn('[db] index creation failed (non-fatal):', err.message);
    });
  }
  await indexesPromise;
  return col;
}

/** Any other collection in the same database (e.g. admin login throttling). */
export async function getCollection(name) {
  const client = await getClientPromise();
  return client.db(DB_NAME).collection(name);
}
