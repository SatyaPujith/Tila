import express from 'express';
import User from '../models/User.js';
import { authMiddleware } from '../middleware/auth.js';
import { DIFFICULTIES, DIFFICULTY_POINTS, generateShareCode } from '../utils/validate.js';

const router = express.Router();

const MAX_LOGGED_PROBLEMS_PER_DAY = 50;

const computeImpactScore = (user) =>
  (user.problemsSolvedEasy || 0) * DIFFICULTY_POINTS.Easy +
  (user.problemsSolvedMedium || 0) * DIFFICULTY_POINTS.Medium +
  (user.problemsSolvedHard || 0) * DIFFICULTY_POINTS.Hard;

const mapToObject = (map) => {
  const out = {};
  if (map && map.size > 0) map.forEach((value, key) => { out[key] = value; });
  return out;
};

// Stats that are safe to show to other people. Never includes email or password.
const buildPublicStats = async (user) => {
  const impactScore = computeImpactScore(user);
  const totalUsers = await User.countDocuments({ impactScore: { $gt: 0 } });
  const usersWithHigherScore = await User.countDocuments({ impactScore: { $gt: impactScore } });
  const percentile = totalUsers > 0
    ? Math.round(((totalUsers - usersWithHigherScore) / totalUsers) * 100)
    : 100;

  return {
    id: user._id,
    name: user.name,
    rank: user.rank,
    streak: user.streak,
    xp: user.xp,
    impactScore,
    problemsSolvedEasy: user.problemsSolvedEasy,
    problemsSolvedMedium: user.problemsSolvedMedium,
    problemsSolvedHard: user.problemsSolvedHard,
    totalProblemsSolved: user.problemsSolvedEasy + user.problemsSolvedMedium + user.problemsSolvedHard,
    problemsPerDay: mapToObject(user.problemsPerDay),
    leaderboardRank: usersWithHigherScore + 1,
    leaderboardPercentile: percentile,
    lastSolvedDate: user.lastSolvedDate,
    createdAt: user.createdAt
  };
};

const ensureShareCode = async (user) => {
  if (!user.shareCode) {
    user.shareCode = generateShareCode();
    await user.save();
  }
  return user.shareCode;
};

// Get leaderboard (public)
router.get('/leaderboard/top', async (req, res) => {
  try {
    const requested = parseInt(req.query.limit, 10);
    const limit = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), 100) : 10;
    const users = await User.find({ impactScore: { $gt: 0 } })
      .sort({ impactScore: -1 })
      .limit(limit)
      .select('name rank impactScore problemsSolvedEasy problemsSolvedMedium problemsSolvedHard _id');

    res.json(users.map((user, index) => ({
      _id: user._id,
      id: user._id,
      rank: index + 1,
      name: user.name,
      rankTitle: user.rank,
      impactScore: user.impactScore,
      totalProblems: user.problemsSolvedEasy + user.problemsSolvedMedium + user.problemsSolvedHard
    })));
  } catch (error) {
    console.error('Error fetching leaderboard:', error.message);
    res.status(500).json({ error: 'Failed to fetch leaderboard' });
  }
});

// Generate share code for current user
router.post('/share/generate', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    const shareCode = await ensureShareCode(user);
    res.json({
      shareCode,
      shareUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/profile/${encodeURIComponent(user.name)}/${shareCode}`
    });
  } catch (error) {
    console.error('Error generating share code:', error.message);
    res.status(500).json({ error: 'Failed to generate share code' });
  }
});

// Public profile via share link (no auth). Requires the correct share code,
// and never returns the share code or email.
router.get('/public/:username/:shareCode?', async (req, res) => {
  try {
    const { username, shareCode } = req.params;
    if (!shareCode || shareCode === 'undefined') {
      return res.status(403).json({ error: 'A valid share link is required' });
    }

    const user = await User.findOne({ name: username, shareCode });
    if (!user) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    res.json(await buildPublicStats(user));
  } catch (error) {
    console.error('Error fetching public profile:', error.message);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

// Log a solved problem for the CURRENT user. The :userId path segment is kept for
// API compatibility but must match the token; it can't be used to edit other users.
router.post('/:userId/log-problem', authMiddleware, async (req, res) => {
  try {
    if (req.params.userId !== req.userId) {
      return res.status(403).json({ error: 'You can only update your own progress' });
    }

    const { difficulty, challengeId } = req.body || {};
    if (!DIFFICULTIES.includes(difficulty)) {
      return res.status(400).json({ error: 'difficulty must be Easy, Medium or Hard' });
    }
    if (typeof challengeId !== 'string' || !challengeId || challengeId.length > 200) {
      return res.status(400).json({ error: 'challengeId is required' });
    }

    const user = await User.findById(req.userId).select('+solvedChallengeKeys');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const statsResponse = (alreadyCounted) => ({
      success: true,
      alreadyCounted,
      impactScore: user.impactScore,
      problemsSolvedEasy: user.problemsSolvedEasy,
      problemsSolvedMedium: user.problemsSolvedMedium,
      problemsSolvedHard: user.problemsSolvedHard
    });

    // Each challenge is credited once.
    if (user.solvedChallengeKeys.includes(challengeId)) {
      return res.json(statsResponse(true));
    }

    // Server decides the date; the client can't backfill the calendar.
    const dateStr = new Date().toISOString().split('T')[0];
    const currentCount = user.problemsPerDay.get(dateStr) || 0;
    if (currentCount >= MAX_LOGGED_PROBLEMS_PER_DAY) {
      return res.status(429).json({ error: 'Daily limit for logged problems reached' });
    }
    user.problemsPerDay.set(dateStr, currentCount + 1);

    if (difficulty === 'Easy') user.problemsSolvedEasy += 1;
    else if (difficulty === 'Medium') user.problemsSolvedMedium += 1;
    else user.problemsSolvedHard += 1;

    user.solvedChallengeKeys.push(challengeId);
    user.impactScore = computeImpactScore(user);
    user.lastSolvedDate = new Date();
    await user.save();

    res.json(statsResponse(false));
  } catch (error) {
    console.error('Error logging problem:', error.message);
    res.status(500).json({ error: 'Failed to log problem' });
  }
});

// Get a profile by id (signed-in users). Email is only returned for your own profile.
router.get('/:userId', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const stats = await buildPublicStats(user);
    const isSelf = user._id.toString() === req.userId;
    const shareCode = await ensureShareCode(user);

    res.json({
      ...stats,
      shareCode,
      ...(isSelf && { email: user.email })
    });
  } catch (error) {
    console.error('Error fetching profile:', error.message);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

export default router;
