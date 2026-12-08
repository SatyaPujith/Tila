import express from 'express';
import mongoose from 'mongoose';
import Assessment from '../models/Assessment.js';
import AssessmentAttempt from '../models/AssessmentAttempt.js';
import Question from '../models/Question.js';
import User from '../models/User.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize, requireFeature } from '../middleware/permissions.js';
import { executionLimiter } from '../middleware/rateLimits.js';
import { audit } from '../utils/audit.js';
import { cleanAudience, validateLecturerAudience, audienceMatches } from '../services/visibility.js';
import { toStudentQuestion, sampleTests } from '../services/questionService.js';
import { runTests, publicResults, cleanCustomTests } from '../services/codeRunner.js';
import {
  startAttempt, saveAnswer, finalizeAttempt, evaluateAttempt, isEligible, resultsVisible,
  isOpenForWriting, AssessmentError, GRACE_MS, recordActivity, proctoringOf
} from '../services/assessmentService.js';
import { AiError } from '../services/aiClient.js';

const router = express.Router();
router.use(authMiddleware, requireFeature('assessments'));

const LANGS = ['python', 'javascript', 'java', 'cpp', 'c'];
const oid = (v) => new mongoose.Types.ObjectId(String(v));

const sendError = (res, error) => {
  if (error instanceof AssessmentError || error instanceof AiError) return res.status(error.status).json({ error: error.message });
  console.error('Assessment error:', error.message);
  res.status(500).json({ error: 'Server error' });
};

// ======================= Lecturer / staff =======================

// Validates assessment settings. Returns { fields, error }.
const cleanAssessment = async (body, req) => {
  const b = body || {};
  const f = {};
  if (typeof b.title !== 'string' || !b.title.trim() || b.title.length > 200) return { error: 'Title is required (max 200 characters)' };
  f.title = b.title.trim();
  f.description = typeof b.description === 'string' ? b.description.slice(0, 5000) : '';
  f.type = b.type === 'assignment' ? 'assignment' : 'test';

  const startAt = new Date(b.startAt);
  const endAt = new Date(b.endAt);
  if (isNaN(startAt) || isNaN(endAt)) return { error: 'Valid start and end times are required' };
  if (endAt <= startAt) return { error: 'End time must be after start time' };
  f.startAt = startAt;
  f.endAt = endAt;

  const duration = parseInt(b.durationMinutes, 10);
  if (!Number.isInteger(duration) || duration < 1 || duration > 60 * 24 * 30) return { error: 'Duration must be between 1 minute and 30 days' };
  f.durationMinutes = duration;
  const attempts = parseInt(b.attemptsAllowed ?? 1, 10);
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 20) return { error: 'attemptsAllowed must be 1-20' };
  f.attemptsAllowed = attempts;
  f.randomizeOrder = Boolean(b.randomizeOrder);
  f.aiAssistAllowed = Boolean(b.aiAssistAllowed);
  const neg = Number(b.negativeMarkingPercent ?? 0);
  if (!(neg >= 0 && neg <= 100)) return { error: 'negativeMarkingPercent must be 0-100' };
  f.negativeMarkingPercent = neg;
  f.resultPolicy = ['immediate', 'after_close', 'manual'].includes(b.resultPolicy) ? b.resultPolicy : 'after_close';
  const langs = Array.isArray(b.allowedLanguages) ? b.allowedLanguages.filter((l) => LANGS.includes(l)) : LANGS;
  if (!langs.length) return { error: 'Allow at least one language' };
  f.allowedLanguages = langs;

  const p = b.proctoring || {};
  const maxViolations = p.maxViolations === undefined ? 5 : Number(p.maxViolations);
  if (!Number.isInteger(maxViolations) || maxViolations < 0 || maxViolations > 100) return { error: 'Malpractice limit must be a whole number 0-100' };
  f.proctoring = {
    requireFullscreen: p.requireFullscreen !== false,
    blockMultipleScreens: p.blockMultipleScreens !== false,
    disableCopyPaste: p.disableCopyPaste !== false,
    detectAiExtensions: p.detectAiExtensions !== false,
    maxViolations
  };

  const { audience, error: audErr } = cleanAudience(b.audience, req.college);
  if (audErr) return { error: audErr };
  const scopeErr = validateLecturerAudience(req.user, audience);
  if (scopeErr) return { error: scopeErr };
  f.audience = { ...audience, studentIds: [] };
  if (Array.isArray(b.audience?.studentIds) && b.audience.studentIds.length) {
    const ids = b.audience.studentIds.filter((id) => mongoose.isValidObjectId(id)).slice(0, 2000);
    const students = await User.find({ _id: { $in: ids }, collegeId: req.tenantId, role: 'student' }).select('_id').lean();
    f.audience.studentIds = students.map((s) => s._id);
  }

  if (!Array.isArray(b.questions)) return { error: 'questions must be a list' };
  if (b.questions.length > 50) return { error: 'At most 50 questions per assessment' };
  const items = [];
  for (const q of b.questions) {
    if (!mongoose.isValidObjectId(q?.questionId)) return { error: 'Invalid question id' };
    const marks = Number(q.marks ?? 10);
    if (!(marks >= 0 && marks <= 1000)) return { error: 'Marks must be 0-1000' };
    items.push({ questionId: oid(q.questionId), marks });
  }
  // Only the global bank (published) and this college's approved/published questions.
  const found = await Question.find({
    _id: { $in: items.map((i) => i.questionId) },
    $or: [
      { tenantId: null, visibility: 'global', status: 'published' },
      { tenantId: oid(req.tenantId), status: { $in: ['approved', 'published'] } }
    ]
  }).select('_id').lean();
  const allowed = new Set(found.map((q) => String(q._id)));
  const bad = items.find((i) => !allowed.has(String(i.questionId)));
  if (bad) return { error: 'Assessments can only use published global questions or approved questions from your college' };
  if (new Set(items.map((i) => String(i.questionId))).size !== items.length) return { error: 'A question was added twice' };
  f.questions = items;
  return { fields: f };
};

