import Assessment from '../models/Assessment.js';
import AssessmentAttempt from '../models/AssessmentAttempt.js';
import Submission from '../models/Submission.js';
import LeaderboardEvent from '../models/LeaderboardEvent.js';
import { audienceMatches } from './visibility.js';
import { getTests } from './questionService.js';
import { runTests } from './codeRunner.js';

// Saves that arrive up to this long after expiry are still accepted (network latency).
export const GRACE_MS = 15_000;

export class AssessmentError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const PROCTORING_DEFAULTS = {
  requireFullscreen: true, blockMultipleScreens: true, disableCopyPaste: true, detectAiExtensions: true, maxViolations: 5
};
export const proctoringOf = (assessment) => ({ ...PROCTORING_DEFAULTS, ...(assessment?.proctoring?.toObject?.() || assessment?.proctoring || {}) });

// Events that count as malpractice. Blocked actions (copy, paste, right-click,
// dev-tools shortcuts) are prevented in the browser and only logged.
export const VIOLATION_TYPES = ['tab_hidden', 'window_blur', 'fullscreen_exit', 'multiple_screens', 'ai_extension', 'devtools_open'];
export const ACTIVITY_TYPES = [...VIOLATION_TYPES, 'copy_blocked', 'paste_blocked', 'cut_blocked', 'context_menu_blocked', 'devtools_blocked', 'screenshot_key', 'drop_blocked', 'fullscreen_enter'];

const cleanEnvironment = (env = {}) => ({
  fullscreen: Boolean(env.fullscreen),
  multipleScreens: typeof env.multipleScreens === 'boolean' ? env.multipleScreens : null,
  screenCheckSupported: Boolean(env.screenCheckSupported),
  extensionsDetected: Array.isArray(env.extensionsDetected) ? env.extensionsDetected.filter((x) => typeof x === 'string').map((x) => x.slice(0, 60)).slice(0, 20) : [],
  userAgent: String(env.userAgent || '').slice(0, 300),
  screen: String(env.screen || '').slice(0, 60),
  checkedAt: new Date()
});

/** Rejects a start/resume whose pre-exam checks don't satisfy the assessment's rules. */
export const checkEnvironment = (assessment, env = {}) => {
  const p = proctoringOf(assessment);
  if (p.requireFullscreen && !env.fullscreen) throw new AssessmentError('Enter full screen before starting this assessment', 400);
  if (p.blockMultipleScreens && env.multipleScreens === true) throw new AssessmentError('Disconnect additional monitors before starting this assessment', 400);
  if (env.devtoolsOpen === true) throw new AssessmentError('Close developer tools before starting this assessment', 400);
  if (p.detectAiExtensions && Array.isArray(env.extensionsDetected) && env.extensionsDetected.length) {
    throw new AssessmentError(`Disable these browser extensions before starting: ${env.extensionsDetected.slice(0, 5).join(', ')}`, 400);
  }
  return cleanEnvironment(env);
};

/**
 * Records an exam-screen event. Violations are counted atomically; reaching the
 * assessment's limit auto-submits the attempt.
 */
export const recordActivity = async (attemptId, studentId, type, detail = '') => {
  if (!ACTIVITY_TYPES.includes(type)) throw new AssessmentError('Unknown activity type', 400);
  const counts = VIOLATION_TYPES.includes(type);
  const attempt = await AssessmentAttempt.findOneAndUpdate(
    { _id: attemptId, studentId, status: 'in_progress', 'activityLog.999': { $exists: false } },
    { $push: { activityLog: { type, at: new Date(), detail: String(detail).slice(0, 200) } }, ...(counts && { $inc: { violations: 1 } }) },
    { new: true }
  );
  if (!attempt) {
    const current = await AssessmentAttempt.findOne({ _id: attemptId, studentId }).select('status violations terminatedForMalpractice');
    return { violations: current?.violations || 0, terminated: Boolean(current?.terminatedForMalpractice), closed: current?.status !== 'in_progress' };
  }
  const assessment = await Assessment.findById(attempt.assessmentId).select('proctoring');
  const { maxViolations } = proctoringOf(assessment);
  if (counts && maxViolations > 0 && attempt.violations >= maxViolations) {
    await AssessmentAttempt.updateOne({ _id: attempt._id }, { $set: { terminatedForMalpractice: true } });
    await finalizeAttempt(attempt._id, false);
    return { violations: attempt.violations, maxViolations, terminated: true, closed: true };
  }
  return { violations: attempt.violations, maxViolations, terminated: false, closed: false };
};

