import mongoose from 'mongoose';

// Snapshot of a question taken before every edit.
const questionVersionSchema = new mongoose.Schema({
  questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true, index: true },
  version: { type: Number, required: true },
  snapshot: { type: Object, required: true },
  editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now }
});

export default mongoose.model('QuestionVersion', questionVersionSchema);