const staffOnly = authorize('assessments:create', 'assessments:read:college');

const tenantFor = (req, res) => {
  if (req.user.role === 'super_admin') {
    if (!mongoose.isValidObjectId(req.query.collegeId || req.body?.collegeId)) {
      res.status(400).json({ error: 'collegeId is required' });
      return null;
    }
    return String(req.query.collegeId || req.body.collegeId);
  }
  if (!req.user.collegeId) {
    res.status(403).json({ error: 'College members only' });
    return null;
  }
  return req.user.collegeId;
};

// Staff can see assessments of their college; lecturers can change only their own.
const loadForStaff = async (req, res, { write = false } = {}) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ error: 'Invalid id' });
    return null;
  }
  const tenantId = tenantFor(req, res);
  if (!tenantId) return null;
  const assessment = await Assessment.findOne({ _id: req.params.id, collegeId: tenantId });
  if (!assessment) {
    res.status(404).json({ error: 'Assessment not found' });
    return null;
  }
  const isOwner = String(assessment.createdBy) === req.user.id;
  if (write && !isOwner && req.user.role !== 'super_admin') {
    res.status(403).json({ error: 'Only the lecturer who created this assessment can change it' });
    return null;
  }
  if (!write && req.user.role === 'lecturer' && !isOwner) {
    res.status(403).json({ error: 'You can only view your own assessments' });
    return null;
  }
  return assessment;
};

const withPhase = (a) => ({ ...(a.toObject ? a.toObject() : a), phase: Assessment.prototype.phase.call(a), totalMarks: Assessment.prototype.totalMarks.call(a) });

