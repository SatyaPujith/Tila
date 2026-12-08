import mongoose from 'mongoose';
import { onSchemaWrite, cacheDel, cacheDelPrefix } from '../services/cache.js';

const collegeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  contactEmail: { type: String, default: '' },
  // Informational only; never used on its own to authorize anyone.
  allowedEmailDomains: { type: [String], default: [] },

  status: { type: String, enum: ['pending', 'active', 'suspended', 'expired'], default: 'active' },
  validFrom: { type: Date, default: Date.now },
  validUntil: { type: Date, default: null },

  studentCapacity: { type: Number, default: 100, min: 0 },
  lecturerCapacity: { type: Number, default: 10, min: 0 },
  // Active-account counters. Changed only with atomic $inc guarded by capacity.
  studentCount: { type: Number, default: 0, min: 0 },
  lecturerCount: { type: Number, default: 0, min: 0 },

  features: {
    aiTutor: { type: Boolean, default: true },
    lecturerGeneration: { type: Boolean, default: true },
    assessments: { type: Boolean, default: true },
    voice: { type: Boolean, default: false },
    analytics: { type: Boolean, default: true },
    community: { type: Boolean, default: true }
  },
  // AI requests allowed per calendar month for the whole college (0 = unlimited).
  aiMonthlyRequestBudget: { type: Number, default: 20000, min: 0 },

  departments: { type: [String], default: [] },
  batches: { type: [String], default: [] },

  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Suspensions, entitlement changes and capacity updates take effect on the next request.
onSchemaWrite(collegeSchema, (doc, filter) => {
  const id = doc?._id || (filter && typeof filter._id !== 'object' ? filter._id : null);
  if (id) cacheDel(`ident:college:${id}`);
  else cacheDelPrefix('ident:college:');
});

collegeSchema.methods.isAccessible = function () {
  if (this.status !== 'active') return false;
  if (this.validUntil && this.validUntil.getTime() < Date.now()) return false;
  return true;
};

export default mongoose.model('College', collegeSchema);
