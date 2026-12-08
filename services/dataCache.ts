// Client-side data cache (stale-while-revalidate).
//
// - Views render cached data instantly when you come back to a tab, then refresh
//   in the background.
// - Any successful write (POST/PUT/PATCH/DELETE) marks everything stale and tells
//   mounted views to refetch, so your own changes show up immediately.
// - Returning to the browser tab also refreshes visible data (changes by others).
// - The cache is cleared whenever the signed-in user changes.

type Entry = { data: any; ts: number };

const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<any>>();
const listeners = new Set<() => void>();

// Data younger than this is not refetched on remount (avoids double requests on quick tab flips).
export const FRESH_MS = 5000;

export const dataCache = {
  get: (key: string) => store.get(key),
  set: (key: string, data: any) => { store.set(key, { data, ts: Date.now() }); },
  isFresh: (key: string) => {
    const e = store.get(key);
    return Boolean(e && Date.now() - e.ts < FRESH_MS);
  },
  /** Fetch once per key at a time; concurrent callers share the request. */
  fetch: <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    if (inflight.has(key)) return inflight.get(key) as Promise<T>;
    const p = fn()
      .then((data) => { store.set(key, { data, ts: Date.now() }); return data; })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  },
  /** Optimistically patch cached entries whose key starts with `prefix` (instant UI updates). */
  mutate: (prefix: string, fn: (data: any) => any) => {
    store.forEach((e, key) => {
      if (key.startsWith(prefix)) {
        try { e.data = fn(e.data); } catch { /* keep old data */ }
      }
    });
  },
  /** Mark all entries stale and ask mounted views to refetch. */
  invalidateAll: () => {
    store.forEach((e) => { e.ts = 0; });
    listeners.forEach((fn) => fn());
  },
  clear: () => {
    store.clear();
    inflight.clear();
  },
  subscribe: (fn: () => void) => {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }
};

/** Warm the cache in the background (used to preload the tabs a role is likely to open). */
export const prefetch = (key: string, fn: () => Promise<any>) => {
  if (dataCache.isFresh(key)) return;
  dataCache.fetch(key, fn).catch(() => {});
};

if (typeof window !== 'undefined') {
  let lastFocusRefresh = 0;
  const refresh = () => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastFocusRefresh < 10_000) return;
    lastFocusRefresh = Date.now();
    dataCache.invalidateAll();
  };
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
}
