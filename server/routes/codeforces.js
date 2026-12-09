import express from 'express';
import { rateLimit } from 'express-rate-limit';
import User from '../models/User.js';
import { authMiddleware } from '../middleware/auth.js';
import { CodeforcesError, getProblemset, getSolvedKeys, getUserInfo, isValidHandle } from '../services/codeforces.js';

// Codeforces problem browser for signed-in users.
//   GET    /api/codeforces/problems   ?search&tag&difficulty&minRating&maxRating&status&page&limit
//   GET    /api/codeforces/tags
//   GET    /api/codeforces/me         linked handle + solved count
//   PUT    /api/codeforces/handle     { handle }
//   DELETE /api/codeforces/handle
const router = express.Router();
router.use(authMiddleware);

// Handle lookups hit Codeforces; keep them per user and rare.
const handleLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `cf:${req.userId}`,
  message: { error: 'Too many Codeforces handle changes. Please wait a few minutes.' }
});

const send = (res, err) => {
  if (err instanceof CodeforcesError) return res.status(err.status).json({ error: err.message });
  console.error('Codeforces route error:', err.message);
  res.status(500).json({ error: 'Server error' });
};

const myHandle = async (req) => (await User.findById(req.user._id).select('codeforcesHandle').lean())?.codeforcesHandle || '';

router.get('/problems', async (req, res) => {
  try {
    const { problems } = await getProblemset();
    const search = String(req.query.search || '').trim().toLowerCase().slice(0, 80);
    const tag = String(req.query.tag || '').slice(0, 60);
    const difficulty = String(req.query.difficulty || '');
    const minRating = Number(req.query.minRating) || 0;
    const maxRating = Number(req.query.maxRating) || 0;
    const status = String(req.query.status || ''); // solved | unsolved
    const limit = Math.min(Math.max(Number(req.query.limit) || 25, 5), 100);
    const page = Math.max(Number(req.query.page) || 1, 1);

    const handle = await myHandle(req);
    let solved = null;
    if (handle) {
      try { solved = (await getSolvedKeys(handle)).solved; } catch { solved = null; } // list still works if Codeforces is slow
    }

    let list = problems;
    if (search) list = list.filter((p) => p.name.toLowerCase().includes(search) || p.key.toLowerCase() === search);
    if (tag) list = list.filter((p) => p.tags.includes(tag));
    if (difficulty) list = list.filter((p) => p.difficulty === difficulty);
    if (minRating) list = list.filter((p) => p.rating && p.rating >= minRating);
    if (maxRating) list = list.filter((p) => p.rating && p.rating <= maxRating);
    if (solved && status === 'solved') list = list.filter((p) => solved.has(p.key));
    if (solved && status === 'unsolved') list = list.filter((p) => !solved.has(p.key));

    const total = list.length;
    const items = list.slice((page - 1) * limit, page * limit).map((p) => ({ ...p, solved: solved ? solved.has(p.key) : null }));
    res.set('Cache-Control', 'private, max-age=60');
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)), handle: handle || null, solvedKnown: Boolean(solved) });
  } catch (err) {
    send(res, err);
  }
});

router.get('/tags', async (req, res) => {
  try {
    const { tags, problems } = await getProblemset();
    res.set('Cache-Control', 'private, max-age=3600');
    res.json({ tags, total: problems.length });
  } catch (err) {
    send(res, err);
  }
});

router.get('/me', async (req, res) => {
  try {
    const handle = await myHandle(req);
    if (!handle) return res.json({ handle: null });
    const fresh = req.query.refresh === '1';
    const [info, status] = await Promise.all([getUserInfo(handle), getSolvedKeys(handle, { fresh })]);
    res.json({ ...info, solvedCount: status.solved.size, checkedAt: new Date(status.at) });
  } catch (err) {
    send(res, err);
  }
});

router.put('/handle', handleLimiter, async (req, res) => {
  try {
    const handle = String(req.body?.handle || '').trim();
    if (!isValidHandle(handle)) return res.status(400).json({ error: 'Enter a valid Codeforces handle (3-24 letters, digits, _ . -)' });
    const info = await getUserInfo(handle); // also confirms it exists, with Codeforces' exact spelling
    await User.updateOne({ _id: req.user._id }, { $set: { codeforcesHandle: info.handle } });
    res.json(info);
  } catch (err) {
    send(res, err);
  }
});

router.delete('/handle', async (req, res) => {
  try {
    await User.updateOne({ _id: req.user._id }, { $set: { codeforcesHandle: '' } });
    res.json({ handle: null });
  } catch (err) {
    send(res, err);
  }
});

export default router;
