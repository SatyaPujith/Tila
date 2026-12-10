import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import User from '../models/User.js';
import College from '../models/College.js';
import Invitation from '../models/Invitation.js';
import { authMiddleware, signToken } from '../middleware/auth.js';
import { authLimiter, authIpLimiter } from '../middleware/rateLimits.js';
import { EMAIL_REGEX, DIFFICULTY_POINTS, generateShareCode } from '../utils/validate.js';
import { reserveSeat, releaseSeat } from '../services/capacity.js';

const router = express.Router();

export const BCRYPT_ROUNDS = 12;
export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128; // bcrypt ignores bytes past 72; also blocks huge payloads
const MAX_NAME_LENGTH = 50;

export const hashInviteToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

const computeImpactScore = (user) =>
  user.problemsSolvedEasy * DIFFICULTY_POINTS.Easy +
  user.problemsSolvedMedium * DIFFICULTY_POINTS.Medium +
  user.problemsSolvedHard * DIFFICULTY_POINTS.Hard;

const collegeSummary = (college) => college && ({
  id: college._id,
  name: college.name,
  code: college.code,
  status: college.status,
  features: college.features,
  departments: college.departments,
  batches: college.batches
});

export const toUserResponse = (user, college = null) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role || 'student',
  collegeId: user.collegeId || null,
  college: collegeSummary(college),
  department: user.department || '',
  batch: user.batch || '',
  assignedDepartments: user.assignedDepartments || [],
  assignedBatches: user.assignedBatches || [],
  mustChangePassword: Boolean(user.mustChangePassword),
  leaderboardOptIn: user.leaderboardOptIn !== false,
  streak: user.streak,
  xp: user.xp,
  rank: user.rank,
  problemsSolvedEasy: user.problemsSolvedEasy,
  problemsSolvedMedium: user.problemsSolvedMedium,
  problemsSolvedHard: user.problemsSolvedHard,
  impactScore: user.impactScore || computeImpactScore(user)
});

