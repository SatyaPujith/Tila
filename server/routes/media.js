import express from 'express';
import crypto from 'crypto';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import Media from '../models/Media.js';
import { authMiddleware } from '../middleware/auth.js';
import { authorize } from '../middleware/permissions.js';

// Image upload (staff) and public serving.
//
// Serving is unauthenticated because <img> tags can't send our bearer token. Keys
// are 128-bit random values, so an image can only be fetched by someone who has
// the question/material that embeds it.

const router = express.Router();

const MAX_BYTES = Number(process.env.MEDIA_MAX_BYTES || 3 * 1024 * 1024);
// SVG is deliberately not accepted (it can carry scripts).
const ALLOWED = {
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/gif': [0x47, 0x49, 0x46, 0x38],
  'image/webp': [0x52, 0x49, 0x46, 0x46]
};

// Checks the real file signature, not just the declared type.
const sniff = (buf) => {
  const mime = Object.entries(ALLOWED).find(([, sig]) => sig.every((b, i) => buf[i] === b))?.[0] || null;
  // RIFF is also used by WAV/AVI; WebP has "WEBP" at bytes 8-11.
  if (mime === 'image/webp' && buf.slice(8, 12).toString('ascii') !== 'WEBP') return null;
  return mime;
};

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Number(process.env.MEDIA_UPLOADS_PER_HOUR || 600),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => (req.userId ? `user:${req.userId}` : `ip:${ipKeyGenerator(req.ip)}`),
  message: { error: 'Too many image uploads. Please try again later.' }
});

export const mediaUrl = (key) => `/api/media/${key}`;

// POST /api/media  { data: "<base64 or data: URL>" } -> { url, key }
router.post('/', authMiddleware, authorize('questions:create', 'materials:create'), uploadLimiter, async (req, res) => {
  try {
    let raw = req.body?.data;
    if (typeof raw !== 'string' || !raw) return res.status(400).json({ error: 'Image data is required' });
    const m = raw.match(/^data:([^;,]+);base64,(.*)$/s);
    if (m) raw = m[2];
    const buf = Buffer.from(raw, 'base64');
    if (!buf.length) return res.status(400).json({ error: 'Empty image' });
    if (buf.length > MAX_BYTES) return res.status(413).json({ error: `Image is larger than ${Math.round(MAX_BYTES / 1024 / 1024)} MB` });
    const mime = sniff(buf);
    if (!mime) return res.status(415).json({ error: 'Only PNG, JPEG, GIF and WebP images are supported' });

    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const collegeId = req.user.collegeId || null;
    // The same image uploaded twice (e.g. re-importing a document) is stored once.
    const existing = await Media.findOne({ sha256, collegeId }).select('key').lean();
    if (existing) return res.json({ key: existing.key, url: mediaUrl(existing.key) });

    const key = crypto.randomBytes(16).toString('hex');
    await Media.create({ key, collegeId, uploadedBy: req.user._id, mime, size: buf.length, sha256, data: buf });
    res.status(201).json({ key, url: mediaUrl(key) });
  } catch (error) {
    console.error('Media upload error:', error.message);
    res.status(500).json({ error: 'Upload failed' });
  }
});

// GET /api/media/:key -> image bytes (immutable, cached by browsers/CDNs for a year)
router.get('/:key', async (req, res) => {
  try {
    if (!/^[a-f0-9]{32}$/.test(req.params.key)) return res.status(404).end();
    if (req.headers['if-none-match'] === `"${req.params.key}"`) return res.status(304).end();
    const media = await Media.findOne({ key: req.params.key }).select('mime data').lean();
    if (!media) return res.status(404).end();
    res.set({
      'Content-Type': media.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: `"${req.params.key}"`,
      // The frontend is on another origin (Vercel); allow it to embed the image.
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'"
    });
    res.send(Buffer.from(media.data.buffer || media.data));
  } catch (error) {
    res.status(500).end();
  }
});

export default router;
