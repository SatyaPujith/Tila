import Submission from '../models/Submission.js';
import StudentProgress from '../models/StudentProgress.js';
import LeaderboardEvent from '../models/LeaderboardEvent.js';

export const PRACTICE_POINTS = { Easy: 10, Medium: 30, Hard: 60 };

/**
 * Stores a practice submission, updates per-question progress, and awards
 * leaderboard points the first time a question is accepted. Idempotent for points:
 * the unique index on LeaderboardEvent (studentId, source, refId) blocks repeats.
 */
export const recordPracticeSubmission = async ({ user, question, language, code, run }) => {
  const accepted = run.verdict === 'accepted';
  const submission = await Submission.create({
    studentId: user._id,
    collegeId: user.collegeId || null,
    questionId: question._id,
    language,
    code,
    verdict: run.verdict,
    passed: run.passed,
    total: run.total,
    runtimeMs: run.runtimeMs,
    memoryKb: run.memoryKb,
    evaluationMode: run.mode
  });

  const now = new Date();
  const previous = await StudentProgress.findOneAndUpdate(
    { studentId: user._id, questionId: question._id },
    {
      $inc: { attempts: 1 },
      $set: { lastAttemptAt: now, topic: question.topic, difficulty: question.difficulty, collegeId: user.collegeId || null },
      $setOnInsert: { status: 'attempted' }
    },
    { upsert: true, new: false }
  );
  const firstAccept = accepted && previous?.status !== 'solved';

  if (accepted) {
    await StudentProgress.updateOne(
      { studentId: user._id, questionId: question._id },
      {
        $set: {
          status: 'solved',
          bestLanguage: language,
          ...(run.runtimeMs != null && { bestRuntime: run.runtimeMs }),
          ...(firstAccept && { acceptedAt: now })
        }
      }
    );
  }

  let pointsAwarded = 0;
  if (accepted) {
    try {
      await LeaderboardEvent.create({
        studentId: user._id,
        collegeId: user.collegeId || null,
        source: 'practice',
        scope: question.tenantId ? 'college' : 'global',
        refId: question._id,
        points: PRACTICE_POINTS[question.difficulty] || 10
      });
      pointsAwarded = PRACTICE_POINTS[question.difficulty] || 10;
    } catch (error) {
      if (error.code !== 11000) throw error; // duplicate = already awarded
    }
  }

  return { submission, firstAccept, pointsAwarded };
};