router.get('/manage', staffOnly, async (req, res) => {
  try {
    const tenantId = tenantFor(req, res);
    if (!tenantId) return;
    const filter = { collegeId: tenantId };
    if (req.user.role === 'lecturer') filter.createdBy = req.user._id;
    const list = await Assessment.find(filter).sort({ startAt: -1 }).limit(300).populate('createdBy', 'name').lean();
    const counts = await AssessmentAttempt.aggregate([
      { $match: { assessmentId: { $in: list.map((a) => a._id) } } },
      { $group: { _id: '$assessmentId', attempts: { $sum: 1 }, students: { $addToSet: '$studentId' } } }
    ]);
    const cMap = new Map(counts.map((c) => [String(c._id), c]));
    res.json(list.map((a) => ({
      ...withPhase(a),
      createdByName: a.createdBy?.name,
      attemptCount: cMap.get(String(a._id))?.attempts || 0,
      studentCount: cMap.get(String(a._id))?.students.length || 0
    })));
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/', authorize('assessments:create'), async (req, res) => {
  try {
    const tenantId = tenantFor(req, res);
    if (!tenantId) return;
    req.tenantId = tenantId;
    const { fields, error } = await cleanAssessment(req.body, req);
    if (error) return res.status(400).json({ error });
    const assessment = await Assessment.create({ ...fields, collegeId: tenantId, createdBy: req.user._id, status: 'draft' });
    audit(req, 'assessment.create', { targetType: 'assessment', targetId: assessment._id, collegeId: tenantId });
    res.status(201).json(withPhase(assessment));
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/available', authorize('assessments:attempt'), async (req, res) => {
  try {
    if (!req.user.collegeId) return res.json([]);
    const list = await Assessment.find({ collegeId: req.user.collegeId, status: { $ne: 'draft' }, endAt: { $gt: new Date(Date.now() - 60 * 86400000) } })
      .sort({ startAt: 1 }).lean();
    const eligible = list.filter((a) => audienceMatches(a.audience, req.user));
    const attempts = await AssessmentAttempt.find({ studentId: req.user._id, assessmentId: { $in: eligible.map((a) => a._id) } })
      .select('assessmentId attemptNo status score maxScore evaluationStatus expiresAt').lean();
    const now = new Date();
    res.json(eligible.map((a) => {
      const mine = attempts.filter((t) => String(t.assessmentId) === String(a._id));
      const visible = resultsVisible(a, now);
      return {
        id: a._id,
        title: a.title,
        description: a.description,
        type: a.type,
        startAt: a.startAt,
        endAt: a.endAt,
        durationMinutes: a.durationMinutes,
        attemptsAllowed: a.attemptsAllowed,
        questionCount: a.questions.length,
        totalMarks: a.questions.reduce((s, q) => s + q.marks, 0),
        phase: Assessment.prototype.phase.call(a, now),
        aiAssistAllowed: a.aiAssistAllowed,
        proctoring: proctoringOf(a),
        attemptsUsed: mine.length,
        activeAttemptId: mine.find((t) => t.status === 'in_progress')?._id || null,
        resultsVisible: visible,
        bestScore: visible && mine.some((t) => t.evaluationStatus === 'done') ? Math.max(...mine.filter((t) => t.evaluationStatus === 'done').map((t) => t.score)) : null
      };
    }));
  } catch (error) {
    sendError(res, error);
  }
});

// ---- Student attempt endpoints ----

const loadOwnAttempt = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.attemptId)) {
    res.status(400).json({ error: 'Invalid attempt id' });
    return null;
  }
  const attempt = await AssessmentAttempt.findOne({ _id: req.params.attemptId, studentId: req.user._id });
  if (!attempt) {
    res.status(404).json({ error: 'Attempt not found' });
    return null;
  }
  return attempt;
};

