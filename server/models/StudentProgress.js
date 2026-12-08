import mongoose from 'mongoose';

// One record per student per question (not an ever-growing array on the user).
const studentProgressSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null },
  topic: { type: String, default: '' },
  difficulty: { type: String, default: '' },
  status: { type: String, enum: ['attempted', 'solved'], default: 'attempted' },
  attempts: { type: Number, default: 0 },
  bestLanguage: { type: String, default: '' },
  bestRuntime: { type: Number, default: null },
  acceptedAt: { type: Date, default: null },
  lastAttemptAt: { type: Date, default: Date.now }
});

studentProgressSchema.index({ studentId: 1, questionId: 1 }, { unique: true });
studentProgressSchema.index({ studentId: 1, status: 1 });

export default mongoose.model('StudentProgress', studentProgressSchema);
