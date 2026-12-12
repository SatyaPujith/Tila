import mongoose from 'mongoose';

const assessmentSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  type: { type: String, enum: ['test', 'assignment'], default: 'test' },

  questions: [{
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
    marks: { type: Number, default: 10, min: 0 },
    type: { type: String, enum: ['coding', 'mcq'], default: 'coding' },
    _id: false
  }],

  audience: {
    departments: { type: [String], default: [] },
    batches: { type: [String], default: [] },
    studentIds: { type: [mongoose.Schema.Types.ObjectId], default: [] }
  },

  startAt: { type: Date, required: true },
  endAt: { type: Date, required: true },
  durationMinutes: { type: Number, required: true, min: 1 },
  attemptsAllowed: { type: Number, default: 1, min: 1 },
  randomizeOrder: { type: Boolean, default: false },
  negativeMarkingPercent: { type: Number, default: 0, min: 0, max: 100 },
  allowedLanguages: { type: [String], default: ['python', 'javascript', 'java', 'cpp', 'c'] },
  aiAssistAllowed: { type: Boolean, default: false },
  resultPolicy: { type: String, enum: ['immediate', 'after_close', 'manual'], default: 'after_close' },

  // Proctoring rules enforced by the exam screen and counted on the server.
  proctoring: {
    requireFullscreen: { type: Boolean, default: true },
    blockMultipleScreens: { type: Boolean, default: true },
    disableCopyPaste: { type: Boolean, default: true },
    detectAiExtensions: { type: Boolean, default: true },
    // Auto-submit after this many violations (0 = never, just record them).
    maxViolations: { type: Number, default: 5, min: 0, max: 100 }
  },
  resultsReleased: { type: Boolean, default: false },

  // draft -> published. scheduled / live / closed are derived from time.
  status: { type: String, enum: ['draft', 'published', 'evaluated'], default: 'draft' },
  publishedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

assessmentSchema.index({ collegeId: 1, status: 1, endAt: 1, startAt: 1 }); // student "available" / dashboard
assessmentSchema.index({ collegeId: 1, createdBy: 1, startAt: -1 }); // lecturer list

assessmentSchema.methods.phase = function (now = new Date()) {
  if (this.status === 'draft') return 'draft';
  if (this.status === 'evaluated') return 'evaluated';
  if (now < this.startAt) return 'scheduled';
  if (now <= this.endAt) return 'live';
  return 'closed';
};

assessmentSchema.methods.totalMarks = function () {
  return this.questions.reduce((sum, q) => sum + (q.marks || 0), 0);
};

export default mongoose.model('Assessment', assessmentSchema);
