import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  actorRole: { type: String, default: '' },
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null, index: true },
  action: { type: String, required: true }, // e.g. college.create, user.disable, question.publish
  targetType: { type: String, default: '' },
  targetId: { type: String, default: '' },
  meta: { type: Object, default: {} },
  createdAt: { type: Date, default: Date.now, index: true }
});

export default mongoose.model('AuditLog', auditLogSchema);
