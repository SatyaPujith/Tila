import express from 'express';
import mongoose from 'mongoose';
import Question from '../models/Question.js';
import Submission from '../models/Submission.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize } from '../middleware/permissions.js';
import { executionLimiter } from '../middleware/rateLimits.js';
import { canReadQuestion } from '../services/visibility.js';
import { getTests, sampleTests } from '../services/questionService.js';
import { runTests, publicResults, cleanCustomTests } from '../services/codeRunner.js';
import { recordPracticeSubmission } from '../services/progressService.js';
import { AiError } from '../services/aiClient.js';

// Practice runs and submissions. Hidden tests are evaluated on the server and
// only their pass/fail status is returned.
const router = express.Router();
router.use(authMiddleware, authorize('practice:use'));

const loadForRun = async (req, res) => {
  const { questionId, language, code } = req.body || {};
  if (!mongoose.isValidObjectId(questionId)) {
    res.status(400).json({ error: 'questionId is required' });
    return null;
  }
  const question = await Question.findById(questionId);
  if (!question || !canReadQuestion(question, req.user)) {
    res.status(404).json({ error: 'Question not found' });
    return null;
  }
  if (!question.languages.includes(language)) {
    res.status(400).json({ error: `Language not allowed for this question. Use one of: ${question.languages.join(', ')}` });
    return null;
  }
  if (typeof code !== 'string' || !code.trim()) {
    res.status(400).json({ error: 'Code is required' });
    return null;
  }
  return { question, language, code };
};

const sendError = (res, error) => {
  if (error instanceof AiError) return res.status(error.status).json({ error: error.message });
  console.error('Execution error:', error.message);
  res.status(500).json({ error: 'Execution failed' });
};

// Run against sample / visible tests only. Nothing is saved.
router.post('/run', executionLimiter, async (req, res) => {
  try {
    const ctx = await loadForRun(req, res);
    if (!ctx) return;
    const tests = [...(await sampleTests(ctx.question)), ...cleanCustomTests(req.body?.customTests)];
    const run = await runTests({ code: ctx.code, language: ctx.language, tests, context: { user: req.user, college: req.college } });
    res.json(publicResults(run));
  } catch (error) {
    sendError(res, error);
  }
});

// Full evaluation against all tests (including hidden). Updates progress and points.
router.post('/', executionLimiter, async (req, res) => {
  try {
    const ctx = await loadForRun(req, res);
    if (!ctx) return;
    const tests = await getTests(ctx.question._id);
    const run = await runTests({ code: ctx.code, language: ctx.language, tests, context: { user: req.user, college: req.college } });
    const { submission, firstAccept, pointsAwarded } = await recordPracticeSubmission({
      user: req.user, question: ctx.question, language: ctx.language, code: ctx.code, run
    });
    res.status(201).json({ ...publicResults(run), submissionId: submission._id, firstAccept, pointsAwarded });
  } catch (error) {
    sendError(res, error);
  }
});

// Own submission history (optionally for one question)
router.get('/', async (req, res) => {
  try {
    const filter = { studentId: req.user._id, assessmentId: null };
    if (req.query.questionId && mongoose.isValidObjectId(req.query.questionId)) filter.questionId = req.query.questionId;
    const subs = await Submission.find(filter)
      .select('questionId language verdict passed total runtimeMs evaluationMode createdAt code')
      .populate('questionId', 'title topic difficulty')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json(subs);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
