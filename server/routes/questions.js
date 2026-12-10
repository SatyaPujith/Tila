import express from 'express';
import mongoose from 'mongoose';
import Question, { TOPICS, LANGUAGES } from '../models/Question.js';
import StudentProgress from '../models/StudentProgress.js';
import Bookmark from '../models/Bookmark.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize, requireFeature } from '../middleware/permissions.js';
import { executionLimiter, generationLimiter } from '../middleware/rateLimits.js';
import { audit } from '../utils/audit.js';
import {
  readableQuestionFilter, globalPublishedFilter, collegePublishedFilterForStudent,
  canReadQuestion, canManageQuestion, validateLecturerAudience, cleanAudience
} from '../services/visibility.js';
import {
  cleanQuestionFields, cleanTests, replaceTests, getTests, snapshotVersion, toStudentQuestion, toSummary
} from '../services/questionService.js';
import { generate, parseJson, checkCollegeQuota, AiError } from '../services/aiClient.js';
import { runTests } from '../services/codeRunner.js';
import { cached } from '../services/cache.js';

const router = express.Router();
router.use(authMiddleware);

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100);
const isStaff = (user) => ['super_admin', 'college_admin', 'lecturer'].includes(user.role);

const sendError = (res, error, fallback = 'Server error') => {
  if (error instanceof AiError) return res.status(error.status).json({ error: error.message });
  console.error(fallback, error.message);
  return res.status(500).json({ error: fallback });
};

// ---------- Student practice ----------

// Topic list with published question counts (global bank + visible college questions)
router.get('/topics', authorize('practice:use', 'questions:read:college'), async (req, res) => {
  try {
    const counts = await cached('q:topics', 5 * 60_000, () => Question.aggregate([
      { $match: { ...globalPublishedFilter() } },
      { $group: { _id: '$topic', count: { $sum: 1 } } }
    ]));
    const map = new Map(counts.map((c) => [c._id, c.count]));
    res.json({
      topics: TOPICS.map((t) => ({ topic: t, count: map.get(t) || 0 })),
      languages: LANGUAGES
    });
  } catch (error) {
    sendError(res, error);
  }
});

