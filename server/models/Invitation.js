import mongoose from 'mongoose';

// Registration tokens. Only a SHA-256 hash of the token is stored.
const invitationSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  role: { type: String, enum: ['college_admin', 'lecturer', 'student'], required: true },
  tokenHash: { type: String, required: true, unique: true },
  // Optional: lock the invite to one email address.
  email: { type: String, default: '' },
  department: { type: String, default: '' },
  batch: { type: String, default: '' },
  maxUses: { type: Number, default: 1, min: 1 },
  uses: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  revoked: { type: Boolean, default: false },
  label: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now }
});

export default mongoose.model('Invitation', invitationSchema);
