import express from 'express';
import mongoose from 'mongoose';
import ChatHistory from '../models/ChatHistory.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

const ALLOWED_ROLES = ['user', 'model', 'assistant'];

const cleanMessages = (messages) => (Array.isArray(messages) ? messages : []).map(msg => {
  const role = String(msg?.role || 'user').toLowerCase();
  return {
    role: ALLOWED_ROLES.includes(role) ? role : 'user',
    text: String(msg?.text || msg?.content || ''),
    timestamp: msg?.timestamp && !isNaN(new Date(msg.timestamp)) ? new Date(msg.timestamp) : new Date()
  };
});

const cleanTitle = (title, fallback = 'Chat Session') =>
  (typeof title === 'string' && title.trim() ? title : fallback).slice(0, 200);

// Get all chat histories
router.get('/', authMiddleware, async (req, res) => {
  try {
    const histories = await ChatHistory.find({ userId: req.userId })
      .sort({ updatedAt: -1 })
      .select('title createdAt updatedAt messages');
    res.json(histories);
  } catch (error) {
    console.error('Get chat histories error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single chat history
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const history = await ChatHistory.findOne({
      _id: req.params.id,
      userId: req.userId
    });
    if (!history) {
      return res.status(404).json({ error: 'Chat history not found' });
    }
    res.json(history);
  } catch (error) {
    console.error('Get chat history error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create chat history
router.post('/', authMiddleware, async (req, res) => {
  try {
    const { title, messages } = req.body || {};
    const history = new ChatHistory({
      userId: req.userId,
      title: cleanTitle(title),
      messages: cleanMessages(messages)
    });

    await history.save();
    res.status(201).json(history);
  } catch (error) {
    console.error('Create chat history error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update chat history
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { messages, title } = req.body || {};

    if (!mongoose.isValidObjectId(req.params.id)) {
      // Not a database id: it's a temporary id from the frontend, so create a new history.
      const history = new ChatHistory({
        userId: req.userId,
        title: cleanTitle(title, String(messages?.[0]?.text || '').substring(0, 50) || 'Chat Session'),
        messages: cleanMessages(messages)
      });
      await history.save();
      return res.status(201).json(history);
    }

    const updateData = { updatedAt: new Date() };
    if (messages !== undefined) updateData.messages = cleanMessages(messages);
    if (title !== undefined) updateData.title = cleanTitle(title);

    const history = await ChatHistory.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      { $set: updateData },
      { new: true, runValidators: false }
    );

    if (!history) {
      return res.status(404).json({ error: 'Chat history not found' });
    }
    res.json(history);
  } catch (error) {
    console.error('Update chat history error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete chat history
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const history = await ChatHistory.findOneAndDelete({
      _id: req.params.id,
      userId: req.userId
    });

    if (!history) {
      return res.status(404).json({ error: 'Chat history not found' });
    }
    res.json({ message: 'Chat history deleted' });
  } catch (error) {
    console.error('Delete chat history error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
