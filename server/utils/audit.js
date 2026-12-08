import AuditLog from '../models/AuditLog.js';

// Fire-and-forget audit record. Never blocks or fails the request.
export const audit = (req, action, { targetType = '', targetId = '', collegeId = null, meta = {} } = {}) => {
  AuditLog.create({
    actorId: req.user?._id,
    actorRole: req.user?.role || '',
    collegeId: collegeId ?? req.user?.collegeId ?? null,
    action,
    targetType,
    targetId: targetId ? String(targetId) : '',
    meta
  }).catch((err) => console.error('Audit log failed:', err.message));
};
