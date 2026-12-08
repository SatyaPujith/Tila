import express from 'express';
import mongoose from 'mongoose';
import Material from '../models/Material.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize, requireFeature } from '../middleware/permissions.js';
import { generationLimiter } from '../middleware/rateLimits.js';
import { audit } from '../utils/audit.js';
import { cleanAudience, validateLecturerAudience, audienceMatches } from '../services/visibility.js';
import { generate, checkCollegeQuota, AiError } from '../services/aiClient.js';

// Lecturer learning material (notes, quizzes, revision sheets, study plans, assignments).
// Students only see published material targeted at their department/batch.
const router = express.Router();
router.use(authMiddleware);

const TYPES = ['notes', 'quiz', 'revision', 'study_plan', 'assignment'];

const clean = (body = {}, req) => {
  const f = {};
  if (typeof body.title !== 'string' || !body.title.trim() || body.title.length > 200) return { error: 'Title is required (max 200 characters)' };
  f.title = body.title.trim();
  f.type = TYPES.includes(body.type) ? body.type : 'notes';
  f.topic = typeof body.topic === 'string' ? body.topic.slice(0, 100) : '';
  if (typeof body.content !== 'string' || body.content.length > 200000) return { error: 'Content is required (max 200k characters)' };
  f.content = body.content;
  if (body.dueAt) {
    const d = new Date(body.dueAt);
    if (isNaN(d)) return { error: 'Invalid due date' };
    f.dueAt = d;
  } else f.dueAt = null;
  return { fields: f };
};

const collegeOnly = (req, res, next) => {
  if (!req.user.collegeId) return res.status(403).json({ error: 'College members only' });
  next();
};

// Student / staff list
router.get('/', authorize('materials:read'), collegeOnly, async (req, res) => {
  try {
    const staff = ['lecturer', 'college_admin'].includes(req.user.role);
    if (staff && req.query.mine === 'true') {
      const mine = await Material.find({ collegeId: req.user.collegeId, createdBy: req.user._id }).sort({ updatedAt: -1 }).lean();
      return res.json(mine);
    }
    const published = await Material.find({ collegeId: req.user.collegeId, status: 'published' })
      .populate('createdBy', 'name').sort({ publishedAt: -1 }).limit(300).lean();
    res.json(staff ? published : published.filter((m) => audienceMatches(m.audience, req.user)));
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

const loadOwn = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ error: 'Invalid id' });
    return null;
  }
  const m = await Material.findOne({ _id: req.params.id, collegeId: req.user.collegeId, createdBy: req.user._id });
  if (!m) {
    res.status(404).json({ error: 'Material not found' });
    return null;
  }
  return m;
};

router.get('/:id', authorize('materials:read'), collegeOnly, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const m = await Material.findOne({ _id: req.params.id, collegeId: req.user.collegeId }).populate('createdBy', 'name').lean();
    const isOwner = m && String(m.createdBy?._id) === req.user.id;
    const visible = m && (isOwner || req.user.role === 'college_admin' || (m.status === 'published' && audienceMatches(m.audience, req.user)));
    if (!visible) return res.status(404).json({ error: 'Material not found' });
    res.json(m);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/', authorize('materials:create'), collegeOnly, async (req, res) => {
  try {
    const { fields, error } = clean(req.body, req);
    if (error) return res.status(400).json({ error });
    const m = await Material.create({ ...fields, collegeId: req.user.collegeId, createdBy: req.user._id, status: 'draft' });
    audit(req, 'material.create', { targetType: 'material', targetId: m._id });
    res.status(201).json(m);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// AI draft (never published automatically)
router.post('/generate', authorize('materials:generate'), collegeOnly, requireFeature('lecturerGeneration'), generationLimiter, async (req, res) => {
  try {
    const { topic, type = 'notes', instructions = '' } = req.body || {};
    if (typeof topic !== 'string' || !topic.trim() || topic.length > 150) return res.status(400).json({ error: 'topic is required' });
    const kind = TYPES.includes(type) ? type : 'notes';
    await checkCollegeQuota(req.college);
    const describe = {
      notes: 'clear lecture notes with explanations, worked examples and code snippets',
      quiz: 'a 10-question multiple-choice quiz with an answer key and short explanations at the end',
      revision: 'a concise one-page revision sheet with key points, formulas, complexities and common mistakes',
      study_plan: 'a week-by-week study plan with daily goals and practice suggestions',
      assignment: 'a lab assignment with tasks, expected deliverables and an evaluation rubric'
    }[kind];
    const prompt = `Write ${describe} for college computer-science students on the topic: "${topic.trim()}".
Lecturer instructions: ${String(instructions).slice(0, 2000) || 'none'}
Use Markdown with headings. Be accurate; this will be reviewed by a lecturer before students see it.`;
    const { text } = await generate({ prompt, feature: 'material_generation', user: req.user, college: req.college });
    if (!text.trim()) return res.status(502).json({ error: 'AI returned an empty response' });
    const m = await Material.create({
      title: `${topic.trim()} — ${kind.replace('_', ' ')}`.slice(0, 200),
      type: kind,
      topic: topic.trim(),
      content: text,
      aiGenerated: true,
      status: 'draft',
      collegeId: req.user.collegeId,
      createdBy: req.user._id
    });
    audit(req, 'material.generate', { targetType: 'material', targetId: m._id });
    res.status(201).json(m);
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message });
    res.status(500).json({ error: 'Generation failed' });
  }
});

router.put('/:id', authorize('materials:create'), collegeOnly, async (req, res) => {
  try {
    const m = await loadOwn(req, res);
    if (!m) return;
    const { fields, error } = clean(req.body, req);
    if (error) return res.status(400).json({ error });
    Object.assign(m, fields, { updatedAt: new Date() });
    if (m.status === 'approved') m.status = 'draft';
    await m.save();
    res.json(m);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/approve', authorize('materials:publish'), collegeOnly, async (req, res) => {
  try {
    const m = await loadOwn(req, res);
    if (!m) return;
    if (m.status !== 'draft') return res.status(400).json({ error: 'Only drafts can be approved' });
    m.status = 'approved';
    await m.save();
    audit(req, 'material.approve', { targetType: 'material', targetId: m._id });
    res.json(m);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/publish', authorize('materials:publish'), collegeOnly, async (req, res) => {
  try {
    const m = await loadOwn(req, res);
    if (!m) return;
    if (!['approved', 'published'].includes(m.status)) return res.status(400).json({ error: 'Approve the material before publishing it' });
    const { audience, error } = cleanAudience(req.body?.audience, req.college);
    if (error) return res.status(400).json({ error });
    const scopeErr = validateLecturerAudience(req.user, audience);
    if (scopeErr) return res.status(403).json({ error: scopeErr });
    m.audience = audience;
    m.status = 'published';
    m.publishedAt = new Date();
    await m.save();
    audit(req, 'material.publish', { targetType: 'material', targetId: m._id, meta: { audience } });
    res.json(m);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/unpublish', authorize('materials:publish'), collegeOnly, async (req, res) => {
  try {
    const m = await loadOwn(req, res);
    if (!m) return;
    m.status = 'approved';
    await m.save();
    res.json(m);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', authorize('materials:create'), collegeOnly, async (req, res) => {
  try {
    const m = await loadOwn(req, res);
    if (!m) return;
    await m.deleteOne();
    audit(req, 'material.delete', { targetType: 'material', targetId: m._id });
    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
