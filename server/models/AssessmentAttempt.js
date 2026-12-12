import mongoose from 'mongoose';

const answerSchema = new mongoose.Schema({
  questionId: { type: mongoose.Schema.Types.ObjectId, required: true },
  type: { type: String, enum: ['coding', 'mcq'], default: 'coding' },
  // For coding questions
  language: { type: String, default: 'python' },
  code: { type: String, default: '' },
  // For MCQ questions
  selectedOption: { type: Number, default: null }, // Index of selected option (0-based)
  savedAt: { type: Date, default: null }
}, { _id: false });

const resultSchema = new mongoose.Schema({
  questionId: { type: mongoose.Schema.Types.ObjectId, required: true },
  passed: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  marksAwarded: { type: Number, default: 0 },
  maxMarks: { type: Number, default: 0 },
  verdict: { type: String, default: 'not_attempted' }
}, { _id: false });

const attemptSchema = new mongoose.Schema({
  assessmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Assessment', required: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  attemptNo: { type: Number, required: true },

  // Server-authoritative timing. The browser timer is display-only.
  startedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  submittedAt: { type: Date, default: null },
  status: { type: String, enum: ['in_progress', 'submitted', 'auto_submitted'], default: 'in_progress' },

  questionOrder: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  answers: { type: [answerSchema], default: [] },

  evaluationStatus: { type: String, enum: ['pending', 'running', 'done', 'failed'], default: 'pending' },
  evaluationMode: { type: String, default: '' },
  results: { type: [resultSchema], default: [] },
  score: { type: Number, default: 0 },
  maxScore: { type: Number, default: 0 },
  activityLog: [{ type: { type: String }, at: Date, detail: String, _id: false }],
  // Malpractice events that count toward the assessment's maxViolations.
  violations: { type: Number, default: 0 },
  terminatedForMalpractice: { type: Boolean, default: false },
  // Browser environment reported by the pre-exam checks (client-reported; for review).
  environment: {
    fullscreen: Boolean,
    multipleScreens: { type: Boolean, default: null },
    screenCheckSupported: Boolean,
    extensionsDetected: [String],
    userAgent: String,
    screen: String,
    checkedAt: Date
  },
  createdAt: { type: Date, default: Date.now }
});

attemptSchema.index({ assessmentId: 1, studentId: 1, attemptNo: 1 }, { unique: true });
attemptSchema.index({ status: 1, expiresAt: 1 });
attemptSchema.index({ studentId: 1, status: 1 }); // AI-tutor lockout check, my attempts
attemptSchema.index({ assessmentId: 1, evaluationStatus: 1, score: -1 }); // results & rankings

export default mongoose.model('AssessmentAttempt', attemptSchema);
