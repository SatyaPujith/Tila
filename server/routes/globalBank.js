import express from 'express';
import User from '../models/User.js';
import Question from '../models/Question.js';
import StudentProgress from '../models/StudentProgress.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize } from '../middleware/permissions.js';
import { globalPublishedFilter } from '../services/visibility.js';
import { cached } from '../services/cache.js';
import { getProblemset, getSolvedKeys, CodeforcesError } from '../services/codeforces.js';

// GET /api/global-bank  ?topic&search&difficulty&source=tila|codeforces&status=solved|unsolved&page&limit
//
// One global question bank: TILA's own questions (solved in the TILA editor) plus every
// Codeforces problem (solved on codeforces.com). Everything is grouped by topic in a
// fixed learning order, easy to hard inside a topic, and numbered once over the whole
// list, so a problem keeps its number whatever filter is used.
const router = express.Router();
router.use(authMiddleware, authorize('practice:use', 'questions:read:college'));

export const TOPIC_ORDER = [
  'Basics and Implementation', 'Arrays', 'Strings', 'Searching and Sorting', 'Hashing', 'Two Pointers', 'Sliding Window',
  'Linked Lists', 'Stacks and Queues', 'Recursion and Backtracking', 'Greedy Algorithms', 'Constructive Algorithms',
  'Bit Manipulation', 'Mathematics', 'Binary Trees', 'Binary Search Trees', 'Heaps', 'Trees', 'Tries', 'Data Structures',
  'Dynamic Programming', 'Graphs', 'Geometry', 'Game Theory', 'Other'
];

// A Codeforces problem has several tags; it is filed under the most specific one.
const TAG_PRIORITY = [
  [['games'], 'Game Theory'],
  [['geometry'], 'Geometry'],
  [['string suffix structures'], 'Tries'],
  [['hashing'], 'Hashing'],
  [['strings'], 'Strings'],
  [['trees'], 'Trees'],
  [['flows', 'graph matchings', '2-sat', 'shortest paths', 'dsu', 'graphs', 'dfs and similar'], 'Graphs'],
  [['dp'], 'Dynamic Programming'],
  [['data structures'], 'Data Structures'],
  [['bitmasks'], 'Bit Manipulation'],
  [['two pointers'], 'Two Pointers'],
  [['binary search', 'ternary search', 'sortings'], 'Searching and Sorting'],
  [['divide and conquer', 'meet-in-the-middle'], 'Recursion and Backtracking'],
  [['number theory', 'combinatorics', 'probabilities', 'matrices', 'fft', 'chinese remainder theorem', 'math'], 'Mathematics'],
  [['constructive algorithms'], 'Constructive Algorithms'],
  [['greedy'], 'Greedy Algorithms'],
  [['implementation', 'brute force'], 'Basics and Implementation']
];
export const topicForTags = (tags = []) => TAG_PRIORITY.find(([list]) => list.some((t) => tags.includes(t)))?.[1] || 'Other';

const topicRank = (t) => { const i = TOPIC_ORDER.indexOf(t); return i < 0 ? TOPIC_ORDER.length - 1 : i; };
const DIFF_RANK = { Easy: 0, Medium: 1, Hard: 2 };

