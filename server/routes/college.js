import express from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import College from '../models/College.js';
import User from '../models/User.js';
import Invitation from '../models/Invitation.js';
import Assessment from '../models/Assessment.js';
import AssessmentAttempt from '../models/AssessmentAttempt.js';
import Question from '../models/Question.js';
import StudentProgress from '../models/StudentProgress.js';
import AiUsageLog from '../models/AiUsageLog.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize, requireCollege } from '../middleware/permissions.js';
import { audit } from '../utils/audit.js';
import { reserveSeat, releaseSeat } from '../services/capacity.js';
import { createCollegeAccount, createInvitation, inviteUrl, parseCsv, generateTempPassword, AccountError } from '../services/accounts.js';
import { BCRYPT_ROUNDS } from './auth.js';

// College Admin workspace. Every query is scoped to req.tenantId, which comes from
// the authenticated user (or ?collegeId= for super admins), never from the body.
const router = express.Router();
router.use(authMiddleware, authorize('college:users:manage'), requireCollege);

const MAX_IMPORT_ROWS = 2000;
const MANAGEABLE_ROLES = ['lecturer', 'student'];

const loadCollege = async (req, res) => {
  const college = await College.findById(req.tenantId);
  if (!college) {
    res.status(404).json({ error: 'College not found' });
    return null;
  }
  return college;
};

const cleanList = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))].slice(0, 200) : null);

const publicUser = (u) => ({
  id: u._id,
  name: u.name,
  email: u.email,
  role: u.role,
  status: u.status,
  department: u.department,
  batch: u.batch,
  rollNumber: u.rollNumber,
  assignedDepartments: u.assignedDepartments,
  assignedBatches: u.assignedBatches,
  mustChangePassword: u.mustChangePassword,
  lastLoginDate: u.lastLoginDate,
  createdAt: u.createdAt
});

// --- Profile & academic structure ---

