import mongoose from 'mongoose';

const submissionSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null },
  questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
  assessmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Assessment', default: null },
  language: { type: String, required: true },
  code: { type: String, required: true },
  verdict: { type: String, default: 'pending' }, // accepted | wrong_answer | runtime_error | compile_error | time_limit | error
  passed: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  runtimeMs: { type: Number, default: null },
  memoryKb: { type: Number, default: null },
  evaluationMode: { type: String, default: '' }, // onlinecompiler | judge0 | ai-simulated
  createdAt: { type: Date, default: Date.now }
});

submissionSchema.index({ studentId: 1, questionId: 1, createdAt: -1 });
submissionSchema.index({ studentId: 1, createdAt: -1 }); // dashboard "recent activity"

export default mongoose.model('Submission', submissionSchema);
