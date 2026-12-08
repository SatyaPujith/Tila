import express from 'express';
import StudentProgress from '../models/StudentProgress.js';
import Submission from '../models/Submission.js';
import Question from '../models/Question.js';
import Assessment from '../models/Assessment.js';
import AssessmentAttempt from '../models/AssessmentAttempt.js';
import LeaderboardEvent from '../models/LeaderboardEvent.js';
import Material from '../models/Material.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize } from '../middleware/permissions.js';
import { audienceMatches, globalPublishedFilter } from '../services/visibility.js';
import { TOPICS } from '../models/Question.js';
import Bookmark from '../models/Bookmark.js';
import { cached } from '../services/cache.js';
import { resultsVisible } from '../services/assessmentService.js';

const router = express.Router();
router.use(authMiddleware, authorize('practice:use'));

// Topic-wise solved counts vs available global questions
const topicBreakdown = async (studentId) => {
  const [solved, available] = await Promise.all([
    StudentProgress.aggregate([
      { $match: { studentId, status: 'solved' } },
      { $group: { _id: '$topic', solved: { $sum: 1 } } }
    ]),
    cached('q:availableByTopic', 5 * 60_000, () => Question.aggregate([{ $match: globalPublishedFilter() }, { $group: { _id: '$topic', total: { $sum: 1 } } }]))
  ]);
  const s = new Map(solved.map((x) => [x._id, x.solved]));
  const a = new Map(available.map((x) => [x._id, x.total]));
  const topics = [...new Set([...TOPICS, ...s.keys()])];
  return topics.map((t) => ({ topic: t, solved: s.get(t) || 0, total: a.get(t) || 0 }));
};

router.get('/dashboard', async (req, res) => {
  try {
    const studentId = req.user._id;
    const now = new Date();
    const collegeId = req.user.collegeId;
    // Every independent query runs in parallel: one database round trip of latency instead of six.
    const [solvedCount, attemptedCount, byDifficulty, recent, points, topics, solvedIds, assessmentList, mats] = await Promise.all([
      StudentProgress.countDocuments({ studentId, status: 'solved' }),
      StudentProgress.countDocuments({ studentId }),
      StudentProgress.aggregate([{ $match: { studentId, status: 'solved' } }, { $group: { _id: '$difficulty', count: { $sum: 1 } } }]),
      Submission.find({ studentId }).sort({ createdAt: -1 }).limit(8).populate('questionId', 'title difficulty topic').select('questionId verdict language createdAt assessmentId').lean(),
      LeaderboardEvent.aggregate([{ $match: { studentId } }, { $group: { _id: null, points: { $sum: '$points' } } }]),
      topicBreakdown(studentId),
      StudentProgress.find({ studentId, status: 'solved' }).distinct('questionId'),
      collegeId ? Assessment.find({ collegeId, status: { $ne: 'draft' }, endAt: { $gt: now } }).sort({ startAt: 1 }).limit(50).lean() : [],
      collegeId ? Material.find({ collegeId, status: 'published' }).sort({ publishedAt: -1 }).limit(30).select('title type topic audience publishedAt dueAt').lean() : []
    ]);

    const upcoming = assessmentList.filter((a) => audienceMatches(a.audience, req.user)).slice(0, 5).map((a) => ({
      id: a._id, title: a.title, startAt: a.startAt, endAt: a.endAt, durationMinutes: a.durationMinutes,
      phase: Assessment.prototype.phase.call(a, now)
    }));
    const materials = mats.filter((m) => audienceMatches(m.audience, req.user)).slice(0, 5);

    // Recommendation: weakest topic that still has unsolved global questions.
    const candidates = topics.filter((t) => t.total > t.solved).sort((a, b) => (a.solved / (a.total || 1)) - (b.solved / (b.total || 1)));
    const recommendations = candidates.length
      ? await Question.find({ ...globalPublishedFilter(), topic: candidates[0].topic, _id: { $nin: solvedIds } })
        .sort({ difficulty: 1 }).limit(3).select('title topic difficulty').lean()
      : [];

    res.json({
      solvedCount,
      attemptedCount,
      byDifficulty: Object.fromEntries(byDifficulty.map((d) => [d._id, d.count])),
      points: points[0]?.points || 0,
      recentSubmissions: recent,
      upcomingAssessments: upcoming,
      newMaterials: materials,
      recommendations: recommendations.map((q) => ({ id: q._id, title: q.title, topic: q.topic, difficulty: q.difficulty })),
      topics
    });
  } catch (error) {
    console.error('Dashboard error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/progress', async (req, res) => {
  try {
    const studentId = req.user._id;
    const [topics, solved, attempts, bookmarks, assessmentResults] = await Promise.all([
      topicBreakdown(studentId),
      StudentProgress.find({ studentId }).populate('questionId', 'title topic difficulty tenantId').sort({ lastAttemptAt: -1 }).limit(500).lean(),
      Submission.countDocuments({ studentId }),
      Bookmark.find({ studentId }).populate('questionId', 'title topic difficulty').lean(),
      AssessmentAttempt.find({ studentId, evaluationStatus: 'done' }).populate('assessmentId', 'title resultPolicy resultsReleased endAt').sort({ submittedAt: -1 }).limit(50).lean()
    ]);
    res.json({
      topics,
      questions: solved.filter((p) => p.questionId).map((p) => ({
        questionId: p.questionId._id, title: p.questionId.title, topic: p.questionId.topic, difficulty: p.questionId.difficulty,
        scope: p.questionId.tenantId ? 'college' : 'global', status: p.status, attempts: p.attempts, bestLanguage: p.bestLanguage,
        acceptedAt: p.acceptedAt, lastAttemptAt: p.lastAttemptAt
      })),
      totalSubmissions: attempts,
      bookmarks: bookmarks.filter((b) => b.questionId).map((b) => ({ questionId: b.questionId._id, title: b.questionId.title, topic: b.questionId.topic, difficulty: b.questionId.difficulty })),
      assessments: assessmentResults.filter((a) => a.assessmentId && resultsVisible(a.assessmentId)).map((a) => ({
        assessmentId: a.assessmentId._id, title: a.assessmentId.title, attemptNo: a.attemptNo, score: a.score, maxScore: a.maxScore, submittedAt: a.submittedAt
      }))
    });
  } catch (error) {
    console.error('Progress error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
