import express from 'express';
import mongoose from 'mongoose';
import LeaderboardEvent from '../models/LeaderboardEvent.js';
import Assessment from '../models/Assessment.js';
import AssessmentAttempt from '../models/AssessmentAttempt.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize } from '../middleware/permissions.js';
import { resultsVisible, isEligible } from '../services/assessmentService.js';
import { cached } from '../services/cache.js';
import User from '../models/User.js';
import College from '../models/College.js';
import StudentProgress from '../models/StudentProgress.js';
import { audit } from '../utils/audit.js';

const router = express.Router();
router.use(authMiddleware, authorize('leaderboard:read'));

const LIMIT = 100;

const rankPipeline = (match, { optInOnly }) => [
  { $match: match },
  { $group: { _id: '$studentId', points: { $sum: '$points' }, solved: { $sum: { $cond: [{ $eq: ['$source', 'practice'] }, 1, 0] } } } },
  { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
  { $unwind: '$u' },
  { $match: { 'u.status': 'active', ...(optInOnly && { 'u.leaderboardOptIn': { $ne: false } }) } },
  { $lookup: { from: 'colleges', localField: 'u.collegeId', foreignField: '_id', as: 'c' } },
  { $sort: { points: -1, solved: -1, _id: 1 } },
  { $limit: LIMIT },
  {
    $project: {
      _id: 0, studentId: '$_id', name: '$u.name', points: 1, solved: 1,
      department: '$u.department', batch: '$u.batch', college: { $arrayElemAt: ['$c.code', 0] }
    }
  }
];

const withRanks = (rows, me) => rows.map((r, i) => ({ rank: i + 1, ...r, isMe: String(r.studentId) === me }));

// Global: only points from the shared TILA bank, only opted-in students.
// Private college questions and assessments never count here.
router.get('/global', async (req, res) => {
  try {
    // Snapshot shared by everyone; dropped as soon as any points or users change.
    const rows = await cached('lb:global', 60_000,
      () => LeaderboardEvent.aggregate(rankPipeline({ scope: 'global', source: 'practice' }, { optInOnly: true })));
    res.json(withRanks(rows, req.user.id));
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// College: everything earned by members of the caller's own college.
router.get('/college', async (req, res) => {
  try {
    const collegeId = req.user.role === 'super_admin' && mongoose.isValidObjectId(req.query.collegeId) ? req.query.collegeId : req.user.collegeId;
    if (!collegeId) return res.json([]);
    const match = { collegeId: new mongoose.Types.ObjectId(String(collegeId)) };
    if (req.query.source === 'practice' || req.query.source === 'assessment') match.source = req.query.source;
    const rows = await cached(`lb:college:${collegeId}:${match.source || 'all'}`, 60_000,
      () => LeaderboardEvent.aggregate(rankPipeline(match, { optInOnly: false })));
    const { department, batch } = req.query;
    const filtered = rows.filter((r) => (!department || r.department === department) && (!batch || r.batch === batch));
    res.json(withRanks(filtered, req.user.id));
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Full college leaderboard for spreadsheet export (lecturers, college admins, super admin).
// Includes every active student, even those with zero points.
router.get('/college/export', async (req, res) => {
  try {
    const staff = ['lecturer', 'college_admin', 'super_admin'].includes(req.user.role);
    if (!staff) return res.status(403).json({ error: 'Only lecturers and administrators can export the leaderboard' });
    const collegeId = req.user.role === 'super_admin' ? req.query.collegeId : req.user.collegeId;
    if (!mongoose.isValidObjectId(collegeId)) return res.status(400).json({ error: 'collegeId is required' });
    const cid = new mongoose.Types.ObjectId(String(collegeId));

    const filter = { collegeId: cid, role: 'student', status: { $ne: 'disabled' } };
    if (req.query.department) filter.department = String(req.query.department);
    if (req.query.batch) filter.batch = String(req.query.batch);

    const [college, students, events, solved, attempts] = await Promise.all([
      College.findById(cid).select('name code').lean(),
      User.find(filter).select('name email rollNumber department batch').lean(),
      LeaderboardEvent.aggregate([
        { $match: { collegeId: cid } },
        { $group: { _id: { s: '$studentId', src: '$source' }, points: { $sum: '$points' } } }
      ]),
      StudentProgress.aggregate([
        { $match: { collegeId: cid, status: 'solved' } },
        { $group: { _id: { s: '$studentId', d: '$difficulty' }, n: { $sum: 1 } } }
      ]),
      AssessmentAttempt.aggregate([
        { $match: { collegeId: cid, evaluationStatus: 'done' } },
        { $group: { _id: '$studentId', taken: { $addToSet: '$assessmentId' }, pct: { $avg: { $cond: [{ $gt: ['$maxScore', 0] }, { $divide: ['$score', '$maxScore'] }, 0] } } } }
      ])
    ]);

    const pts = new Map();
    events.forEach((e) => {
      const k = String(e._id.s);
      const row = pts.get(k) || { practice: 0, assessment: 0 };
      row[e._id.src] = e.points;
      pts.set(k, row);
    });
    const sol = new Map();
    solved.forEach((x) => {
      const k = String(x._id.s);
      const row = sol.get(k) || { Easy: 0, Medium: 0, Hard: 0 };
      row[x._id.d] = (row[x._id.d] || 0) + x.n;
      sol.set(k, row);
    });
    const att = new Map(attempts.map((a) => [String(a._id), a]));

    const rows = students.map((s) => {
      const k = String(s._id);
      const p = pts.get(k) || { practice: 0, assessment: 0 };
      const d = sol.get(k) || { Easy: 0, Medium: 0, Hard: 0 };
      const a = att.get(k);
      return {
        name: s.name,
        email: s.email,
        rollNumber: s.rollNumber || '',
        department: s.department || '',
        batch: s.batch || '',
        points: Math.round((p.practice + p.assessment) * 100) / 100,
        practicePoints: p.practice,
        assessmentPoints: Math.round(p.assessment * 100) / 100,
        solvedEasy: d.Easy,
        solvedMedium: d.Medium,
        solvedHard: d.Hard,
        solvedTotal: d.Easy + d.Medium + d.Hard,
        assessmentsTaken: a ? a.taken.length : 0,
        averageAssessmentPercent: a ? Math.round(a.pct * 1000) / 10 : null
      };
    }).sort((x, y) => y.points - x.points || y.solvedTotal - x.solvedTotal || x.name.localeCompare(y.name));
    rows.forEach((r, i) => { r.rank = i + 1; });

    audit(req, 'leaderboard.export', { collegeId: cid, meta: { rows: rows.length, department: req.query.department || '', batch: req.query.batch || '' } });
    res.json({ college, generatedAt: new Date(), rows });
  } catch (error) {
    console.error('Leaderboard export error:', error.message);
    res.status(500).json({ error: 'Export failed' });
  }
});

// One assessment, best attempt per student. Students see it only once results are visible.
router.get('/assessment/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const assessment = await Assessment.findById(req.params.id);
    if (!assessment) return res.status(404).json({ error: 'Assessment not found' });
    const sameCollege = String(assessment.collegeId) === String(req.user.collegeId);
    const staff = req.user.role === 'super_admin' || (sameCollege && ['lecturer', 'college_admin'].includes(req.user.role));
    if (!staff) {
      if (!isEligible(assessment, req.user)) return res.status(404).json({ error: 'Assessment not found' });
      if (!resultsVisible(assessment)) return res.status(403).json({ error: 'Results are not released yet' });
    }
    const rows = await AssessmentAttempt.aggregate([
      { $match: { assessmentId: assessment._id, evaluationStatus: 'done' } },
      { $sort: { score: -1, submittedAt: 1 } },
      { $group: { _id: '$studentId', score: { $first: '$score' }, maxScore: { $first: '$maxScore' }, submittedAt: { $first: '$submittedAt' } } },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
      { $unwind: '$u' },
      { $sort: { score: -1, submittedAt: 1 } },
      { $limit: 200 },
      { $project: { _id: 0, studentId: '$_id', name: '$u.name', department: '$u.department', batch: '$u.batch', score: 1, maxScore: 1, submittedAt: 1 } }
    ]);
    res.json({ title: assessment.title, rows: withRanks(rows, req.user.id) });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
