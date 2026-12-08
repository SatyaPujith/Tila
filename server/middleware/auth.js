import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import College from '../models/College.js';
import { cached } from '../services/cache.js';

const JWT_OPTIONS = { algorithms: ['HS256'] };
const IDENTITY_TTL_MS = 60_000;

export const signToken = (user) =>
  jwt.sign(
    { userId: user._id.toString(), tv: user.tokenVersion || 0 },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '7d' }
  );

const USER_FIELDS = '_id name email role collegeId status department batch assignedDepartments assignedBatches tokenVersion';

// Resolves the bearer token to { user, college } or a rejection reason.
// Identity, role and tenant always come from the database, never from the request.
const resolveIdentity = async (req) => {
  const header = req.header('Authorization') || '';
  if (!header.startsWith('Bearer ')) return { reason: 'missing' };
  const token = header.slice(7).trim();
  if (!token) return { reason: 'missing' };

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, JWT_OPTIONS);
  } catch {
    return { reason: 'invalid' };
  }

  // Cached for 60s; any write to the user (disable, password change, role/scope change)
  // invalidates it immediately via the model hooks.
  const user = await cached(`ident:user:${decoded.userId}`, IDENTITY_TTL_MS,
    () => User.findById(decoded.userId).select(USER_FIELDS).lean());
  if (!user) return { reason: 'invalid' };
  // Tokens issued before a password change or disable (tokenVersion bump) are rejected.
  if ((decoded.tv || 0) !== (user.tokenVersion || 0)) return { reason: 'invalid' };
  // Accounts created before roles existed have no status field: treat as active.
  if (user.status && user.status !== 'active') return { reason: 'disabled' };

  let college = null;
  if (user.collegeId) {
    college = await cached(`ident:college:${user.collegeId}`, IDENTITY_TTL_MS, () => College.findById(user.collegeId).lean());
    const accessible = college && college.status === 'active' &&
      (!college.validUntil || new Date(college.validUntil).getTime() > Date.now());
    if (!accessible && user.role !== 'super_admin') return { reason: 'college_inactive' };
  }

  return { user, college };
};

const attach = (req, { user, college }) => {
  req.user = {
    id: user._id.toString(),
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role || 'student',
    collegeId: user.collegeId ? user.collegeId.toString() : null,
    department: user.department || '',
    batch: user.batch || '',
    assignedDepartments: user.assignedDepartments || [],
    assignedBatches: user.assignedBatches || []
  };
  req.college = college;
  // Kept for the older routes that only need the id.
  req.userId = req.user.id;
};

const REJECTIONS = {
  missing: [401, 'Invalid or missing authentication token'],
  invalid: [401, 'Invalid or missing authentication token'],
  disabled: [403, 'Your account has been disabled. Contact your college administrator.'],
  college_inactive: [403, 'Your college access is suspended or has expired. Contact your college administrator.']
};

export const authMiddleware = async (req, res, next) => {
  try {
    const result = await resolveIdentity(req);
    if (!result.user) {
      const [status, error] = REJECTIONS[result.reason];
      return res.status(status).json({ error, code: result.reason });
    }
    attach(req, result);
    next();
  } catch (error) {
    next(error);
  }
};

// Attaches the user when a valid token is present, but never rejects the request.
export const optionalAuth = async (req, res, next) => {
  try {
    const result = await resolveIdentity(req);
    if (result.user) attach(req, result);
    next();
  } catch (error) {
    next(error);
  }
};