// Builds the full ordered, numbered list. Rebuilt every 2 minutes (TILA questions can be
// published at any time); the Codeforces part itself is cached for 12 hours.
const buildBank = async () => {
  const [tila, cf] = await Promise.all([
    Question.find(globalPublishedFilter()).select('title topic difficulty companyTags createdAt').sort({ createdAt: 1 }).lean(),
    getProblemset().catch((err) => { console.warn('Codeforces unavailable for the global bank:', err.message); return { problems: [] }; })
  ]);
  const items = [
    ...tila.map((q) => ({
      source: 'tila', id: String(q._id), title: q.title, topic: TOPIC_ORDER.includes(q.topic) ? q.topic : 'Other',
      difficulty: q.difficulty, rating: null, tags: q.companyTags || [], sortA: DIFF_RANK[q.difficulty] ?? 1, sortB: 0
    })),
    ...cf.problems.map((p) => ({
      source: 'codeforces', id: p.key, title: p.name, topic: topicForTags(p.tags), difficulty: p.difficulty, rating: p.rating,
      tags: p.tags, solvedCount: p.solvedCount, url: p.url, sortA: p.rating || 99999, sortB: -p.solvedCount
    }))
  ];
  // Topic order, then TILA questions first, then Codeforces by rating (unrated last), most solved first.
  items.sort((a, b) => topicRank(a.topic) - topicRank(b.topic)
    || (a.source === b.source ? 0 : a.source === 'tila' ? -1 : 1)
    || a.sortA - b.sortA || a.sortB - b.sortB || a.title.localeCompare(b.title));
  items.forEach((it, i) => { it.no = i + 1; delete it.sortA; delete it.sortB; });
  return { items, tilaCount: tila.length, codeforcesCount: cf.problems.length };
};

router.get('/', async (req, res) => {
  try {
    const bank = await cached('global-bank:v1', 2 * 60_000, buildBank);
    const topic = String(req.query.topic || '');
    const search = String(req.query.search || '').trim().toLowerCase().slice(0, 80);
    const difficulty = String(req.query.difficulty || '');
    const source = String(req.query.source || '');
    const status = String(req.query.status || '');
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 10), 100);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

    // Per-student status: TILA progress from the database, Codeforces from the linked handle.
    const [me, progress] = await Promise.all([
      User.findById(req.user._id).select('codeforcesHandle').lean(),
      StudentProgress.find({ studentId: req.user._id, status: { $in: ['solved', 'attempted'] } }).select('questionId status').lean()
    ]);
    const tilaStatus = new Map(progress.map((p) => [String(p.questionId), p.status]));
    let cfSolved = null;
    if (me?.codeforcesHandle) {
      try { cfSolved = (await getSolvedKeys(me.codeforcesHandle)).solved; } catch (err) { if (!(err instanceof CodeforcesError)) throw err; }
    }
    const statusOf = (it) => (it.source === 'tila' ? tilaStatus.get(it.id) || 'new' : cfSolved ? (cfSolved.has(it.id) ? 'solved' : 'new') : null);

    let list = bank.items;
    if (topic) list = list.filter((it) => it.topic === topic);
    if (source) list = list.filter((it) => it.source === source);
    if (difficulty) list = list.filter((it) => it.difficulty === difficulty);
    if (search) {
      const num = /^#?\d+$/.test(search) ? Number(search.replace('#', '')) : null;
      list = list.filter((it) => it.title.toLowerCase().includes(search) || (it.source === 'codeforces' && it.id.toLowerCase() === search) || it.no === num);
    }
    if (status === 'solved') list = list.filter((it) => statusOf(it) === 'solved');
    if (status === 'unsolved') list = list.filter((it) => statusOf(it) !== 'solved');

    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const items = list.slice((page - 1) * limit, page * limit).map((it) => ({ ...it, status: statusOf(it) }));

    // Topic sidebar counts follow the selected source tab (NextGen vs Codeforces),
    // not the whole bank. `first` is the topic's first problem number in that tab.
    const srcItems = source ? bank.items.filter((it) => it.source === source) : bank.items;
    const srcCounts = new Map();
    for (const it of srcItems) srcCounts.set(it.topic, (srcCounts.get(it.topic) || 0) + 1);
    const topics = TOPIC_ORDER.filter((t) => srcCounts.has(t))
      .map((t) => ({ name: t, count: srcCounts.get(t), first: srcItems.find((x) => x.topic === t).no }));

    res.json({
      items, total, page: Math.min(page, pages), pages, limit,
      topics, tilaCount: bank.tilaCount, codeforcesCount: bank.codeforcesCount,
      handle: me?.codeforcesHandle || null, codeforcesStatusKnown: Boolean(cfSolved)
    });
  } catch (err) {
    console.error('Global bank error:', err.message);
    res.status(500).json({ error: 'Could not load the question bank' });
  }
});

export default router;
