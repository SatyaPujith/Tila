import express from 'express';
import Challenge from '../models/Challenge.js';
import User from '../models/User.js';
import { authMiddleware } from '../middleware/auth.js';
import { pick, DIFFICULTIES, DIFFICULTY_POINTS } from '../utils/validate.js';

const router = express.Router();

const CHALLENGE_FIELDS = ['title', 'difficulty', 'description', 'starterCode', 'testCases', 'topic'];
const MAX_BULK = 50;

const rankForXp = (xp) => {
  if (xp >= 1000) return 'Architect';
  if (xp >= 500) return 'Senior Dev';
  if (xp >= 200) return 'Junior Dev';
  return 'Script Kiddie';
};

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  xp: user.xp,
  rank: user.rank,
  problemsSolvedEasy: user.problemsSolvedEasy,
  problemsSolvedMedium: user.problemsSolvedMedium,
  problemsSolvedHard: user.problemsSolvedHard
});

// Marks a challenge solved and credits the owner exactly once.
// Uses an atomic update so concurrent requests can't double-award XP.
const solveOnce = async (challengeId, userId) => {
  const challenge = await Challenge.findOneAndUpdate(
    { _id: challengeId, userId, solved: false },
    { $set: { solved: true, lastAttempt: new Date() } },
    { new: true }
  );
  if (!challenge) return { challenge: null };

  const points = DIFFICULTY_POINTS[challenge.difficulty] || 0;
  const counterField = `problemsSolved${challenge.difficulty}`;
  const user = await User.findByIdAndUpdate(
    userId,
    { $inc: { xp: points, [counterField]: 1 } },
    { new: true }
  );
  user.rank = rankForXp(user.xp);
  await user.save();
  return { challenge, user };
};

// Get all challenges for user
router.get('/', authMiddleware, async (req, res) => {
  try {
    const challenges = await Challenge.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json(challenges);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Public challenge feed. Only returns problem statements, not who created them or solve state.
router.get('/global', authMiddleware, async (req, res) => {
  try {
    const challenges = await Challenge.find()
      .select('title difficulty description starterCode testCases topic createdAt')
      .limit(50)
      .sort({ createdAt: -1 });
    res.json(challenges);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Get challenges by topic
router.get('/topic/:topic', authMiddleware, async (req, res) => {
  try {
    const challenges = await Challenge.find({
      userId: req.userId,
      topic: req.params.topic
    }).sort({ createdAt: -1 });
    res.json(challenges);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Create challenge
router.post('/', authMiddleware, async (req, res) => {
  try {
    const fields = pick(req.body, CHALLENGE_FIELDS);
    if (fields.difficulty && !DIFFICULTIES.includes(fields.difficulty)) {
      return res.status(400).json({ error: 'Invalid difficulty' });
    }
    const challenge = new Challenge({ ...fields, userId: req.userId });
    await challenge.save();
    res.status(201).json(challenge);
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ error: 'Invalid challenge data' });
    res.status(500).json({ error: 'Server error' });
  }
});

// Bulk create challenges
router.post('/bulk', authMiddleware, async (req, res) => {
  try {
    const { challenges, topic } = req.body || {};
    if (!Array.isArray(challenges) || challenges.length === 0 || challenges.length > MAX_BULK) {
      return res.status(400).json({ error: `challenges must be an array of 1-${MAX_BULK} items` });
    }

    const docs = challenges.map(c => ({
      userId: req.userId,
      title: c?.title,
      difficulty: DIFFICULTIES.includes(c?.difficulty) ? c.difficulty : 'Medium',
      description: c?.description,
      starterCode: typeof c?.starterCode === 'string' ? c.starterCode : '',
      testCases: Array.isArray(c?.testCases) ? c.testCases.map(String) : [],
      topic: typeof topic === 'string' && topic ? topic : 'General'
    }));

    const savedChallenges = await Challenge.insertMany(docs);
    res.status(201).json(savedChallenges);
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ error: 'Invalid challenge data' });
    res.status(500).json({ error: 'Server error' });
  }
});

// Mark challenge as solved
router.post('/:id/solve', authMiddleware, async (req, res) => {
  try {
    const { challenge, user } = await solveOnce(req.params.id, req.userId);
    if (challenge) return res.json({ challenge, user: publicUser(user) });

    const existing = await Challenge.findOne({ _id: req.params.id, userId: req.userId });
    if (!existing) return res.status(404).json({ error: 'Challenge not found' });
    res.json({ challenge: existing, message: 'Already solved' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Start challenge
router.post('/:id/start', authMiddleware, async (req, res) => {
  try {
    const challenge = await Challenge.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      { $set: { lastAttempt: new Date() }, $inc: { attempts: 1 } },
      { new: true }
    );
    if (!challenge) {
      return res.status(404).json({ error: 'Challenge not found' });
    }
    res.json(challenge);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Complete challenge (same rules as /solve: owner only, credited once)
router.post('/:id/complete', authMiddleware, async (req, res) => {
  try {
    const { challenge, user } = await solveOnce(req.params.id, req.userId);
    if (challenge) {
      return res.json({
        challenge,
        user: publicUser(user),
        feedback: 'Great job! Challenge completed successfully.'
      });
    }

    const existing = await Challenge.findOne({ _id: req.params.id, userId: req.userId });
    if (!existing) return res.status(404).json({ error: 'Challenge not found' });
    res.json({ challenge: existing, message: 'Already solved' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
