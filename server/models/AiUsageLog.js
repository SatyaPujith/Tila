import mongoose from 'mongoose';

const aiUsageLogSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null },
  role: { type: String, default: 'guest' },
  feature: { type: String, default: 'tutor' }, // tutor | question_generation | material_generation | evaluation | tts
  provider: { type: String, default: 'gemini' },
  model: { type: String, default: '' },
  inputTokens: { type: Number, default: 0 },
  outputTokens: { type: Number, default: 0 },
  latencyMs: { type: Number, default: 0 },
  status: { type: String, default: 'ok' }, // ok | error | rate_limited
  createdAt: { type: Date, default: Date.now }
});

aiUsageLogSchema.index({ collegeId: 1, createdAt: -1 });
aiUsageLogSchema.index({ userId: 1, createdAt: -1 });

aiUsageLogSchema.index({ createdAt: -1 });

export default mongoose.model('AiUsageLog', aiUsageLogSchema);
