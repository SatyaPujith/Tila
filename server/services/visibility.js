import mongoose from 'mongoose';

const toId = (id) => (id ? new mongoose.Types.ObjectId(String(id)) : null);

// True when a user (student) falls inside a department/batch audience.
// Empty lists mean "everyone in the college".
export const audienceMatches = (audience = {}, user) => {
  const departments = audience.departments || [];
  const batches = audience.batches || [];
  const studentIds = (audience.studentIds || []).map(String);
  if (studentIds.length && studentIds.includes(String(user.id || user._id))) return true;
  if (studentIds.length && !departments.length && !batches.length) return false;
  const deptOk = departments.length === 0 || departments.includes(user.department);
  const batchOk = batches.length === 0 || batches.includes(user.batch);
  return deptOk && batchOk;
};

// Mongo filter equivalent of audienceMatches for list queries.
const audienceFilter = (prefix, user) => ({
  $and: [
    { $or: [{ [`${prefix}.departments`]: { $size: 0 } }, { [`${prefix}.departments`]: user.department }] },
    { $or: [{ [`${prefix}.batches`]: { $size: 0 } }, { [`${prefix}.batches`]: user.batch }] }
  ]
});

const publishWindowFilter = (now) => ({
  $and: [
    { $or: [{ publishAt: null }, { publishAt: { $lte: now } }] },
    { $or: [{ publishUntil: null }, { publishUntil: { $gte: now } }] }
  ]
});

export const globalPublishedFilter = () => ({ tenantId: null, visibility: 'global', status: 'published' });

// College questions a student may see: their own college, published, in the
// publication window, and targeted at their department/batch.
export const collegePublishedFilterForStudent = (user, now = new Date()) => ({
  tenantId: toId(user.collegeId),
  visibility: 'college',
  status: 'published',
  ...publishWindowFilter(now),
  ...audienceFilter('audience', user)
});

// Every question a given user may READ as a problem statement.
export const readableQuestionFilter = (user, now = new Date()) => {
  if (user.role === 'super_admin') return {};
  const global = globalPublishedFilter();
  if (!user.collegeId) return global;
  if (user.role === 'lecturer' || user.role === 'college_admin') {
    // Staff see all of their college's questions (drafts included) plus the published global bank.
    return { $or: [global, { tenantId: toId(user.collegeId) }] };
  }
  return { $or: [global, collegePublishedFilterForStudent(user, now)] };
};

export const canReadQuestion = (question, user, now = new Date()) => {
  if (!question) return false;
  if (user.role === 'super_admin') return true;
  const isGlobal = !question.tenantId && question.visibility === 'global';
  if (isGlobal) return question.status === 'published';
  if (!user.collegeId || String(question.tenantId) !== String(user.collegeId)) return false;
  if (user.role === 'lecturer' || user.role === 'college_admin') return true;
  if (question.status !== 'published') return false;
  if (question.publishAt && question.publishAt > now) return false;
  if (question.publishUntil && question.publishUntil < now) return false;
  return audienceMatches(question.audience, user);
};

// Who may edit / read hidden tests of a question.
export const canManageQuestion = (question, user) => {
  if (!question) return false;
  if (user.role === 'super_admin') return true;
  if (!question.tenantId) return false; // global bank is super-admin only
  if (String(question.tenantId) !== String(user.collegeId)) return false;
  if (user.role === 'lecturer') return String(question.createdBy) === String(user.id);
  return false;
};

// A lecturer with assigned departments/batches can only publish inside them.
// Returns an error message or null.
export const validateLecturerAudience = (user, audience = {}) => {
  if (user.role !== 'lecturer') return null;
  const depts = audience.departments || [];
  const batches = audience.batches || [];
  if (user.assignedDepartments.length) {
    if (!depts.length) return 'Choose at least one of your assigned departments';
    if (depts.some((d) => !user.assignedDepartments.includes(d))) return 'You can only publish to your assigned departments';
  }
  if (user.assignedBatches.length) {
    if (!batches.length) return 'Choose at least one of your assigned batches';
    if (batches.some((b) => !user.assignedBatches.includes(b))) return 'You can only publish to your assigned batches';
  }
  return null;
};

// Cleans an audience object from a request body.
export const cleanAudience = (raw = {}, college) => {
  const allowedDepts = college?.departments || [];
  const allowedBatches = college?.batches || [];
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : []);
  const departments = list(raw.departments);
  const batches = list(raw.batches);
  const unknownDept = departments.find((d) => allowedDepts.length && !allowedDepts.includes(d));
  const unknownBatch = batches.find((b) => allowedBatches.length && !allowedBatches.includes(b));
  return {
    audience: { departments, batches },
    error: unknownDept ? `Unknown department "${unknownDept}"` : unknownBatch ? `Unknown batch "${unknownBatch}"` : null
  };
};
