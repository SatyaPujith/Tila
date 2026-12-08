import mongoose from 'mongoose';

// Stored separately from questions so hidden tests are never loaded with a question
// for a student response. Only question owners/admins can read them.
const testCaseSchema = new mongoose.Schema({
  questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true, index: true },
  input: { type: String, default: '' },
  expectedOutput: { type: String, default: '' },
  hidden: { type: Boolean, default: true },
  order: { type: Number, default: 0 }
});

export default mongoose.model('TestCase', testCaseSchema);
