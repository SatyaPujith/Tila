import express from 'express';
import mongoose from 'mongoose';
import College from '../models/College.js';
import User from '../models/User.js';
import AiUsageLog from '../models/AiUsageLog.js';
import AuditLog from '../models/AuditLog.js';
import Question from '../models/Question.js';
import Assessment from '../models/Assessment.js';
import Submission from '../models/Submission.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize } from '../middleware/permissions.js';
import { audit } from '../utils/audit.js';
import { createCollegeAccount, createInvitation, inviteUrl, AccountError } from '../services/accounts.js';

// Super Admin / platform owner console.
const router = express.Router();
router.use(authMiddleware, authorize('platform:colleges:manage'));

const FEATURE_KEYS = ['aiTutor', 'lecturerGeneration', 'assessments', 'voice', 'analytics', 'community'];
const STATUSES = ['pending', 'active', 'suspended', 'expired'];

const cleanList = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))].slice(0, 200) : undefined);

// Validates and normalises college fields. Returns { fields, error }.
const collegeFields = (body, partial) => {
  const f = {};
  const b = body || {};
  if (b.name !== undefined || !partial) {
    if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 150) return { error: 'College name is required (max 150 characters)' };
    f.name = b.name.trim();
  }
  if (b.code !== undefined || !partial) {
    if (typeof b.code !== 'string' || !/^[A-Za-z0-9_-]{2,20}$/.test(b.code.trim())) return { error: 'College code must be 2-20 letters, digits, - or _' };
    f.code = b.code.trim().toUpperCase();
  }
  if (b.contactEmail !== undefined) f.contactEmail = String(b.contactEmail).trim().slice(0, 254);
  if (b.allowedEmailDomains !== undefined) f.allowedEmailDomains = cleanList(b.allowedEmailDomains) || [];
  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status)) return { error: 'Invalid status' };
    f.status = b.status;
  }
  for (const key of ['studentCapacity', 'lecturerCapacity', 'aiMonthlyRequestBudget']) {
    if (b[key] !== undefined) {
      const n = Number(b[key]);
      if (!Number.isInteger(n) || n < 0 || n > 1_000_000) return { error: `${key} must be a whole number >= 0` };
      f[key] = n;
    }
  }
  if (b.validUntil !== undefined) {
    if (b.validUntil === null || b.validUntil === '') f.validUntil = null;
    else {
      const d = new Date(b.validUntil);
      if (isNaN(d)) return { error: 'Invalid validUntil date' };
      f.validUntil = d;
    }
  }
  if (b.features && typeof b.features === 'object') {
    for (const key of FEATURE_KEYS) {
      if (typeof b.features[key] === 'boolean') f[`features.${key}`] = b.features[key];
    }
  }
  if (b.departments !== undefined) f.departments = cleanList(b.departments) || [];
  if (b.batches !== undefined) f.batches = cleanList(b.batches) || [];
  return { fields: f };
};

const startOfMonth = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
};