// Practice list. scope=global (TILA bank) | college (published to me) | bookmarked
router.get('/practice', authorize('practice:use', 'questions:read:college'), async (req, res) => {
  try {
    const { scope = 'global', topic, difficulty, search, company } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    let filter;
    if (scope === 'college') {
      if (!req.user.collegeId) return res.json({ items: [], total: 0, page, limit });
      filter = isStaff(req.user)
        ? { tenantId: new mongoose.Types.ObjectId(req.user.collegeId), status: 'published' }
        : collegePublishedFilterForStudent(req.user);
    } else if (scope === 'bookmarked') {
      const marks = await Bookmark.find({ studentId: req.user._id }).select('questionId').lean();
      filter = { $and: [readableQuestionFilter(req.user), { _id: { $in: marks.map((m) => m.questionId) } }] };
    } else {
      filter = globalPublishedFilter();
    }
    const extra = {};
    if (topic) extra.topic = String(topic);
    if (difficulty) extra.difficulty = String(difficulty);
    if (company) extra.companyTags = String(company);
    if (search) extra.title = new RegExp(escapeRegex(search), 'i');
    const finalFilter = Object.keys(extra).length ? { $and: [filter, extra] } : filter;

    const load = () => Promise.all([
      Question.find(finalFilter).select('title topic difficulty companyTags tenantId status aiGenerated updatedAt')
        .sort({ topic: 1, difficulty: 1, createdAt: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      Question.countDocuments(finalFilter)
    ]);
    // The global bank is identical for every student, so its pages are shared from cache
    // (dropped automatically when any question changes). Per-student progress is added below.
    const [items, total] = scope === 'global'
      ? await cached(`q:practice:${JSON.stringify([topic, difficulty, company, search, page, limit])}`, 2 * 60_000, load)
      : await load();
    const ids = items.map((q) => q._id);
    const [progress, marks] = await Promise.all([
      StudentProgress.find({ studentId: req.user._id, questionId: { $in: ids } }).select('questionId status attempts').lean(),
      Bookmark.find({ studentId: req.user._id, questionId: { $in: ids } }).select('questionId').lean()
    ]);
    const pMap = new Map(progress.map((p) => [String(p.questionId), p]));
    const bSet = new Set(marks.map((m) => String(m.questionId)));
    res.json({
      items: items.map((q) => ({
        ...toSummary(q),
        progress: pMap.get(String(q._id))?.status || 'new',
        attempts: pMap.get(String(q._id))?.attempts || 0,
        bookmarked: bSet.has(String(q._id))
      })),
      total,
      page,
      limit
    });
  } catch (error) {
    sendError(res, error);
  }
});

// ---------- Staff management lists ----------

// scope=mine | college | global ; status filter optional
router.get('/manage', authorize('questions:create', 'questions:read:college'), async (req, res) => {
  try {
    const { scope = 'mine', status, topic, search } = req.query;
    let filter;
    if (req.user.role === 'super_admin') {
      filter = scope === 'college' && mongoose.isValidObjectId(req.query.collegeId)
        ? { tenantId: req.query.collegeId }
        : { tenantId: null };
    } else if (scope === 'global') {
      filter = globalPublishedFilter();
    } else if (scope === 'college' || req.user.role === 'college_admin') {
      filter = { tenantId: req.user.collegeId };
    } else {
      filter = { tenantId: req.user.collegeId, createdBy: req.user._id };
    }
    if (status) filter.status = String(status);
    if (topic) filter.topic = String(topic);
    if (search) filter.title = new RegExp(escapeRegex(search), 'i');
    const items = await Question.find(filter).sort({ updatedAt: -1 }).limit(500)
      .populate('createdBy', 'name').lean();
    res.json(items.map((q) => ({ ...toSummary(q), createdByName: q.createdBy?.name || 'NextGen Scholars' })));
  } catch (error) {
    sendError(res, error);
  }
});

// ---------- AI generation (lecturers & super admin; drafts only) ----------

router.post('/generate', authorize('questions:generate'), requireFeature('lecturerGeneration'), generationLimiter, async (req, res) => {
  try {
    const { topic, difficulty = 'Medium', instructions = '', count = 1 } = req.body || {};
    if (typeof topic !== 'string' || !topic.trim() || topic.length > 100) return res.status(400).json({ error: 'topic is required' });
    if (!['Easy', 'Medium', 'Hard'].includes(difficulty)) return res.status(400).json({ error: 'Invalid difficulty' });
    const n = Math.min(Math.max(parseInt(count, 10) || 1, 1), 3);
    await checkCollegeQuota(req.college);

    const prompt = `Create ${n} ORIGINAL coding problem(s) for college placement practice.
Topic: ${topic}
Difficulty: ${difficulty}
Extra instructions from the lecturer: ${String(instructions).slice(0, 2000) || 'none'}

Programs read from standard input and write to standard output. Inputs must be plain text (numbers / strings separated by spaces and newlines), no JSON.
Provide at least 6 test cases per problem covering edge cases; expected outputs must be exactly what a correct program prints.
The reference solution must be a complete Python 3 program that reads stdin and prints the answer.

Reply with ONLY a JSON array:
[{
 "title": "", "statement": "", "inputFormat": "", "outputFormat": "", "constraints": "",
 "samples": [{"input": "", "output": "", "explanation": ""}],
 "tests": [{"input": "", "expectedOutput": ""}],
 "hints": [""], "editorial": "", "referenceSolution": "",
 "timeComplexity": "", "spaceComplexity": "", "companyTags": [""], "subtopic": ""
}]`;

    const { text } = await generate({ prompt, feature: 'question_generation', json: true, user: req.user, college: req.college });
    const parsed = parseJson(text);
    const list = (Array.isArray(parsed) ? parsed : [parsed]).slice(0, n);

    const created = [];
    for (const item of list) {
      const { fields, error } = cleanQuestionFields({ ...item, topic, difficulty, referenceLanguage: 'python' });
      if (error) continue;
      const { tests } = cleanTests(Array.isArray(item.tests) ? item.tests : []);
      const isGlobal = req.user.role === 'super_admin';
      const question = await Question.create({
        ...fields,
        tenantId: isGlobal ? null : req.user.collegeId,
        visibility: isGlobal ? 'global' : 'college',
        status: 'draft',
        aiGenerated: true,
        source: 'ai-generated',
        createdBy: req.user._id
      });
      await replaceTests(question._id, tests || []);
      created.push({ ...toSummary(question), testCount: tests?.length || 0 });
    }
    if (!created.length) return res.status(502).json({ error: 'AI did not return a usable question. Please try again.' });
    audit(req, 'question.generate', { meta: { count: created.length, topic } });
    res.status(201).json({ created, note: 'Generated questions are private drafts. Review, validate and publish them before students can see them.' });
  } catch (error) {
    sendError(res, error, 'Question generation failed');
  }
});

// ---------- Bulk import & bulk actions ----------

const MAX_BULK = 100;

// POST /api/questions/bulk  { questions: [{ ...fields, tests: [...] }] }
// Creates drafts; each item is validated independently so one bad question doesn't
// block the rest. Images are already uploaded and referenced inline as Markdown.
router.post('/bulk', authorize('questions:create'), async (req, res) => {
  try {
    const items = req.body?.questions;
    if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'questions must be a non-empty list' });
    if (items.length > MAX_BULK) return res.status(400).json({ error: `At most ${MAX_BULK} questions per import` });
    const isGlobal = req.user.role === 'super_admin';
    if (!isGlobal && !req.user.collegeId) return res.status(403).json({ error: 'Only college lecturers can create questions' });

    const created = [];
    const failed = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i] || {};
      const { fields, error } = cleanQuestionFields(item);
      if (error) { failed.push({ index: i, title: item.title || '', error }); continue; }
      const t = cleanTests(Array.isArray(item.tests) ? item.tests : []);
      if (t.error) { failed.push({ index: i, title: fields.title, error: t.error }); continue; }
      const question = await Question.create({
        ...fields,
        tenantId: isGlobal ? null : req.user.collegeId,
        visibility: isGlobal ? 'global' : 'college',
        status: 'draft',
        source: fields.source || 'bulk-import',
        createdBy: req.user._id
      });
      await replaceTests(question._id, t.tests);
      created.push({ index: i, id: question._id, title: question.title, testCount: t.tests.length });
    }
    audit(req, 'question.bulk_import', { meta: { created: created.length, failed: failed.length } });
    // 200 even when every item failed: the per-item reasons are in `failed`.
    res.status(created.length ? 201 : 200).json({ created, failed });
  } catch (error) {
    sendError(res, error, 'Bulk import failed');
  }
});

