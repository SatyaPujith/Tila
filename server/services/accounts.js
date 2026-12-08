import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import User from '../models/User.js';
import Invitation from '../models/Invitation.js';
import { reserveSeat, releaseSeat } from './capacity.js';
import { generateShareCode } from '../utils/validate.js';
import { BCRYPT_ROUNDS, hashInviteToken, validateEmail, validateName } from '../routes/auth.js';

// Readable temporary password, e.g. "tila-7Gk2-Qp9x". Users must change it on first login.
export const generateTempPassword = () => {
  const part = () => crypto.randomBytes(3).toString('base64url').slice(0, 4);
  return `tila-${part()}-${part()}`;
};

export class AccountError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Creates an account inside a college, reserving a seat first.
 * Returns { user, tempPassword }.
 */
export const createCollegeAccount = async ({ college, role, name, email, department = '', batch = '', rollNumber = '', assignedDepartments = [], assignedBatches = [] }) => {
  const nameError = validateName(name);
  if (nameError) throw new AccountError(nameError);
  if (!validateEmail(email)) throw new AccountError(`Invalid email: ${email}`);
  const cleanEmail = email.trim().toLowerCase();
  if (await User.exists({ email: { $in: [cleanEmail, email.trim()] } })) {
    throw new AccountError(`An account already exists for ${cleanEmail}`, 409);
  }
  if (department && college.departments.length && !college.departments.includes(department)) {
    throw new AccountError(`Unknown department "${department}"`);
  }
  if (batch && college.batches.length && !college.batches.includes(batch)) {
    throw new AccountError(`Unknown batch "${batch}"`);
  }

  if (!(await reserveSeat(college._id, role))) {
    throw new AccountError(`${college.name} has reached its ${role} capacity`, 409);
  }

  const tempPassword = generateTempPassword();
  try {
    const user = await User.create({
      name: name.trim(),
      email: cleanEmail,
      password: await bcrypt.hash(tempPassword, BCRYPT_ROUNDS),
      role,
      collegeId: college._id,
      department,
      batch,
      rollNumber,
      assignedDepartments,
      assignedBatches,
      mustChangePassword: true,
      shareCode: generateShareCode()
    });
    return { user, tempPassword };
  } catch (error) {
    await releaseSeat(college._id, role);
    if (error.code === 11000) throw new AccountError(`An account already exists for ${cleanEmail}`, 409);
    throw error;
  }
};

/** Creates an invitation and returns the plain token (shown once). */
export const createInvitation = async ({ college, role, createdBy, email = '', department = '', batch = '', maxUses = 1, expiresInDays = 14, label = '' }) => {
  const token = crypto.randomBytes(24).toString('base64url');
  const invite = await Invitation.create({
    collegeId: college._id,
    role,
    tokenHash: hashInviteToken(token),
    email: email ? email.trim().toLowerCase() : '',
    department,
    batch,
    maxUses: Math.min(Math.max(Number(maxUses) || 1, 1), 5000),
    expiresAt: new Date(Date.now() + Math.min(Math.max(Number(expiresInDays) || 14, 1), 90) * 86400000),
    label,
    createdBy
  });
  return { invite, token };
};

export const inviteUrl = (token) => `${process.env.FRONTEND_URL || 'http://localhost:3000'}/join/${token}`;

// Minimal CSV parser (handles quoted fields and commas inside quotes).
export const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = String(text || '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field.trim()); field = ''; }
    else if (ch === '\n') { row.push(field.trim()); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field || row.length) { row.push(field.trim()); rows.push(row); }
  return rows.filter((r) => r.some((c) => c));
};
