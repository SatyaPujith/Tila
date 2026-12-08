import mongoose from 'mongoose';
import { onSchemaWrite, cacheDelPrefix } from '../services/cache.js';

// Auditable points. The unique index on (studentId, source, refId) means the same
// question or assessment can only award points once.
const leaderboardEventSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null },
  source: { type: String, enum: ['practice', 'assessment'], required: true },
  // global practice counts on the global leaderboard; college content never does.
  scope: { type: String, enum: ['global', 'college'], required: true },
  refId: { type: mongoose.Schema.Types.ObjectId, required: true },
  points: { type: Number, required: true },
  createdAt: { type: Date, default: Date.now }
});

leaderboardEventSchema.index({ studentId: 1, source: 1, refId: 1 }, { unique: true });
leaderboardEventSchema.index({ collegeId: 1, points: -1 });
leaderboardEventSchema.index({ scope: 1, source: 1 });

// New points invalidate leaderboard snapshots, so a solve shows up immediately.
onSchemaWrite(leaderboardEventSchema, () => cacheDelPrefix('lb:'));

export default mongoose.model('LeaderboardEvent', leaderboardEventSchema);
