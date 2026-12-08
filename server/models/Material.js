import mongoose from 'mongoose';

// Lecturer learning material: notes, quizzes, revision sheets, study plans.
const materialSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true },
  type: { type: String, enum: ['notes', 'quiz', 'revision', 'study_plan', 'assignment'], default: 'notes' },
  topic: { type: String, default: '' },
  content: { type: String, default: '' }, // markdown
  dueAt: { type: Date, default: null },
  status: { type: String, enum: ['draft', 'approved', 'published', 'archived'], default: 'draft' },
  aiGenerated: { type: Boolean, default: false },
  audience: {
    departments: { type: [String], default: [] },
    batches: { type: [String], default: [] }
  },
  publishedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

materialSchema.index({ collegeId: 1, status: 1, publishedAt: -1 });
materialSchema.index({ collegeId: 1, createdBy: 1, updatedAt: -1 });

export default mongoose.model('Material', materialSchema);
