import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import dotenv from 'dotenv';

import authRoutes from './routes/auth.js';
import projectRoutes from './routes/projects.js';
import challengeRoutes from './routes/challenges.js';
import chatRoutes from './routes/chats.js';
import roadmapRoutes from './routes/roadmaps.js';
import snippetRoutes from './routes/snippets.js';
import chatHistoryRoutes from './routes/chatHistory.js';
import communityRoutes from './routes/community.js';
import profileRoutes from './routes/profile.js';
import aiRoutes from './routes/ai.js';
import adminRoutes from './routes/admin.js';
import collegeRoutes from './routes/college.js';
import questionRoutes from './routes/questions.js';
import submissionRoutes from './routes/submissions.js';
import assessmentRoutes from './routes/assessments.js';
import materialRoutes from './routes/materials.js';
import leaderboardRoutes from './routes/leaderboard.js';
import studentRoutes from './routes/student.js';
import mediaRoutes from './routes/media.js';
import runRoutes from './routes/run.js';
import codeforcesRoutes from './routes/codeforces.js';
import globalBankRoutes from './routes/globalBank.js';
import { apiLimiter } from './middleware/rateLimits.js';
import { sweepAssessments } from './services/assessmentService.js';
import { executionMode } from './services/codeRunner.js';

dotenv.config({ path: './.env' });

// --- Fail fast on missing or weak configuration ---
const fatal = (message) => {
  console.error(`❌ ${message}`);
  process.exit(1);
};
if (!process.env.MONGODB_URI) fatal('MONGODB_URI is not set.');
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  fatal('JWT_SECRET must be set and at least 32 characters long.');
}
// This value was published in an old .env.example and must never be used.
if (process.env.JWT_SECRET === '015e13f260d7937831541fcf0f22aee4') {
  fatal('JWT_SECRET is the public example value. Generate a new one.');
}
if (!process.env.GEMINI_API_KEY) console.warn('⚠️  GEMINI_API_KEY is not set; AI features will return 503.');
const IS_PROD = process.env.NODE_ENV === 'production';
if (IS_PROD) {
  // Without these the deployed app can't work (browser blocked by CORS, or no real grading).
  if (!process.env.CORS_ORIGIN) fatal('CORS_ORIGIN must be set in production (your frontend URL, e.g. https://tila-ai.vercel.app).');
  if (!process.env.ONLINECOMPILER_API_KEY && !process.env.JUDGE0_URL) {
    console.warn('⚠️  No code-execution sandbox configured (ONLINECOMPILER_API_KEY or JUDGE0_URL). Run and Submit will fail until one is set.');
  }
}

// CORS_ORIGIN: comma-separated list of allowed frontend origins, e.g.
// "https://tila-ai.vercel.app,http://localhost:3000". "*" is not accepted.
const DEFAULT_DEV_ORIGINS = ['http://localhost:3000', 'http://localhost:5173'];
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map(o => o.trim().replace(/\/$/, ''))
  .filter(o => o && o !== '*');
if (allowedOrigins.length === 0) {
  console.warn(`⚠️  CORS_ORIGIN not set; allowing only local dev origins: ${DEFAULT_DEV_ORIGINS.join(', ')}`);
  allowedOrigins.push(...DEFAULT_DEV_ORIGINS);
}

const app = express();

// Behind Render/Heroku/etc. the client IP comes from X-Forwarded-For (needed for rate limiting).
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(helmet());
// gzip JSON responses (question lists, dashboards, projects) to cut transfer time.
app.use(compression({ threshold: 1024 }));
// Log slow requests so remaining bottlenecks are visible in the server console.
const SLOW_MS = Number(process.env.SLOW_REQUEST_MS || 800);
app.use((req, res, next) => {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    if (ms > SLOW_MS) console.warn(`🐢 ${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${Math.round(ms)}ms`);
  });
  next();
});
app.use(cors({
  origin: (origin, callback) => {
    // Requests without an Origin header (curl, server-to-server, health checks) are allowed;
    // they can't carry a user's browser session because auth is a bearer token, not a cookie.
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600
}));
app.use('/api', apiLimiter);
// Projects carry uploaded document text, so the body limit is generous but bounded.
app.use(express.json({ limit: '10mb' }));
// Defense in depth against NoSQL operator injection: request data may never carry
// MongoDB operators ({"$ne": ...}) or dotted paths as object keys. Routes validate
// types too; this catches anything they miss.
const stripOperators = (value, depth = 0) => {
  if (depth > 20 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) { value.forEach((v, i) => { value[i] = stripOperators(v, depth + 1); }); return value; }
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') delete value[key];
    else value[key] = stripOperators(value[key], depth + 1);
  }
  return value;
};
app.use((req, res, next) => {
  if (req.body && typeof req.body === 'object') stripOperators(req.body);
  if (req.query && typeof req.query === 'object') stripOperators(req.query);
  next();
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/challenges', challengeRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/roadmaps', roadmapRoutes);
app.use('/api/snippets', snippetRoutes);
app.use('/api/chat-history', chatHistoryRoutes);
app.use('/api/community', communityRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/college', collegeRoutes);
app.use('/api/questions', questionRoutes);
app.use('/api/submissions', submissionRoutes);
app.use('/api/assessments', assessmentRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/run', runRoutes);
app.use('/api/codeforces', codeforcesRoutes);
app.use('/api/global-bank', globalBankRoutes);

// Health check (also tells the UI how code is executed)
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', execution: executionMode(), serverTime: new Date() });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Central error handler: never leak stack traces or internal messages to clients.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid id' });
  }
  console.error('Unhandled error:', err.message);
  res.status(500).json({ error: 'Server error' });
});

// MongoDB Connection
// Keep a warm connection pool so parallel dashboard queries don't wait for sockets.
mongoose.connect(process.env.MONGODB_URI, { maxPoolSize: Number(process.env.MONGO_POOL_SIZE || 50), minPoolSize: 5 })
  .then(() => {
    console.log('✅ Connected to MongoDB');
    const PORT = process.env.PORT || 5000;
    const server = app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`   Allowed origins: ${allowedOrigins.join(', ')}`);
      console.log(`   Code execution: ${{ onlinecompiler: 'onlinecompiler.io sandbox', judge0: 'Judge0 sandbox' }[executionMode()] || (executionMode() === 'ai-simulated' ? 'AI-simulated (development only)' : 'NOT CONFIGURED (set ONLINECOMPILER_API_KEY)')}`);
    });
    // Auto-submit expired assessment attempts and retry pending evaluations.
    const sweepMs = Number(process.env.ASSESSMENT_SWEEP_MS || 30_000);
    setInterval(() => sweepAssessments().catch((err) => console.error('Assessment sweep failed:', err.message)), sweepMs).unref();

    // Hosts (Render, Railway, Docker) send SIGTERM on every deploy: finish in-flight
    // requests (e.g. a submission being graded) before exiting.
    const shutdown = (signal) => {
      console.log(`${signal} received, shutting down...`);
      server.close(() => mongoose.connection.close(false).finally(() => process.exit(0)));
      setTimeout(() => process.exit(0), 25_000).unref();
    };
    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));
  })
  .catch((error) => {
    fatal(`MongoDB connection error: ${error.message}`);
  });
