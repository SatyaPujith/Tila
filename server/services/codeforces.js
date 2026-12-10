// Codeforces API client (https://codeforces.com/apiHelp).
//
// The public API gives problem METADATA only: name, rating, tags and solve counts.
// It does not give statements or test cases, so Codeforces problems are solved on
// codeforces.com (we link to them) and a linked handle tells us which ones a
// student has accepted. Codeforces asks for at most one request every 2 seconds,
// so every call goes through one queue and results are cached.

const BASE = 'https://codeforces.com/api';
const MIN_GAP_MS = 2100;
const PROBLEMSET_TTL_MS = 12 * 60 * 60 * 1000;
const STATUS_TTL_MS = 5 * 60 * 1000;

export class CodeforcesError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

let lastCall = 0;
let chain = Promise.resolve();

// One request at a time, at least MIN_GAP_MS apart.
const call = (method, params = {}) => {
  const run = async () => {
    const wait = lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    const url = `${BASE}/${method}?${new URLSearchParams(params)}`;
    let res;
    try {
      res = await fetch(url, { headers: { 'User-Agent': 'NextGenScholars (college coding platform)' }, signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new CodeforcesError('Codeforces is not reachable right now. Please try again later.', 503);
    }
    const data = await res.json().catch(() => null);
    if (data?.status === 'OK') return data.result;
    const comment = String(data?.comment || '');
    if (/not found/i.test(comment)) throw new CodeforcesError('That Codeforces handle does not exist.', 404);
    if (res.status === 503 || /limit exceeded/i.test(comment)) throw new CodeforcesError('Codeforces is busy right now. Please try again in a minute.', 503);
    throw new CodeforcesError('Codeforces returned an error. Please try again later.', 502);
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
};

export const difficultyFor = (rating) => (!rating ? 'Unrated' : rating < 1200 ? 'Easy' : rating < 1900 ? 'Medium' : 'Hard');
export const problemUrl = (p) => `https://codeforces.com/problemset/problem/${p.contestId}/${encodeURIComponent(p.index)}`;
const keyOf = (p) => `${p.contestId}${p.index}`;

let problemset = null; // { at, problems, tags }
let loading = null;

export const getProblemset = async () => {
  if (problemset && Date.now() - problemset.at < PROBLEMSET_TTL_MS) return problemset;
  if (!loading) {
    loading = call('problemset.problems')
      .then((r) => {
        const solved = new Map((r.problemStatistics || []).map((s) => [`${s.contestId}${s.index}`, s.solvedCount]));
        const problems = (r.problems || [])
          .filter((p) => p.type === 'PROGRAMMING' && p.contestId)
          .map((p) => ({
            key: keyOf(p),
            contestId: p.contestId,
            index: p.index,
            name: p.name,
            rating: p.rating || null,
            difficulty: difficultyFor(p.rating),
            tags: p.tags || [],
            solvedCount: solved.get(keyOf(p)) || 0,
            url: problemUrl(p)
          }));
        const tags = [...new Set(problems.flatMap((p) => p.tags))].sort();
        problemset = { at: Date.now(), problems, tags };
        return problemset;
      })
      .finally(() => { loading = null; });
  }
  try {
    return await loading;
  } catch (err) {
    if (problemset) return problemset; // stale copy beats an error
    throw err;
  }
};

const HANDLE_RE = /^[A-Za-z0-9_.-]{3,24}$/;
export const isValidHandle = (h) => HANDLE_RE.test(String(h || ''));

export const getUserInfo = async (handle) => {
  const [info] = await call('user.info', { handles: handle });
  const photo = String(info.titlePhoto || '');
  const avatar = photo.startsWith('//') ? `https:${photo}` : photo.startsWith('https://') ? photo : '';
  return { handle: info.handle, rating: info.rating || null, maxRating: info.maxRating || null, rank: info.rank || 'unrated', avatar };
};

const statusCache = new Map(); // handle -> { at, solved: Set }

export const getSolvedKeys = async (handle, { fresh = false } = {}) => {
  const k = handle.toLowerCase();
  const hit = statusCache.get(k);
  if (hit && !fresh && Date.now() - hit.at < STATUS_TTL_MS) return hit;
  const subs = await call('user.status', { handle, from: 1, count: 10000 });
  const solved = new Set(subs.filter((s) => s.verdict === 'OK' && s.problem?.contestId).map((s) => keyOf(s.problem)));
  const entry = { at: Date.now(), solved };
  statusCache.set(k, entry);
  if (statusCache.size > 5000) statusCache.delete(statusCache.keys().next().value);
  return entry;
};
