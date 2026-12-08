// Small in-process TTL cache with prefix invalidation and in-flight de-duplication.
//
// Used for data that is read on almost every request (identity, college) or is
// shared by every student (global question bank, leaderboards). Entries are
// invalidated automatically by Mongoose hooks (see registerCacheInvalidation), so
// writes are visible on the next request; TTLs are only a safety net.
//
// NOTE: this lives in one process. When running several API instances, move it to
// Redis (same get/set/delPrefix interface) so invalidations reach every instance.

const MAX_ENTRIES = Number(process.env.CACHE_MAX_ENTRIES || 5000);
const store = new Map(); // key -> { value, expires }
const inflight = new Map(); // key -> Promise
let hits = 0;
let misses = 0;

export const cacheGet = (key) => {
  const e = store.get(key);
  if (!e) return undefined;
  if (e.expires < Date.now()) {
    store.delete(key);
    return undefined;
  }
  // refresh LRU position
  store.delete(key);
  store.set(key, e);
  return e.value;
};

export const cacheSet = (key, value, ttlMs) => {
  if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value);
  store.set(key, { value, expires: Date.now() + ttlMs });
};

export const cacheDel = (key) => store.delete(key);

export const cacheDelPrefix = (prefix) => {
  for (const key of store.keys()) if (key.startsWith(prefix)) store.delete(key);
  for (const key of inflight.keys()) if (key.startsWith(prefix)) inflight.delete(key);
};

/** Returns the cached value or computes it once (concurrent callers share the same promise). */
export const cached = async (key, ttlMs, compute) => {
  const hit = cacheGet(key);
  if (hit !== undefined) {
    hits++;
    return hit;
  }
  misses++;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const value = await compute();
      // Only store if nobody invalidated this key while we were computing.
      if (inflight.get(key) === p) cacheSet(key, value, ttlMs);
      return value;
    } finally {
      if (inflight.get(key) === p) inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
};

export const cacheStats = () => ({ entries: store.size, hits, misses });

// ---- Automatic invalidation from Mongoose writes ----

const WRITE_QUERY_OPS = ['findOneAndUpdate', 'updateOne', 'updateMany', 'findOneAndDelete', 'deleteOne', 'deleteMany', 'replaceOne'];

/** Calls `onWrite(docOrNull)` after any save / update / delete / insertMany on the schema. */
export const onSchemaWrite = (schema, onWrite) => {
  schema.post('save', (doc) => onWrite(doc));
  schema.post('insertMany', () => onWrite(null));
  schema.post(WRITE_QUERY_OPS, { document: false, query: true }, function () {
    onWrite(null, this.getFilter?.());
  });
  schema.post('deleteOne', { document: true, query: false }, (doc) => onWrite(doc));
};
