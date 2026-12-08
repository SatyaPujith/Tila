import mongoose from 'mongoose';

// Images embedded in questions, sample explanations and learning material.
// Stored in MongoDB for now (simple, backed up with everything else). For large
// volumes move `data` to object storage (S3/R2) and keep this document as metadata.
const mediaSchema = new mongoose.Schema({
  // Unguessable public id used in URLs: /api/media/<key>
  key: { type: String, required: true, unique: true },
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null, index: true },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  mime: { type: String, required: true },
  size: { type: Number, required: true },
  sha256: { type: String, index: true },
  width: Number,
  height: Number,
  data: { type: Buffer, required: true },
  createdAt: { type: Date, default: Date.now }
});

mediaSchema.index({ sha256: 1, collegeId: 1 });

export default mongoose.model('Media', mediaSchema);