// Platform overview numbers
router.get('/overview', async (req, res) => {
  try {
    const [colleges, activeColleges, users, globalQuestions, assessments, submissions, aiThisMonth] = await Promise.all([
      College.countDocuments(),
      College.countDocuments({ status: 'active' }),
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      Question.countDocuments({ tenantId: null, status: 'published' }),
      Assessment.countDocuments({ status: { $ne: 'draft' } }),
      Submission.countDocuments(),
      AiUsageLog.countDocuments({ createdAt: { $gte: startOfMonth() } })
    ]);
    res.json({
      colleges,
      activeColleges,
      usersByRole: Object.fromEntries(users.map((u) => [u._id || 'student', u.count])),
      globalQuestions,
      assessments,
      submissions,
      aiRequestsThisMonth: aiThisMonth
    });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// List colleges with capacity and this month's AI usage
router.get('/colleges', async (req, res) => {
  try {
    const colleges = await College.find().sort({ createdAt: -1 }).lean();
    const usage = await AiUsageLog.aggregate([
      { $match: { createdAt: { $gte: startOfMonth() }, collegeId: { $ne: null } } },
      { $group: { _id: '$collegeId', requests: { $sum: 1 }, tokens: { $sum: { $add: ['$inputTokens', '$outputTokens'] } } } }
    ]);
    const usageMap = new Map(usage.map((u) => [String(u._id), u]));
    res.json(colleges.map((c) => ({
      ...c,
      aiUsageThisMonth: usageMap.get(String(c._id))?.requests || 0,
      aiTokensThisMonth: usageMap.get(String(c._id))?.tokens || 0,
      studentsRemaining: Math.max(0, c.studentCapacity - c.studentCount),
      lecturersRemaining: Math.max(0, c.lecturerCapacity - c.lecturerCount)
    })));
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/colleges/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const college = await College.findById(req.params.id).lean();
    if (!college) return res.status(404).json({ error: 'College not found' });
    const admins = await User.find({ collegeId: college._id, role: 'college_admin' }).select('name email status createdAt').lean();
    res.json({ ...college, admins });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Create college
router.post('/colleges', async (req, res) => {
  try {
    const { fields, error } = collegeFields(req.body, false);
    if (error) return res.status(400).json({ error });
    const doc = { createdBy: req.user._id };
    for (const [k, v] of Object.entries(fields)) {
      if (k.startsWith('features.')) {
        doc.features = doc.features || {};
        doc.features[k.slice(9)] = v;
      } else doc[k] = v;
    }
    const college = await College.create(doc);
    audit(req, 'college.create', { targetType: 'college', targetId: college._id, collegeId: college._id, meta: { name: college.name, code: college.code } });
    res.status(201).json(college);
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'A college with this code already exists' });
    console.error('Create college error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Edit / activate / suspend / renew
router.patch('/colleges/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const { fields, error } = collegeFields(req.body, true);
    if (error) return res.status(400).json({ error });

    const existing = await College.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'College not found' });
    if (fields.studentCapacity !== undefined && fields.studentCapacity < existing.studentCount) {
      return res.status(400).json({ error: `Student capacity can't be below the ${existing.studentCount} active students` });
    }
    if (fields.lecturerCapacity !== undefined && fields.lecturerCapacity < existing.lecturerCount) {
      return res.status(400).json({ error: `Lecturer capacity can't be below the ${existing.lecturerCount} active lecturers` });
    }

    const college = await College.findByIdAndUpdate(
      req.params.id,
      { $set: { ...fields, updatedAt: new Date() } },
      { new: true, runValidators: true }
    );
    audit(req, fields.status && fields.status !== existing.status ? `college.status.${fields.status}` : 'college.update', {
      targetType: 'college', targetId: college._id, collegeId: college._id, meta: { changed: Object.keys(fields) }
    });
    res.json(college);
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'A college with this code already exists' });
    res.status(500).json({ error: 'Server error' });
  }
});

// Create a college admin directly (returns a one-time temporary password) ...
router.post('/colleges/:id/admins', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const college = await College.findById(req.params.id);
    if (!college) return res.status(404).json({ error: 'College not found' });
    const { user, tempPassword } = await createCollegeAccount({ college, role: 'college_admin', name: req.body?.name, email: req.body?.email });
    audit(req, 'user.create', { targetType: 'user', targetId: user._id, collegeId: college._id, meta: { role: 'college_admin', email: user.email } });
    res.status(201).json({ user: { id: user._id, name: user.name, email: user.email, role: user.role }, tempPassword });
  } catch (error) {
    if (error instanceof AccountError) return res.status(error.status).json({ error: error.message });
    res.status(500).json({ error: 'Server error' });
  }
});

// ... or send an invitation link
router.post('/colleges/:id/admin-invitations', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const college = await College.findById(req.params.id);
    if (!college) return res.status(404).json({ error: 'College not found' });
    const { invite, token } = await createInvitation({
      college, role: 'college_admin', createdBy: req.user._id, email: req.body?.email || '', maxUses: 1, expiresInDays: req.body?.expiresInDays || 7
    });
    audit(req, 'invitation.create', { targetType: 'invitation', targetId: invite._id, collegeId: college._id, meta: { role: 'college_admin' } });
    res.status(201).json({ id: invite._id, token, url: inviteUrl(token), expiresAt: invite.expiresAt });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Users across colleges (search)
router.get('/users', async (req, res) => {
  try {
    const filter = {};
    if (req.query.collegeId && mongoose.isValidObjectId(req.query.collegeId)) filter.collegeId = req.query.collegeId;
    if (req.query.role) filter.role = String(req.query.role);
    if (req.query.search) {
      const s = String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100);
      filter.$or = [{ name: new RegExp(s, 'i') }, { email: new RegExp(s, 'i') }];
    }
    const users = await User.find(filter)
      .select('name email role collegeId status department batch createdAt lastLoginDate')
      .populate('collegeId', 'name code')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// AI usage by college / feature for the current month
router.get('/usage', async (req, res) => {
  try {
    const since = startOfMonth();
    const [byCollege, byFeature, errors] = await Promise.all([
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: since } } },
        { $group: { _id: '$collegeId', requests: { $sum: 1 }, inputTokens: { $sum: '$inputTokens' }, outputTokens: { $sum: '$outputTokens' } } },
        { $lookup: { from: 'colleges', localField: '_id', foreignField: '_id', as: 'college' } },
        { $project: { requests: 1, inputTokens: 1, outputTokens: 1, college: { $arrayElemAt: ['$college.name', 0] } } },
        { $sort: { requests: -1 } }
      ]),
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: since } } },
        { $group: { _id: '$feature', requests: { $sum: 1 }, avgLatencyMs: { $avg: '$latencyMs' } } },
        { $sort: { requests: -1 } }
      ]),
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: since }, status: { $ne: 'ok' } } },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ])
    ]);
    res.json({ since, byCollege, byFeature, errors });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Audit log
router.get('/audit', async (req, res) => {
  try {
    const filter = {};
    if (req.query.collegeId && mongoose.isValidObjectId(req.query.collegeId)) filter.collegeId = req.query.collegeId;
    const logs = await AuditLog.find(filter)
      .populate('actorId', 'name email')
      .sort({ createdAt: -1 })
      .limit(Math.min(Number(req.query.limit) || 100, 500))
      .lean();
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