router.get('/profile', async (req, res) => {
  try {
    const college = await loadCollege(req, res);
    if (!college) return;
    res.json(college);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// College admins can edit contact details and academic structure, not capacity,
// status or entitlements (those belong to the platform owner).
router.patch('/profile', async (req, res) => {
  try {
    const update = {};
    const b = req.body || {};
    if (b.contactEmail !== undefined) update.contactEmail = String(b.contactEmail).trim().slice(0, 254);
    if (b.departments !== undefined) {
      const list = cleanList(b.departments);
      if (!list) return res.status(400).json({ error: 'departments must be a list' });
      update.departments = list;
    }
    if (b.batches !== undefined) {
      const list = cleanList(b.batches);
      if (!list) return res.status(400).json({ error: 'batches must be a list' });
      update.batches = list;
    }
    const college = await College.findByIdAndUpdate(req.tenantId, { $set: { ...update, updatedAt: new Date() } }, { new: true });
    if (!college) return res.status(404).json({ error: 'College not found' });
    audit(req, 'college.profile.update', { targetType: 'college', targetId: college._id, collegeId: college._id, meta: { changed: Object.keys(update) } });
    res.json(college);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// --- Users ---

router.get('/users', async (req, res) => {
  try {
    const filter = { collegeId: req.tenantId };
    if (req.query.role && ['college_admin', ...MANAGEABLE_ROLES].includes(req.query.role)) filter.role = req.query.role;
    if (req.query.status && ['active', 'disabled'].includes(req.query.status)) filter.status = req.query.status;
    if (req.query.department) filter.department = String(req.query.department);
    if (req.query.batch) filter.batch = String(req.query.batch);
    if (req.query.search) {
      const s = String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100);
      filter.$or = [{ name: new RegExp(s, 'i') }, { email: new RegExp(s, 'i') }, { rollNumber: new RegExp(s, 'i') }];
    }
    const users = await User.find(filter).sort({ role: 1, name: 1 }).limit(1000).lean();
    res.json(users.map(publicUser));
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

const createOne = (role) => async (req, res) => {
  try {
    const college = await loadCollege(req, res);
    if (!college) return;
    const b = req.body || {};
    const { user, tempPassword } = await createCollegeAccount({
      college,
      role,
      name: b.name,
      email: b.email,
      department: typeof b.department === 'string' ? b.department.trim() : '',
      batch: typeof b.batch === 'string' ? b.batch.trim() : '',
      rollNumber: typeof b.rollNumber === 'string' ? b.rollNumber.trim().slice(0, 50) : '',
      assignedDepartments: role === 'lecturer' ? cleanList(b.assignedDepartments) || [] : [],
      assignedBatches: role === 'lecturer' ? cleanList(b.assignedBatches) || [] : []
    });
    audit(req, 'user.create', { targetType: 'user', targetId: user._id, collegeId: college._id, meta: { role, email: user.email } });
    res.status(201).json({ user: publicUser(user), tempPassword });
  } catch (error) {
    if (error instanceof AccountError) return res.status(error.status).json({ error: error.message });
    console.error('Create user error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
};

router.post('/lecturers', createOne('lecturer'));
router.post('/students', createOne('student'));

// CSV import. Columns (header row required): name,email,department,batch,rollNumber
// dryRun=true validates everything and reports errors without creating accounts.
router.post('/students/import', async (req, res) => {
  try {
    const college = await loadCollege(req, res);
    if (!college) return;
    const { csv, dryRun } = req.body || {};
    if (typeof csv !== 'string' || !csv.trim()) return res.status(400).json({ error: 'csv text is required' });
    if (csv.length > 2_000_000) return res.status(413).json({ error: 'CSV is too large' });

    const rows = parseCsv(csv);
    if (rows.length < 2) return res.status(400).json({ error: 'CSV needs a header row and at least one student' });
    const header = rows[0].map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
    const col = (name) => header.indexOf(name);
    if (col('name') < 0 || col('email') < 0) return res.status(400).json({ error: 'CSV header must include name and email columns' });
    const dataRows = rows.slice(1);
    if (dataRows.length > MAX_IMPORT_ROWS) return res.status(400).json({ error: `At most ${MAX_IMPORT_ROWS} rows per import` });

    const seen = new Set();
    const parsed = dataRows.map((r, i) => {
      const get = (name) => (col(name) >= 0 ? (r[col(name)] || '').trim() : '');
      const entry = {
        row: i + 2,
        name: get('name'),
        email: get('email').toLowerCase(),
        department: get('department'),
        batch: get('batch'),
        rollNumber: get('rollnumber') || get('roll')
      };
      const errors = [];
      if (!entry.name) errors.push('missing name');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(entry.email)) errors.push('invalid email');
      if (seen.has(entry.email)) errors.push('duplicate email in file');
      seen.add(entry.email);
      if (entry.department && college.departments.length && !college.departments.includes(entry.department)) errors.push(`unknown department "${entry.department}"`);
      if (entry.batch && college.batches.length && !college.batches.includes(entry.batch)) errors.push(`unknown batch "${entry.batch}"`);
      return { ...entry, errors };
    });

    const existing = await User.find({ email: { $in: parsed.map((p) => p.email) } }).select('email').lean();
    const existingSet = new Set(existing.map((e) => e.email));
    parsed.forEach((p) => { if (existingSet.has(p.email)) p.errors.push('account already exists'); });

    const valid = parsed.filter((p) => !p.errors.length);
    const remaining = Math.max(0, college.studentCapacity - college.studentCount);
    const summary = {
      totalRows: parsed.length,
      valid: valid.length,
      invalid: parsed.length - valid.length,
      remainingCapacity: remaining,
      errors: parsed.filter((p) => p.errors.length).map((p) => ({ row: p.row, email: p.email, errors: p.errors }))
    };

    if (dryRun) return res.json({ dryRun: true, ...summary, preview: valid.slice(0, 20) });
    if (valid.length > remaining) {
      return res.status(409).json({ error: `Only ${remaining} student seats remain, but ${valid.length} valid rows were provided`, ...summary });
    }

    const created = [];
    const failed = [];
    for (const p of valid) {
      try {
        const { user, tempPassword } = await createCollegeAccount({ college, role: 'student', ...p });
        created.push({ name: user.name, email: user.email, department: user.department, batch: user.batch, tempPassword });
      } catch (error) {
        failed.push({ row: p.row, email: p.email, errors: [error.message] });
      }
    }
    audit(req, 'user.import', { collegeId: college._id, meta: { created: created.length, failed: failed.length } });
    res.status(201).json({ ...summary, created, failed });
  } catch (error) {
    console.error('Import error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Enable/disable, move department/batch, set lecturer scope.
router.patch('/users/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const user = await User.findOne({ _id: req.params.id, collegeId: req.tenantId });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!MANAGEABLE_ROLES.includes(user.role) && req.user.role !== 'super_admin') {
      return res.status(403).json({ error: 'College admins can only manage lecturers and students' });
    }
    const college = await loadCollege(req, res);
    if (!college) return;
    const b = req.body || {};
    const changed = [];

    if (b.status !== undefined && b.status !== user.status) {
      if (!['active', 'disabled'].includes(b.status)) return res.status(400).json({ error: 'Invalid status' });
      if (b.status === 'active') {
        if (!(await reserveSeat(college._id, user.role))) {
          return res.status(409).json({ error: `No ${user.role} seats remain. Ask the platform owner to raise capacity.` });
        }
      } else {
        await releaseSeat(college._id, user.role);
        user.tokenVersion = (user.tokenVersion || 0) + 1; // revoke sessions
      }
      user.status = b.status;
      changed.push('status');
    }
    if (b.department !== undefined) {
      if (b.department && college.departments.length && !college.departments.includes(b.department)) return res.status(400).json({ error: 'Unknown department' });
      user.department = String(b.department || '');
      changed.push('department');
    }
    if (b.batch !== undefined) {
      if (b.batch && college.batches.length && !college.batches.includes(b.batch)) return res.status(400).json({ error: 'Unknown batch' });
      user.batch = String(b.batch || '');
      changed.push('batch');
    }
    if (b.rollNumber !== undefined) { user.rollNumber = String(b.rollNumber || '').slice(0, 50); changed.push('rollNumber'); }
    if (user.role === 'lecturer') {
      if (b.assignedDepartments !== undefined) { user.assignedDepartments = cleanList(b.assignedDepartments) || []; changed.push('assignedDepartments'); }
      if (b.assignedBatches !== undefined) { user.assignedBatches = cleanList(b.assignedBatches) || []; changed.push('assignedBatches'); }
    }
    await user.save();
    audit(req, b.status === 'disabled' ? 'user.disable' : b.status === 'active' ? 'user.enable' : 'user.update', {
      targetType: 'user', targetId: user._id, collegeId: college._id, meta: { changed }
    });
    res.json(publicUser(user));
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/users/:id/reset-password', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const user = await User.findOne({ _id: req.params.id, collegeId: req.tenantId });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!MANAGEABLE_ROLES.includes(user.role) && req.user.role !== 'super_admin') {
      return res.status(403).json({ error: 'College admins can only manage lecturers and students' });
    }
    const tempPassword = generateTempPassword();
    user.password = await bcrypt.hash(tempPassword, BCRYPT_ROUNDS);
    user.mustChangePassword = true;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    audit(req, 'user.reset_password', { targetType: 'user', targetId: user._id });
    res.json({ tempPassword });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// --- Invitations ---

router.get('/invitations', async (req, res) => {
  try {
    const invites = await Invitation.find({ collegeId: req.tenantId }).select('-tokenHash').sort({ createdAt: -1 }).limit(200).lean();
    res.json(invites);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/invitations', async (req, res) => {
  try {
    const college = await loadCollege(req, res);
    if (!college) return;
    const b = req.body || {};
    if (!MANAGEABLE_ROLES.includes(b.role)) return res.status(400).json({ error: 'role must be lecturer or student' });
    if (b.department && college.departments.length && !college.departments.includes(b.department)) return res.status(400).json({ error: 'Unknown department' });
    if (b.batch && college.batches.length && !college.batches.includes(b.batch)) return res.status(400).json({ error: 'Unknown batch' });
    const { invite, token } = await createInvitation({
      college,
      role: b.role,
      createdBy: req.user._id,
      email: typeof b.email === 'string' ? b.email : '',
      department: b.department || '',
      batch: b.batch || '',
      maxUses: b.maxUses,
      expiresInDays: b.expiresInDays,
      label: typeof b.label === 'string' ? b.label.slice(0, 100) : ''
    });
    audit(req, 'invitation.create', { targetType: 'invitation', targetId: invite._id, meta: { role: b.role, maxUses: invite.maxUses } });
    res.status(201).json({ id: invite._id, token, url: inviteUrl(token), expiresAt: invite.expiresAt, maxUses: invite.maxUses });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/invitations/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const invite = await Invitation.findOneAndUpdate({ _id: req.params.id, collegeId: req.tenantId }, { $set: { revoked: true } }, { new: true });
    if (!invite) return res.status(404).json({ error: 'Invitation not found' });
    audit(req, 'invitation.revoke', { targetType: 'invitation', targetId: invite._id });
    res.json({ revoked: true });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// --- College analytics ---

router.get('/analytics', async (req, res) => {
  try {
    const collegeId = new mongoose.Types.ObjectId(req.tenantId);
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const [college, users, questions, assessments, attempts, solvedByDept, aiRequests] = await Promise.all([
      College.findById(collegeId).lean(),
      User.aggregate([{ $match: { collegeId } }, { $group: { _id: { role: '$role', status: '$status' }, count: { $sum: 1 } } }]),
      Question.aggregate([{ $match: { tenantId: collegeId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Assessment.countDocuments({ collegeId, status: { $ne: 'draft' } }),
      AssessmentAttempt.aggregate([
        { $match: { collegeId, status: { $ne: 'in_progress' } } },
        { $group: { _id: null, attempts: { $sum: 1 }, avgPct: { $avg: { $cond: [{ $gt: ['$maxScore', 0] }, { $divide: ['$score', '$maxScore'] }, 0] } } } }
      ]),
      StudentProgress.aggregate([
        { $match: { collegeId, status: 'solved' } },
        { $lookup: { from: 'users', localField: 'studentId', foreignField: '_id', as: 's' } },
        { $group: { _id: { $arrayElemAt: ['$s.department', 0] }, solved: { $sum: 1 }, students: { $addToSet: '$studentId' } } },
        { $project: { solved: 1, students: { $size: '$students' } } }
      ]),
      AiUsageLog.countDocuments({ collegeId, createdAt: { $gte: monthStart } })
    ]);
    res.json({
      capacity: {
        students: { used: college.studentCount, total: college.studentCapacity },
        lecturers: { used: college.lecturerCount, total: college.lecturerCapacity }
      },
      users,
      questions,
      assessments,
      attempts: attempts[0]?.attempts || 0,
      averageScorePercent: Math.round((attempts[0]?.avgPct || 0) * 100),
      solvedByDepartment: solvedByDept.map((d) => ({ department: d._id || 'Unassigned', solved: d.solved, students: d.students })),
      ai: { requestsThisMonth: aiRequests, monthlyBudget: college.aiMonthlyRequestBudget }
    });
  } catch (error) {
    console.error('College analytics error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
