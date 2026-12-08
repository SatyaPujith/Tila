import express from 'express';
import CommunityPost from '../models/CommunityPost.js';
import User from '../models/User.js';
import { authMiddleware } from '../middleware/auth.js';
import { isNonEmptyString, optionalString, isStringArray } from '../utils/validate.js';

const router = express.Router();

const LIMITS = { title: 200, description: 5000, code: 50000, language: 30, tags: 10, tag: 30 };

// Returns an error message, or null when the post body is valid.
// `partial` allows omitted fields (for updates).
const validatePost = (body, partial = false) => {
  const { title, description, code, language, tags } = body || {};
  if (partial ? !optionalString(title, LIMITS.title) : !isNonEmptyString(title, LIMITS.title)) {
    return `Title is required (max ${LIMITS.title} characters)`;
  }
  if (!optionalString(description, LIMITS.description)) return `Description must be at most ${LIMITS.description} characters`;
  if (!optionalString(code, LIMITS.code)) return `Code must be at most ${LIMITS.code} characters`;
  if (!optionalString(language, LIMITS.language)) return 'Invalid language';
  if (tags !== undefined && tags !== null && !isStringArray(tags, LIMITS.tags, LIMITS.tag)) {
    return `Tags must be up to ${LIMITS.tags} strings of at most ${LIMITS.tag} characters`;
  }
  return null;
};

// Feed responses don't expose who liked or forked a post.
const PUBLIC_POST_FIELDS = '-likedBy -forkedBy';

// Get all community posts (public)
router.get('/', async (req, res) => {
  try {
    const posts = await CommunityPost.find()
      .select(PUBLIC_POST_FIELDS)
      .sort({ createdAt: -1 })
      .limit(50);
    res.json(posts);
  } catch (error) {
    console.error('Error fetching posts:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get posts by tag
router.get('/tag/:tag', async (req, res) => {
  try {
    const posts = await CommunityPost.find({ tags: req.params.tag })
      .select(PUBLIC_POST_FIELDS)
      .sort({ createdAt: -1 })
      .limit(50);
    res.json(posts);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Get user's posts
router.get('/my-posts', authMiddleware, async (req, res) => {
  try {
    const posts = await CommunityPost.find({ userId: req.userId })
      .select(PUBLIC_POST_FIELDS)
      .sort({ createdAt: -1 });
    res.json(posts);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single post
router.get('/:id', async (req, res) => {
  try {
    const post = await CommunityPost.findById(req.params.id).select(PUBLIC_POST_FIELDS);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }
    res.json(post);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Create post
router.post('/', authMiddleware, async (req, res) => {
  try {
    const validationError = validatePost(req.body);
    if (validationError) return res.status(400).json({ error: validationError });

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const { title, description, code, language, tags } = req.body;
    const post = new CommunityPost({
      userId: req.userId,
      author: user.name || 'Anonymous',
      title: title.trim(),
      description,
      code,
      language,
      tags: tags || []
    });

    await post.save();
    res.status(201).json(post);
  } catch (error) {
    console.error('Error creating post:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update post
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const validationError = validatePost(req.body, true);
    if (validationError) return res.status(400).json({ error: validationError });

    const post = await CommunityPost.findOne({ _id: req.params.id, userId: req.userId });
    if (!post) {
      return res.status(404).json({ error: 'Post not found or unauthorized' });
    }

    const { title, description, code, language, tags } = req.body;
    post.title = title || post.title;
    post.description = description || post.description;
    post.code = code || post.code;
    post.language = language || post.language;
    post.tags = tags || post.tags;

    await post.save();
    res.json(post);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete post
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const post = await CommunityPost.findOneAndDelete({ _id: req.params.id, userId: req.userId });
    if (!post) {
      return res.status(404).json({ error: 'Post not found or unauthorized' });
    }
    res.json({ message: 'Post deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Like / unlike post. Atomic updates so likes can't be inflated by racing requests.
router.post('/:id/like', authMiddleware, async (req, res) => {
  try {
    const exists = await CommunityPost.exists({ _id: req.params.id });
    if (!exists) {
      return res.status(404).json({ error: 'Post not found' });
    }

    let post = await CommunityPost.findOneAndUpdate(
      { _id: req.params.id, likedBy: { $ne: req.userId } },
      { $addToSet: { likedBy: req.userId }, $inc: { likes: 1 } },
      { new: true }
    );
    let liked = true;

    if (!post) {
      post = await CommunityPost.findOneAndUpdate(
        { _id: req.params.id, likedBy: req.userId },
        { $pull: { likedBy: req.userId }, $inc: { likes: -1 } },
        { new: true }
      );
      liked = false;
    }

    res.json({ likes: Math.max(0, post?.likes || 0), liked });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Fork post (copy to user's snippets)
router.post('/:id/fork', authMiddleware, async (req, res) => {
  try {
    let post = await CommunityPost.findOneAndUpdate(
      { _id: req.params.id, forkedBy: { $ne: req.userId } },
      { $addToSet: { forkedBy: req.userId }, $inc: { forks: 1 } },
      { new: true }
    );
    if (!post) post = await CommunityPost.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    res.json({
      forked: true,
      forks: post.forks,
      snippet: {
        title: `Forked: ${post.title}`,
        code: post.code,
        language: post.language,
        explanation: post.description,
        tags: [...(post.tags || []), 'forked']
      }
    });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