// POST /api/questions/bulk-action  { ids: [], action: approve|publish|unpublish|archive|delete, audience?, publishAt?, publishUntil? }
router.post('/bulk-action', authorize('questions:create'), async (req, res) => {
  try {
    const { ids, action } = req.body || {};
    const ACTIONS = ['approve', 'publish', 'unpublish', 'archive', 'delete'];
    if (!ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action' });
    if (!Array.isArray(ids) || !ids.length || ids.length > 500) return res.status(400).json({ error: 'Select 1-500 questions' });
    if ((action === 'approve' || action === 'publish' || action === 'unpublish') && !hasPermissionForPublish(req)) {
      return res.status(403).json({ error: 'You do not have permission to do this' });
    }

    let audience;
    if (action === 'publish' && req.user.role !== 'super_admin') {
      const cleaned = cleanAudience(req.body?.audience, req.college);
      if (cleaned.error) return res.status(400).json({ error: cleaned.error });
      const scopeError = validateLecturerAudience(req.user, cleaned.audience);
      if (scopeError) return res.status(403).json({ error: scopeError });
      audience = cleaned.audience;
    }
    const parseDate = (v) => (v ? new Date(v) : null);
    const publishAt = parseDate(req.body?.publishAt);
    const publishUntil = parseDate(req.body?.publishUntil);

    const valid = ids.filter((id) => mongoose.isValidObjectId(id));
    const questions = await Question.find({ _id: { $in: valid } });
    const done = [];
    const skipped = [];
    for (const q of questions) {
      if (!canManageQuestion(q, req.user)) { skipped.push({ id: q._id, title: q.title, reason: 'not yours' }); continue; }
      if (action === 'approve') {
        if (q.status !== 'draft') { skipped.push({ id: q._id, title: q.title, reason: `already ${q.status}` }); continue; }
        if (!(await getTests(q._id)).length) { skipped.push({ id: q._id, title: q.title, reason: 'no test cases' }); continue; }
        q.status = 'approved';
        q.approvedBy = req.user._id;
      } else if (action === 'publish') {
        if (!['approved', 'published'].includes(q.status)) { skipped.push({ id: q._id, title: q.title, reason: 'approve it first' }); continue; }
        if (q.tenantId && audience) q.audience = audience;
        q.publishAt = publishAt;
        q.publishUntil = publishUntil;
        q.status = 'published';
        q.publishedBy = req.user._id;
        q.publishedAt = new Date();
      } else if (action === 'unpublish') {
        if (q.status !== 'published') { skipped.push({ id: q._id, title: q.title, reason: 'not published' }); continue; }
        q.status = 'approved';
      } else if (action === 'archive') {
        q.status = 'archived';
      } else if (action === 'delete') {
        if (q.status !== 'draft') { skipped.push({ id: q._id, title: q.title, reason: 'only drafts can be deleted' }); continue; }
        await replaceTests(q._id, []);
        await q.deleteOne();
        done.push({ id: q._id, title: q.title });
        continue;
      }
      q.updatedAt = new Date();
      await q.save();
      done.push({ id: q._id, title: q.title });
    }
    audit(req, `question.bulk_${action}`, { meta: { done: done.length, skipped: skipped.length } });
    res.json({ done, skipped });
  } catch (error) {
    sendError(res, error, 'Bulk action failed');
  }
});

const hasPermissionForPublish = (req) => ['super_admin', 'lecturer'].includes(req.user.role);

// ---------- CRUD ----------

router.post('/', authorize('questions:create'), async (req, res) => {
  try {
    const { fields, error } = cleanQuestionFields(req.body);
    if (error) return res.status(400).json({ error });
    const isGlobal = req.user.role === 'super_admin';
    if (!isGlobal && !req.user.collegeId) return res.status(403).json({ error: 'Only college lecturers can create questions' });
    let tests = [];
    if (req.body?.tests !== undefined) {
      const t = cleanTests(req.body.tests);
      if (t.error) return res.status(400).json({ error: t.error });
      tests = t.tests;
    }
    const question = await Question.create({
      ...fields,
      tenantId: isGlobal ? null : req.user.collegeId,
      visibility: isGlobal ? 'global' : 'college',
      status: 'draft',
      createdBy: req.user._id
    });
    await replaceTests(question._id, tests);
    audit(req, 'question.create', { targetType: 'question', targetId: question._id });
    res.status(201).json(question);
  } catch (error) {
    sendError(res, error);
  }
});

const loadQuestion = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ error: 'Invalid id' });
    return null;
  }
  const question = await Question.findById(req.params.id);
  if (!question || !canReadQuestion(question, req.user)) {
    res.status(404).json({ error: 'Question not found' });
    return null;
  }
  return question;
};