export const isEligible = (assessment, user) =>
  user.role === 'student' &&
  user.collegeId &&
  String(assessment.collegeId) === String(user.collegeId) &&
  assessment.status !== 'draft' &&
  audienceMatches(assessment.audience, user);

export const resultsVisible = (assessment, now = new Date()) => {
  if (assessment.resultPolicy === 'immediate') return true;
  if (assessment.resultPolicy === 'after_close') return now > assessment.endAt || assessment.resultsReleased;
  return assessment.resultsReleased;
};

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** Starts a new attempt, or resumes the one already in progress. */
export const startAttempt = async (assessment, user, rawEnvironment = {}) => {
  const now = new Date();
  const phase = assessment.phase(now);
  if (phase === 'scheduled') throw new AssessmentError('This assessment has not started yet', 403);
  if (phase !== 'live') throw new AssessmentError('This assessment is closed', 403);
  const environment = checkEnvironment(assessment, rawEnvironment);

  const existing = await AssessmentAttempt.find({ assessmentId: assessment._id, studentId: user._id }).sort({ attemptNo: -1 });
  const active = existing.find((a) => a.status === 'in_progress');
  if (active) {
    if (active.expiresAt.getTime() + GRACE_MS > now.getTime()) {
      await AssessmentAttempt.updateOne({ _id: active._id }, { $set: { environment } });
      return { attempt: active, resumed: true };
    }
    await finalizeAttempt(active._id, true);
  }
  if (existing.length >= assessment.attemptsAllowed) {
    throw new AssessmentError('You have used all permitted attempts for this assessment', 403);
  }

  const durationEnd = now.getTime() + assessment.durationMinutes * 60_000;
  const expiresAt = new Date(Math.min(durationEnd, assessment.endAt.getTime()));
  const ids = assessment.questions.map((q) => q.questionId);
  try {
    const attempt = await AssessmentAttempt.create({
      assessmentId: assessment._id,
      studentId: user._id,
      collegeId: user.collegeId,
      attemptNo: existing.length + 1,
      startedAt: now,
      expiresAt,
      questionOrder: assessment.randomizeOrder ? shuffle(ids) : ids,
      answers: [],
      maxScore: assessment.totalMarks(),
      environment
    });
    return { attempt, resumed: false };
  } catch (error) {
    // Two "start" clicks racing: the unique (assessment, student, attemptNo) index stops
    // the duplicate, so return the attempt the other request created.
    if (error.code === 11000) {
      const attempt = await AssessmentAttempt.findOne({ assessmentId: assessment._id, studentId: user._id, status: 'in_progress' });
      if (attempt) return { attempt, resumed: true };
    }
    throw error;
  }
};

export const isOpenForWriting = (attempt, now = new Date()) =>
  attempt.status === 'in_progress' && attempt.expiresAt.getTime() + GRACE_MS > now.getTime();

/** Saves one answer if the attempt is still open (checked atomically against server time). */
export const saveAnswer = async (attemptId, studentId, { questionId, language, code }) => {
  const now = new Date();
  const openFilter = { _id: attemptId, studentId, status: 'in_progress', expiresAt: { $gt: new Date(now.getTime() - GRACE_MS) } };
  const answer = { questionId, language, code, savedAt: now };
  let updated = await AssessmentAttempt.findOneAndUpdate(
    { ...openFilter, 'answers.questionId': questionId },
    { $set: { 'answers.$': answer } },
    { new: true }
  );
  if (!updated) {
    updated = await AssessmentAttempt.findOneAndUpdate(
      { ...openFilter, 'answers.questionId': { $ne: questionId } },
      { $push: { answers: answer } },
      { new: true }
    );
  }
  return updated;
};

/**
 * Submits an attempt exactly once. Auto-submissions are stamped with expiresAt and use
 * the last answers the server accepted. Returns the attempt.
 */