export const validatePassword = (password) => {
  if (typeof password !== 'string') return 'Password is required';
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Password must be at most ${MAX_PASSWORD_LENGTH} characters`;
  return null;
};

export const validateName = (name) => {
  if (typeof name !== 'string' || !name.trim()) return 'Name is required';
  if (name.trim().length > MAX_NAME_LENGTH) return `Name must be at most ${MAX_NAME_LENGTH} characters`;
  return null;
};

export const validateEmail = (email) =>
  typeof email === 'string' && email.length <= 254 && EMAIL_REGEX.test(email.trim());

const openRegistrationAllowed = () => (process.env.ALLOW_OPEN_REGISTRATION ?? 'true') !== 'false';

const collegeIsAccessible = (college) =>
  college && college.status === 'active' && (!college.validUntil || college.validUntil.getTime() > Date.now());

// Preview an invitation before registering (shows college + role).
router.get('/invitation/:token', authIpLimiter, async (req, res) => {
  try {
    const invite = await Invitation.findOne({ tokenHash: hashInviteToken(req.params.token) });
    if (!invite || invite.revoked || invite.expiresAt < new Date() || invite.uses >= invite.maxUses) {
      return res.status(404).json({ error: 'This invitation is invalid or has expired' });
    }
    const college = await College.findById(invite.collegeId);
    if (!collegeIsAccessible(college)) {
      return res.status(403).json({ error: 'This college is not currently active on NextGen Scholars' });
    }
    res.json({
      college: { name: college.name, code: college.code },
      role: invite.role,
      email: invite.email || '',
      department: invite.department,
      batch: invite.batch
    });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/auth/config -> public sign-up settings the login screen needs.
router.get('/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ openRegistration: openRegistrationAllowed() });
});

// Register. With an invite token the account joins that college with the invited
// role; without one it becomes an independent learner (global practice only),
// unless ALLOW_OPEN_REGISTRATION=false.
router.post('/register', authIpLimiter, authLimiter, async (req, res) => {
  let reservedSeat = null;
  let claimedInviteId = null;
  try {
    const { name, email, password, inviteToken } = req.body || {};

    const nameError = validateName(name);
    if (nameError) return res.status(400).json({ error: nameError });
    if (!validateEmail(email)) return res.status(400).json({ error: 'A valid email is required' });
    const passwordError = validatePassword(password);
    if (passwordError) return res.status(400).json({ error: passwordError });

    const cleanEmail = email.trim().toLowerCase();
    if (await User.exists({ email: { $in: [cleanEmail, email.trim()] } })) {
      return res.status(400).json({ error: 'User already exists' });
    }

    let role = 'student';
    let collegeId = null;
    let department = '';
    let batch = '';
    let college = null;

    if (inviteToken) {
      if (typeof inviteToken !== 'string' || inviteToken.length > 200) {
        return res.status(400).json({ error: 'Invalid invitation' });
      }
      // Atomically claim one use of the invitation.
      const invite = await Invitation.findOneAndUpdate(
        {
          tokenHash: hashInviteToken(inviteToken),
          revoked: false,
          expiresAt: { $gt: new Date() },
          $expr: { $lt: ['$uses', '$maxUses'] }
        },
        { $inc: { uses: 1 } },
        { new: true }
      );
      if (!invite) return res.status(400).json({ error: 'This invitation is invalid, used up or expired' });
      claimedInviteId = invite._id;

      if (invite.email && invite.email.toLowerCase() !== cleanEmail) {
        throw Object.assign(new Error('invite-email'), { http: [400, 'This invitation was issued for a different email address'] });
      }
      college = await College.findById(invite.collegeId);
      if (!collegeIsAccessible(college)) {
        throw Object.assign(new Error('college'), { http: [403, 'This college is not currently active on NextGen Scholars'] });
      }
      if (!(await reserveSeat(college._id, invite.role))) {
        throw Object.assign(new Error('capacity'), { http: [409, `Your college has reached its ${invite.role} account limit. Contact your college administrator.`] });
      }
      reservedSeat = { collegeId: college._id, role: invite.role };
      role = invite.role;
      collegeId = college._id;
      department = invite.department;
      batch = invite.batch;
    } else if (!openRegistrationAllowed()) {
      return res.status(400).json({ error: 'Registration requires an invitation from your college' });
    }

    const user = new User({
      name: name.trim(),
      email: cleanEmail,
      password: await bcrypt.hash(password, BCRYPT_ROUNDS),
      shareCode: generateShareCode(),
      role,
      collegeId,
      department,
      batch
    });
    await user.save();

    res.status(201).json({ token: signToken(user), user: { ...toUserResponse(user, college), impactScore: 0 } });
  } catch (error) {
    // Roll back the seat / invite use if account creation failed.
    if (reservedSeat) await releaseSeat(reservedSeat.collegeId, reservedSeat.role).catch(() => {});
    if (claimedInviteId) await Invitation.updateOne({ _id: claimedInviteId, uses: { $gt: 0 } }, { $inc: { uses: -1 } }).catch(() => {});
    if (error.http) return res.status(error.http[0]).json({ error: error.http[1] });
    if (error.code === 11000) return res.status(400).json({ error: 'User already exists' });
    console.error('Register error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get current user
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select('-password');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ ...toUserResponse(user, req.college), username: user.name });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Login
router.post('/login', authIpLimiter, authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};

    // Reject non-string values so objects like {"$ne": null} can't reach the query.
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password ||
        email.length > 254 || password.length > MAX_PASSWORD_LENGTH) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Older accounts may have been stored with mixed-case emails.
    const user = await User.findOne({ email: email.trim().toLowerCase() }) || await User.findOne({ email: email.trim() });
    const isMatch = user ? await bcrypt.compare(password, user.password) : false;
    if (!user || !isMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if (user.status !== 'active') {
      return res.status(403).json({ error: 'Your account has been disabled. Contact your college administrator.' });
    }

    let college = null;
    if (user.collegeId) {
      college = await College.findById(user.collegeId);
      if (!collegeIsAccessible(college) && user.role !== 'super_admin') {
        return res.status(403).json({ error: 'Your college access is suspended or has expired. Contact your college administrator.' });
      }
    }

    // Update streak
    const today = new Date().setHours(0, 0, 0, 0);
    const lastLogin = new Date(user.lastLoginDate).setHours(0, 0, 0, 0);
    const daysDiff = Math.floor((today - lastLogin) / (1000 * 60 * 60 * 24));

    if (daysDiff === 1) {
      user.streak += 1;
    } else if (daysDiff > 1) {
      user.streak = 1;
    }

    user.lastLoginDate = new Date();
    await user.save();

    res.json({ token: signToken(user), user: toUserResponse(user, college) });
  } catch (error) {
    console.error('Login error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update Profile. Changing the password requires the current password and
// invalidates every previously issued token. Students cannot change college,
// role, department or batch here.
router.put('/update-profile', authMiddleware, async (req, res) => {
  try {
    const { name, password, currentPassword, leaderboardOptIn } = req.body || {};

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (name !== undefined && name !== null && name !== '') {
      const nameError = validateName(name);
      if (nameError) return res.status(400).json({ error: nameError });
      user.name = name.trim();
    }
    if (typeof leaderboardOptIn === 'boolean') user.leaderboardOptIn = leaderboardOptIn;

    let passwordChanged = false;
    if (password) {
      const passwordError = validatePassword(password);
      if (passwordError) return res.status(400).json({ error: passwordError });

      if (typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, user.password))) {
        return res.status(401).json({ error: 'Current password is incorrect' });
      }

      user.password = await bcrypt.hash(password, BCRYPT_ROUNDS);
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      user.mustChangePassword = false;
      passwordChanged = true;
    }

    await user.save();

    res.json({
      message: 'Profile updated successfully',
      user: toUserResponse(user, req.college),
      // New token only when the password changed (old tokens are now invalid).
      ...(passwordChanged && { token: signToken(user) })
    });
  } catch (error) {
    console.error('Error updating profile:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
