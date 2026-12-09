import mongoose from 'mongoose';
import { onSchemaWrite, cacheDel, cacheDelPrefix } from '../services/cache.js';

export const ROLES = ['super_admin', 'college_admin', 'lecturer', 'student'];

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  // Login email is globally unique across the platform (one identity per person).
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },

  // --- Role & tenant ---
  role: { type: String, enum: ROLES, default: 'student', index: true },
  // null for super admins and for independent learners (global practice only).
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null, index: true },
  status: { type: String, enum: ['active', 'disabled'], default: 'active' },
  department: { type: String, default: '' },
  batch: { type: String, default: '' },
  rollNumber: { type: String, default: '' },
  // Lecturer scope: departments/batches they may publish to and see analytics for.
  // Empty = whole college.
  assignedDepartments: { type: [String], default: [] },
  assignedBatches: { type: [String], default: [] },
  leaderboardOptIn: { type: Boolean, default: true },
  // Linked Codeforces handle (for showing which Codeforces problems the student solved).
  codeforcesHandle: { type: String, default: '' },
  mustChangePassword: { type: Boolean, default: false },

  // --- Legacy learning stats (AI Lab) ---
  streak: { type: Number, default: 0 },
  xp: { type: Number, default: 0 },
  rank: { type: String, default: 'Script Kiddie' },
  problemsSolvedEasy: { type: Number, default: 0 },
  problemsSolvedMedium: { type: Number, default: 0 },
  problemsSolvedHard: { type: Number, default: 0 },
  impactScore: { type: Number, default: 0 },
  problemsPerDay: { type: Map, of: Number, default: new Map() },
  // Challenge ids already credited to this user, so the same solve can't be scored twice.
  solvedChallengeKeys: { type: [String], default: [], select: false },
  lastSolvedDate: { type: Date },
  shareCode: { type: String, unique: true, sparse: true },
  // Incremented on password change / disable; tokens carrying an older version are rejected.
  tokenVersion: { type: Number, default: 0 },
  lastLoginDate: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now }
});

userSchema.index({ collegeId: 1, role: 1, status: 1 });

// Any write to a user drops the cached identity (role, status, tokenVersion, college)
// and leaderboard snapshots (names / opt-in / status), so changes apply instantly.
onSchemaWrite(userSchema, (doc, filter) => {
  const id = doc?._id || (filter && typeof filter._id !== 'object' ? filter._id : null);
  if (id) cacheDel(`ident:user:${id}`);
  else cacheDelPrefix('ident:user:');
  cacheDelPrefix('lb:');
});

export default mongoose.model('User', userSchema);