const loadManageable = async (req, res) => {
  const question = await loadQuestion(req, res);
  if (!question) return null;
  if (!canManageQuestion(question, req.user)) {
    res.status(403).json({ error: 'You can only change questions you created' });
    return null;
  }
  return question;
};

router.get('/:id', async (req, res) => {
  try {
    const question = await loadQuestion(req, res);
    if (!question) return;
    if (canManageQuestion(question, req.user)) {
      const tests = await getTests(question._id);
      return res.json({ ...question.toObject(), id: question._id, tests, canEdit: true });
    }
    const [progress, bookmark] = await Promise.all([
      StudentProgress.findOne({ studentId: req.user._id, questionId: question._id }).lean(),
      Bookmark.exists({ studentId: req.user._id, questionId: question._id })
    ]);
    const payload = toStudentQuestion(question);
    // Editorial unlocks after solving (or for staff previews).
    if (progress?.status === 'solved' || isStaff(req.user)) payload.editorial = question.editorial;
    res.json({ ...payload, progress: progress?.status || 'new', attempts: progress?.attempts || 0, bookmarked: Boolean(bookmark), canEdit: false });
  } catch (error) {
    sendError(res, error);
  }
});

router.put('/:id', authorize('questions:create'), async (req, res) => {
  try {
    const question = await loadManageable(req, res);
    if (!question) return;
    if (question.status === 'archived') return res.status(400).json({ error: 'Archived questions cannot be edited' });
    const { fields, error } = cleanQuestionFields(req.body, true);
    if (error) return res.status(400).json({ error });
    await snapshotVersion(question, req.user._id);
    Object.assign(question, fields, { updatedAt: new Date(), version: question.version + 1 });
    // Editing approved content sends it back for re-approval; published stays live but versioned.
    if (question.status === 'approved') question.status = 'draft';
    await question.save();
    if (req.body?.tests !== undefined) {
      const t = cleanTests(req.body.tests);
      if (t.error) return res.status(400).json({ error: t.error });
      await replaceTests(question._id, t.tests);
    }
    audit(req, 'question.update', { targetType: 'question', targetId: question._id, meta: { version: question.version } });
    res.json({ ...question.toObject(), tests: await getTests(question._id) });
  } catch (error) {
    sendError(res, error);
  }
});

router.put('/:id/tests', authorize('questions:create'), async (req, res) => {
  try {
    const question = await loadManageable(req, res);
    if (!question) return;
    const t = cleanTests(req.body?.tests);
    if (t.error) return res.status(400).json({ error: t.error });
    await replaceTests(question._id, t.tests);
    question.updatedAt = new Date();
    await question.save();
    res.json({ tests: await getTests(question._id) });
  } catch (error) {
    sendError(res, error);
  }
});

