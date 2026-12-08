import crypto from 'crypto';

// Copy only the listed keys from a request body. Prevents clients from setting
// fields like userId, _id, xp or role through mass assignment.
export const pick = (source, keys) => {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      out[key] = source[key];
    }
  }
  return out;
};

export const isNonEmptyString = (value, maxLength = Infinity) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;

export const optionalString = (value, maxLength) =>
  value === undefined || value === null || (typeof value === 'string' && value.length <= maxLength);

export const isStringArray = (value, maxItems, maxItemLength) =>
  Array.isArray(value) &&
  value.length <= maxItems &&
  value.every((v) => typeof v === 'string' && v.length <= maxItemLength);

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const DIFFICULTIES = ['Easy', 'Medium', 'Hard'];

export const DIFFICULTY_POINTS = { Easy: 10, Medium: 30, Hard: 60 };

export const generateShareCode = () => crypto.randomBytes(9).toString('base64url');
