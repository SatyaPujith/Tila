import express from 'express';
import Snippet from '../models/Snippet.js';
import { authMiddleware } from '../middleware/auth.js';
import { pick } from '../utils/validate.js';

const router = express.Router();

const SNIPPET_FIELDS = ['topic', 'title', 'code', 'language', 'explanation', 'tags', 'difficulty'];

// Get all snippets grouped by topic
router.get('/', authMiddleware, async (req, res) => {
  try {
    const snippets = await Snippet.find({ userId: req.userId }).sort({ createdAt: -1 });

    const grouped = snippets.reduce((acc, snippet) => {
      const topic = snippet.topic;
      if (!acc[topic]) {
        acc[topic] = [];
      }
      acc[topic].push(snippet);
      return acc;
    }, {});

    res.json(grouped);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Get snippets by topic
router.get('/topic/:topic', authMiddleware, async (req, res) => {
  try {
    const snippets = await Snippet.find({
      userId: req.userId,
      topic: req.params.topic
    }).sort({ createdAt: -1 });
    res.json(snippets);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Create snippet
router.post('/', authMiddleware, async (req, res) => {
  try {
    const fields = pick(req.body, SNIPPET_FIELDS);
    const snippet = new Snippet({
      ...fields,
      tags: Array.isArray(fields.tags) ? fields.tags : [],
      difficulty: fields.difficulty || 'Medium',
      userId: req.userId
    });

    await snippet.save();
    res.status(201).json(snippet);
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ error: 'Invalid snippet data' });
    res.status(500).json({ error: 'Server error' });
  }
});

// Update snippet
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const snippet = await Snippet.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      { $set: pick(req.body, SNIPPET_FIELDS) },
      { new: true, runValidators: true }
    );

    if (!snippet) {
      return res.status(404).json({ error: 'Snippet not found' });
    }

    res.json(snippet);
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ error: 'Invalid snippet data' });
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete snippet
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const snippet = await Snippet.findOneAndDelete({
      _id: req.params.id,
      userId: req.userId
    });

    if (!snippet) {
      return res.status(404).json({ error: 'Snippet not found' });
    }

    res.json({ message: 'Snippet deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Get all topics
router.get('/topics/list', authMiddleware, async (req, res) => {
  try {
    const topics = await Snippet.distinct('topic', { userId: req.userId });
    res.json(topics);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