// Runs the reference solution against every test case so the lecturer can check
// AI-generated (or hand-written) expected outputs before approving.
router.post('/:id/validate', authorize('questions:create'), executionLimiter, async (req, res) => {
  try {
    const question = await loadManageable(req, res);
    if (!question) return;
    if (!question.referenceSolution?.trim()) return res.status(400).json({ error: 'Add a reference solution first' });
    const tests = await getTests(question._id);
    const run = await runTests({
      code: question.referenceSolution,
      language: question.referenceLanguage || 'python',
      tests,
      context: { user: req.user, college: req.college }
    });
    res.json(run);
  } catch (error) {
    sendError(res, error, 'Validation failed');
  }
});

router.post('/:id/approve', authorize('questions:publish'), async (req, res) => {
  try {
    const question = await loadManageable(req, res);
    if (!question) return;
    if (question.status !== 'draft') return res.status(400).json({ error: `Only drafts can be approved (current: ${question.status})` });
    const testCount = (await getTests(question._id)).length;
    if (!testCount) return res.status(400).json({ error: 'Add at least one test case before approving' });
    question.status = 'approved';
    question.approvedBy = req.user._id;
    question.updatedAt = new Date();
    await question.save();
    audit(req, 'question.approve', { targetType: 'question', targetId: question._id });
    res.json(question);
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/:id/publish', authorize('questions:publish'), async (req, res) => {
  try {
    const question = await loadManageable(req, res);
    if (!question) return;
    if (!['approved', 'published'].includes(question.status)) {
      return res.status(400).json({ error: 'Approve the question before publishing it' });
    }
    if (question.tenantId) {
      const { audience, error } = cleanAudience(req.body?.audience, req.college);
      if (error) return res.status(400).json({ error });
      const scopeError = validateLecturerAudience(req.user, audience);
      if (scopeError) return res.status(403).json({ error: scopeError });
      question.audience = audience;
    }
    const parseDate = (v) => (v ? new Date(v) : null);
    const publishAt = parseDate(req.body?.publishAt);
    const publishUntil = parseDate(req.body?.publishUntil);
    if ((publishAt && isNaN(publishAt)) || (publishUntil && isNaN(publishUntil))) return res.status(400).json({ error: 'Invalid publication window' });
    if (publishAt && publishUntil && publishUntil <= publishAt) return res.status(400).json({ error: 'publishUntil must be after publishAt' });
    question.publishAt = publishAt;
    question.publishUntil = publishUntil;
    question.status = 'published';
    question.publishedBy = req.user._id;
    question.publishedAt = new Date();
    question.updatedAt = new Date();
    await question.save();
    audit(req, 'question.publish', { targetType: 'question', targetId: question._id, meta: { audience: question.audience } });
    res.json(question);
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/:id/unpublish', authorize('questions:publish'), async (req, res) => {
  try {
    const question = await loadManageable(req, res);
    if (!question) return;
    if (question.status !== 'published') return res.status(400).json({ error: 'Question is not published' });
    question.status = 'approved';
    question.updatedAt = new Date();
    await question.save();
    audit(req, 'question.unpublish', { targetType: 'question', targetId: question._id });
    res.json(question);
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/:id/archive', authorize('questions:create'), async (req, res) => {
  try {
    const question = await loadManageable(req, res);
    if (!question) return;
    question.status = 'archived';
    question.updatedAt = new Date();
    await question.save();
    audit(req, 'question.archive', { targetType: 'question', targetId: question._id });
    res.json(question);
  } catch (error) {
    sendError(res, error);
  }
});

router.delete('/:id', authorize('questions:create'), async (req, res) => {
  try {
    const question = await loadManageable(req, res);
    if (!question) return;
    if (question.status !== 'draft') return res.status(400).json({ error: 'Only drafts can be deleted. Archive published questions instead.' });
    await replaceTests(question._id, []);
    await question.deleteOne();
    audit(req, 'question.delete', { targetType: 'question', targetId: question._id });
    res.json({ deleted: true });
  } catch (error) {
    sendError(res, error);
  }
});

// Bookmarks
router.post('/:id/bookmark', authorize('practice:use'), async (req, res) => {
  try {
    const question = await loadQuestion(req, res);
    if (!question) return;
    await Bookmark.updateOne({ studentId: req.user._id, questionId: question._id }, { $setOnInsert: { createdAt: new Date() } }, { upsert: true });
    res.json({ bookmarked: true });
  } catch (error) {
    sendError(res, error);
  }
});

router.delete('/:id/bookmark', authorize('practice:use'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    await Bookmark.deleteOne({ studentId: req.user._id, questionId: req.params.id });
    res.json({ bookmarked: false });
  } catch (error) {
    sendError(res, error);
  }
});

export default router;