router.get('/attempts/:attemptId', authorize('assessments:attempt'), async (req, res) => {
  try {
    let attempt = await loadOwnAttempt(req, res);
    if (!attempt) return;
    if (attempt.status === 'in_progress' && attempt.expiresAt.getTime() + GRACE_MS < Date.now()) {
      attempt = await finalizeAttempt(attempt._id, true);
    }
    const assessment = await Assessment.findById(attempt.assessmentId);
    const questions = await Question.find({ _id: { $in: attempt.questionOrder } });
    const qMap = new Map(questions.map((q) => [String(q._id), q]));
    const marks = new Map(assessment.questions.map((q) => [String(q.questionId), q.marks]));
    const visible = resultsVisible(assessment) && attempt.evaluationStatus === 'done';
    res.json({
      id: attempt._id,
      assessment: {
        id: assessment._id, title: assessment.title, description: assessment.description,
        allowedLanguages: assessment.allowedLanguages, aiAssistAllowed: assessment.aiAssistAllowed, endAt: assessment.endAt,
        proctoring: proctoringOf(assessment)
      },
      status: attempt.status,
      violations: attempt.violations || 0,
      terminatedForMalpractice: Boolean(attempt.terminatedForMalpractice),
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      serverNow: new Date(),
      questions: attempt.questionOrder.map((id) => qMap.get(String(id))).filter(Boolean)
        .map((q) => ({ ...toStudentQuestion(q), marks: marks.get(String(q._id)) || 0 })),
      answers: attempt.answers,
      evaluationStatus: attempt.evaluationStatus,
      ...(visible && { score: attempt.score, maxScore: attempt.maxScore, results: attempt.results })
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.put('/attempts/:attemptId/answer', authorize('assessments:attempt'), async (req, res) => {
  try {
    const attempt = await loadOwnAttempt(req, res);
    if (!attempt) return;
    const { questionId, language, code } = req.body || {};
    if (!attempt.questionOrder.some((id) => String(id) === String(questionId))) return res.status(400).json({ error: 'Question is not part of this assessment' });
    const assessment = await Assessment.findById(attempt.assessmentId).select('allowedLanguages').lean();
    if (!assessment.allowedLanguages.includes(language)) return res.status(400).json({ error: 'Language not allowed in this assessment' });
    if (typeof code !== 'string' || code.length > 50000) return res.status(400).json({ error: 'Invalid code' });
    const updated = await saveAnswer(attempt._id, req.user._id, { questionId: oid(questionId), language, code });
    if (!updated) return res.status(409).json({ error: 'Time is up. This attempt can no longer be changed.', expired: true });
    res.json({ savedAt: new Date(), serverNow: new Date(), expiresAt: updated.expiresAt });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/attempts/:attemptId/run', authorize('assessments:attempt'), executionLimiter, async (req, res) => {
  try {
    const attempt = await loadOwnAttempt(req, res);
    if (!attempt) return;
    if (!isOpenForWriting(attempt)) return res.status(409).json({ error: 'This attempt is closed', expired: true });
    const { questionId, language, code } = req.body || {};
    if (!attempt.questionOrder.some((id) => String(id) === String(questionId))) return res.status(400).json({ error: 'Question is not part of this assessment' });
    const assessment = await Assessment.findById(attempt.assessmentId).select('allowedLanguages').lean();
    if (!assessment.allowedLanguages.includes(language)) return res.status(400).json({ error: 'Language not allowed in this assessment' });
    const question = await Question.findById(questionId);
    const tests = [...(await sampleTests(question)), ...cleanCustomTests(req.body?.customTests)];
    const run = await runTests({ code, language, tests, context: { user: req.user, college: req.college } });
    res.json(publicResults(run));
  } catch (error) {
    sendError(res, error);
  }
});

// Exam-screen events (tab switch, full-screen exit, extra monitor, blocked copy/paste...).
// Violations are counted here; reaching the limit auto-submits the attempt.
router.post('/attempts/:attemptId/activity', authorize('assessments:attempt'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.attemptId)) return res.status(400).json({ error: 'Invalid attempt id' });
    const type = String(req.body?.type || '').slice(0, 40);
    if (!type) return res.status(400).json({ error: 'type is required' });
    const result = await recordActivity(req.params.attemptId, req.user._id, type, req.body?.detail || '');
    if (result.terminated) audit(req, 'assessment.terminated_malpractice', { targetType: 'attempt', targetId: req.params.attemptId, meta: { violations: result.violations } });
    res.json(result);
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/attempts/:attemptId/submit', authorize('assessments:attempt'), async (req, res) => {
  try {
    const attempt = await loadOwnAttempt(req, res);
    if (!attempt) return;
    const expired = attempt.expiresAt.getTime() + GRACE_MS < Date.now();
    const finalized = await finalizeAttempt(attempt._id, expired);
    res.json({ status: finalized.status, submittedAt: finalized.submittedAt, evaluationStatus: finalized.evaluationStatus });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/:id/start', authorize('assessments:attempt'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const assessment = await Assessment.findById(req.params.id);
    if (!assessment || !isEligible(assessment, req.user)) return res.status(404).json({ error: 'Assessment not found' });
    const { attempt, resumed } = await startAttempt(assessment, req.user, req.body?.environment || {});
    audit(req, resumed ? 'assessment.resume' : 'assessment.start', { targetType: 'attempt', targetId: attempt._id });
    res.status(resumed ? 200 : 201).json({ attemptId: attempt._id, expiresAt: attempt.expiresAt, serverNow: new Date(), resumed });
  } catch (error) {
    sendError(res, error);
  }
});

// ---- Staff detail endpoints ----

router.get('/:id', staffOnly, async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res);
    if (!assessment) return;
    const questions = await Question.find({ _id: { $in: assessment.questions.map((q) => q.questionId) } }).select('title topic difficulty tenantId status').lean();
    const qMap = new Map(questions.map((q) => [String(q._id), q]));
    res.json({
      ...withPhase(assessment),
      questions: assessment.questions.map((q) => ({
        questionId: q.questionId,
        marks: q.marks,
        title: qMap.get(String(q.questionId))?.title,
        topic: qMap.get(String(q.questionId))?.topic,
        difficulty: qMap.get(String(q.questionId))?.difficulty,
        scope: qMap.get(String(q.questionId))?.tenantId ? 'college' : 'global'
      }))
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.put('/:id', authorize('assessments:create'), async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res, { write: true });
    if (!assessment) return;
    if (assessment.status !== 'draft') return res.status(400).json({ error: 'Unpublish the assessment before editing it' });
    req.tenantId = String(assessment.collegeId);
    const { fields, error } = await cleanAssessment(req.body, req);
    if (error) return res.status(400).json({ error });
    Object.assign(assessment, fields, { updatedAt: new Date() });
    await assessment.save();
    audit(req, 'assessment.update', { targetType: 'assessment', targetId: assessment._id });
    res.json(withPhase(assessment));
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/:id/publish', authorize('assessments:publish'), async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res, { write: true });
    if (!assessment) return;
    if (assessment.status !== 'draft') return res.status(400).json({ error: 'Already published' });
    if (!assessment.questions.length) return res.status(400).json({ error: 'Add at least one question' });
    if (assessment.endAt <= new Date()) return res.status(400).json({ error: 'The end time has already passed' });
    assessment.status = 'published';
    assessment.publishedAt = new Date();
    await assessment.save();
    audit(req, 'assessment.publish', { targetType: 'assessment', targetId: assessment._id });
    res.json(withPhase(assessment));
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/:id/unpublish', authorize('assessments:publish'), async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res, { write: true });
    if (!assessment) return;
    if (await AssessmentAttempt.exists({ assessmentId: assessment._id })) {
      return res.status(400).json({ error: 'Students have already started this assessment; it can no longer be unpublished' });
    }
    assessment.status = 'draft';
    await assessment.save();
    audit(req, 'assessment.unpublish', { targetType: 'assessment', targetId: assessment._id });
    res.json(withPhase(assessment));
  } catch (error) {
    sendError(res, error);
  }
});

router.delete('/:id', authorize('assessments:create'), async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res, { write: true });
    if (!assessment) return;
    if (assessment.status !== 'draft') return res.status(400).json({ error: 'Only draft assessments can be deleted' });
    await assessment.deleteOne();
    audit(req, 'assessment.delete', { targetType: 'assessment', targetId: assessment._id });
    res.json({ deleted: true });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/:id/release-results', authorize('assessments:publish'), async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res, { write: true });
    if (!assessment) return;
    assessment.resultsReleased = true;
    if (assessment.phase() === 'closed') assessment.status = 'evaluated';
    await assessment.save();
    audit(req, 'assessment.release_results', { targetType: 'assessment', targetId: assessment._id });
    res.json(withPhase(assessment));
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/:id/attempts', staffOnly, async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res);
    if (!assessment) return;
    const attempts = await AssessmentAttempt.find({ assessmentId: assessment._id })
      .select('-answers').populate('studentId', 'name email department batch rollNumber').sort({ score: -1 }).lean();
    res.json(attempts.map((a) => ({
      id: a._id,
      student: a.studentId,
      attemptNo: a.attemptNo,
      status: a.status,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
      evaluationStatus: a.evaluationStatus,
      evaluationMode: a.evaluationMode,
      score: a.score,
      maxScore: a.maxScore,
      results: a.results,
      violations: a.violations || 0,
      terminatedForMalpractice: Boolean(a.terminatedForMalpractice),
      // Per-type counts, e.g. { tab_hidden: 2, paste_blocked: 5 }
      activitySummary: (a.activityLog || []).reduce((acc, e) => { acc[e.type] = (acc[e.type] || 0) + 1; return acc; }, {}),
      environment: a.environment || null,
      tabSwitches: (a.activityLog || []).filter((e) => e.type === 'tab_hidden').length
    })));
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/:id/attempts/:attemptId', staffOnly, async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res);
    if (!assessment) return;
    const attempt = await AssessmentAttempt.findOne({ _id: req.params.attemptId, assessmentId: assessment._id })
      .populate('studentId', 'name email department batch').lean();
    if (!attempt) return res.status(404).json({ error: 'Attempt not found' });
    res.json(attempt);
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/:id/attempts/:attemptId/reevaluate', authorize('assessments:publish'), async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res, { write: true });
    if (!assessment) return;
    const reset = await AssessmentAttempt.findOneAndUpdate(
      { _id: req.params.attemptId, assessmentId: assessment._id, status: { $ne: 'in_progress' }, evaluationStatus: { $in: ['failed', 'done'] } },
      { $set: { evaluationStatus: 'pending' } },
      { new: true }
    );
    if (!reset) return res.status(400).json({ error: 'This attempt cannot be re-evaluated right now' });
    evaluateAttempt(reset._id).catch((err) => console.error('Re-evaluation failed:', err.message));
    res.json({ evaluationStatus: 'pending' });
  } catch (error) {
    sendError(res, error);
  }
});

