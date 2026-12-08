import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import jwt from 'jsonwebtoken';

// Note: the default MemoryStore is per-process. If the backend runs on more than
// one instance, switch to a shared store (e.g. Redis) so limits apply globally.
//
// A whole college campus usually reaches the internet through ONE public IP, so
// limits are counted per signed-in user wherever possible, never only per IP.

const byUserOrIp = (req) => (req.userId ? `user:${req.userId}` : `ip:${ipKeyGenerator(req.ip)}`);

// The API-wide limiter runs before authentication. It reads the user id from a
// validly signed token (no database lookup); invalid tokens count against the IP.
const tokenUserId = (req) => {
  if (req._rlUser !== undefined) return req._rlUser;
  const header = req.headers.authorization || '';
  let id = null;
  if (header.startsWith('Bearer ')) {
    try { id = jwt.verify(header.slice(7).trim(), process.env.JWT_SECRET, { algorithms: ['HS256'] }).userId || null; } catch { id = null; }
  }
  req._rlUser = id;
  return id;
};

const base = {
  standardHeaders: 'draft-8',
  legacyHeaders: false,
};

// Whole API: coarse protection against floods. Per user when signed in; anonymous
// traffic (login page, invitations, public profiles) shares a larger per-IP budget.
export const apiLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: (req) => (tokenUserId(req) ? Number(process.env.API_RATE_LIMIT_PER_MIN || 600) : Number(process.env.API_ANON_RATE_LIMIT_PER_MIN || 3000)),
  keyGenerator: (req) => (tokenUserId(req) ? `user:${tokenUserId(req)}` : `ip:${ipKeyGenerator(req.ip)}`),
  // Images and the health check are cheap and cached; they don't count.
  skip: (req) => req.method === 'GET' && (req.path.startsWith('/media/') || req.path === '/health'),
  message: { error: 'Too many requests. Please slow down.' },
});

const emailKey = (req) => String(req.body?.email || '').trim().toLowerCase().slice(0, 200);

// Login / register, per account: 10 failed attempts per email per 15 minutes.
// One student's wrong passwords never block their classmates.
export const authLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => (emailKey(req) ? `email:${emailKey(req)}` : `ip:${ipKeyGenerator(req.ip)}`),
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' },
});

// Login / register, per IP: a generous cap against password spraying from one address
// (high enough for a whole campus behind one IP).
export const authIpLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_FAILURES_PER_IP || 300),
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip)}`,
  message: { error: 'Too many login attempts from this network. Please try again in 15 minutes.' },
});

// AI endpoints: these spend paid API quota, so they get per-user (or per-IP for guests) limits.
export const aiMinuteLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: (req) => (req.userId ? 20 : 5),
  keyGenerator: byUserOrIp,
  message: { error: { message: 'AI request limit reached for this minute. Please wait a moment and try again.' } },
});

export const aiDailyLimiter = rateLimit({
  ...base,
  windowMs: 24 * 60 * 60 * 1000,
  limit: (req) => (req.userId ? 300 : 30),
  keyGenerator: byUserOrIp,
  message: { error: { message: 'Daily AI request limit reached. Sign in for a higher limit, or try again tomorrow.' } },
});

// Code runs / submissions: per user, protects the execution sandbox.
export const executionLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: Number(process.env.EXECUTION_RATE_LIMIT_PER_MIN || 12),
  keyGenerator: byUserOrIp,
  message: { error: 'Too many code runs. Please wait a minute and try again.' },
});

// Lecturer AI generation: smaller budget, bigger prompts.
export const generationLimiter = rateLimit({
  ...base,
  windowMs: 60 * 60 * 1000,
  limit: Number(process.env.GENERATION_RATE_LIMIT_PER_HOUR || 40),
  keyGenerator: byUserOrIp,
  message: { error: 'AI generation limit reached for this hour.' },
});