export const finalizeAttempt = async (attemptId, auto = false) => {
  const now = new Date();
  const current = await AssessmentAttempt.findById(attemptId);
  if (!current) return null;
  const finalized = await AssessmentAttempt.findOneAndUpdate(
    { _id: attemptId, status: 'in_progress' },
    {
      $set: {
        status: auto ? 'auto_submitted' : 'submitted',
        submittedAt: auto ? current.expiresAt : now,
        evaluationStatus: 'pending'
      }
    },
    { new: true }
  );
  // Already submitted (possibly by a concurrent request): return the fresh state.
  if (!finalized) return AssessmentAttempt.findById(attemptId);
  evaluateAttempt(finalized._id).catch((err) => console.error('Evaluation failed:', err.message));
  return finalized;
};

/** Scores an attempt against all test cases. Safe to call more than once. */
export const evaluateAttempt = async (attemptId) => {
  const attempt = await AssessmentAttempt.findOneAndUpdate(
    { _id: attemptId, status: { $ne: 'in_progress' }, evaluationStatus: 'pending' },
    { $set: { evaluationStatus: 'running' } },
    { new: true }
  );
  if (!attempt) return null;
  const assessment = await Assessment.findById(attempt.assessmentId);
  if (!assessment) return null;

  try {
    const results = [];
    let score = 0;
    let mode = '';
    for (const item of assessment.questions) {
      const answer = attempt.answers.find((a) => String(a.questionId) === String(item.questionId));
      const maxMarks = item.marks || 0;
      if (!answer?.code?.trim()) {
        results.push({ questionId: item.questionId, passed: 0, total: 0, marksAwarded: 0, maxMarks, verdict: 'not_attempted' });
        continue;
      }
      const tests = await getTests(item.questionId);
      let run;
      try {
        run = await runTests({ code: answer.code, language: answer.language, tests, context: { user: { _id: attempt.studentId, collegeId: attempt.collegeId, role: 'student' } } });
      } catch (error) {
        run = { verdict: 'error', passed: 0, total: tests.length, mode: '' };
      }
      mode = mode || run.mode;
      let marks = run.total ? Math.round(((maxMarks * run.passed) / run.total) * 100) / 100 : 0;
      if (run.passed === 0 && assessment.negativeMarkingPercent > 0) {
        marks = -Math.round(maxMarks * assessment.negativeMarkingPercent) / 100;
      }
      score += marks;
      results.push({ questionId: item.questionId, passed: run.passed, total: run.total, marksAwarded: marks, maxMarks, verdict: run.verdict });
      await Submission.create({
        studentId: attempt.studentId,
        collegeId: attempt.collegeId,
        questionId: item.questionId,
        assessmentId: assessment._id,
        language: answer.language,
        code: answer.code,
        verdict: run.verdict,
        passed: run.passed,
        total: run.total,
        runtimeMs: run.runtimeMs ?? null,
        evaluationMode: run.mode || ''
      });
    }
    score = Math.max(0, Math.round(score * 100) / 100);
    attempt.results = results;
    attempt.score = score;
    attempt.maxScore = assessment.totalMarks();
    attempt.evaluationStatus = 'done';
    attempt.evaluationMode = mode;
    await attempt.save();

    // Assessment points for the college leaderboard: best score across attempts.
    await LeaderboardEvent.updateOne(
      { studentId: attempt.studentId, source: 'assessment', refId: assessment._id },
      { $max: { points: score }, $setOnInsert: { collegeId: attempt.collegeId, scope: 'college', createdAt: new Date() } },
      { upsert: true }
    );
    return attempt;
  } catch (error) {
    attempt.evaluationStatus = 'failed';
    await attempt.save();
    throw error;
  }
};

/** Background sweep: auto-submit expired attempts and retry stuck evaluations. */
export const sweepAssessments = async () => {
  const now = Date.now();
  const expired = await AssessmentAttempt.find({ status: 'in_progress', expiresAt: { $lt: new Date(now - GRACE_MS) } }).select('_id').limit(200);
  for (const a of expired) await finalizeAttempt(a._id, true);

  await AssessmentAttempt.updateMany(
    { evaluationStatus: 'running', submittedAt: { $lt: new Date(now - 15 * 60_000) } },
    { $set: { evaluationStatus: 'pending' } }
  );
  // Failed evaluations are not retried automatically (that could burn AI quota);
  // lecturers re-run them from the results screen.
  const pending = await AssessmentAttempt.find({ status: { $ne: 'in_progress' }, evaluationStatus: 'pending', submittedAt: { $lt: new Date(now - 60_000) } }).select('_id').limit(20);
  for (const a of pending) {
    evaluateAttempt(a._id).catch((err) => console.error('Evaluation retry failed:', err.message));
  }
};