// Participation and question-level performance
router.get('/:id/analytics', staffOnly, async (req, res) => {
  try {
    const assessment = await loadForStaff(req, res);
    if (!assessment) return;
    const students = await User.find({ collegeId: assessment.collegeId, role: 'student', status: 'active' })
      .select('name email department batch rollNumber').lean();
    const eligible = students.filter((s) => audienceMatches(assessment.audience, { ...s, id: s._id }));
    const attempts = await AssessmentAttempt.find({ assessmentId: assessment._id }).lean();
    const attemptedIds = new Set(attempts.map((a) => String(a.studentId)));
    const done = attempts.filter((a) => a.evaluationStatus === 'done');
    const best = new Map();
    for (const a of done) {
      const key = String(a.studentId);
      if (!best.has(key) || best.get(key).score < a.score) best.set(key, a);
    }
    const bestList = [...best.values()];
    const total = assessment.totalMarks();
    const questions = await Question.find({ _id: { $in: assessment.questions.map((q) => q.questionId) } }).select('title topic').lean();
    const qTitle = new Map(questions.map((q) => [String(q._id), q]));
    const perQuestion = assessment.questions.map((q) => {
      const rs = bestList.map((a) => a.results.find((r) => String(r.questionId) === String(q.questionId))).filter(Boolean);
      const attempted = rs.filter((r) => r.verdict !== 'not_attempted');
      return {
        questionId: q.questionId,
        title: qTitle.get(String(q.questionId))?.title,
        topic: qTitle.get(String(q.questionId))?.topic,
        maxMarks: q.marks,
        attempted: attempted.length,
        fullySolved: rs.filter((r) => r.verdict === 'accepted').length,
        averageMarks: rs.length ? Math.round((rs.reduce((s, r) => s + r.marksAwarded, 0) / rs.length) * 100) / 100 : 0
      };
    });
    res.json({
      eligibleStudents: eligible.length,
      attemptedStudents: attemptedIds.size,
      completionRate: eligible.length ? Math.round((attemptedIds.size / eligible.length) * 100) : 0,
      averageScore: bestList.length ? Math.round((bestList.reduce((s, a) => s + a.score, 0) / bestList.length) * 100) / 100 : 0,
      totalMarks: total,
      highestScore: bestList.length ? Math.max(...bestList.map((a) => a.score)) : 0,
      perQuestion,
      notAttempted: eligible.filter((s) => !attemptedIds.has(String(s._id))).map((s) => ({ id: s._id, name: s.name, email: s.email, department: s.department, batch: s.batch, rollNumber: s.rollNumber }))
    });
  } catch (error) {
    sendError(res, error);
  }
});

export default router;
