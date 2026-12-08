import express from 'express';
import mongoose from 'mongoose';
import Roadmap from '../models/Roadmap.js';
import Project from '../models/Project.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

const NODE_STATUSES = ['locked', 'unlocked', 'mastered'];

// Get all roadmaps for user and project
router.get('/:projectId', authMiddleware, async (req, res) => {
  try {
    const roadmaps = await Roadmap.find({ 
      userId: req.userId,
      projectId: req.params.projectId 
    }).sort({ createdAt: -1 });
    res.json(roadmaps);
  } catch (error) {
    console.error('Error fetching roadmaps:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create roadmap
router.post('/:projectId', authMiddleware, async (req, res) => {
  try {
    let { topic, nodes, links } = req.body;
    const projectId = req.params.projectId;
    
    if (typeof topic !== 'string' || !topic.trim() || topic.length > 200) {
      return res.status(400).json({ error: 'Topic is required (max 200 characters)' });
    }
    if (!mongoose.isValidObjectId(projectId)) {
      return res.status(400).json({ error: 'Invalid project id' });
    }
    // Roadmaps can only be attached to the caller's own projects.
    const ownsProject = await Project.exists({ _id: projectId, userId: req.userId });
    if (!ownsProject) {
      return res.status(404).json({ error: 'Project not found' });
    }
    
    // Parse if stringified
    if (typeof nodes === 'string') {
      try { nodes = JSON.parse(nodes); } catch (e) { nodes = []; }
    }
    if (typeof links === 'string') {
      try { links = JSON.parse(links); } catch (e) { links = []; }
    }
    
    // Ensure arrays
    nodes = Array.isArray(nodes) ? nodes : [];
    links = Array.isArray(links) ? links : [];
    
    // Clean and validate nodes
    const cleanNodes = nodes.map((node, idx) => ({
      id: String(node.id || idx + 1),
      label: String(node.label || 'Node'),
      type: String(node.type || 'concept'),
      status: String(node.status || 'locked'),
      ...(node.x != null && { x: Number(node.x) }),
      ...(node.y != null && { y: Number(node.y) })
    }));
    
    // Clean and validate links
    const cleanLinks = links.map(link => ({
      source: String(link.source || ''),
      target: String(link.target || '')
    })).filter(link => link.source && link.target);
    
    if (cleanNodes.length > 500 || cleanLinks.length > 1000) {
      return res.status(400).json({ error: 'Roadmap is too large' });
    }

    const roadmap = new Roadmap({
      userId: req.userId,
      projectId: projectId,
      topic,
      nodes: cleanNodes,
      links: cleanLinks
    });
    
    await roadmap.save();
    res.status(201).json(roadmap);
  } catch (error) {
    console.error('Create roadmap error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update roadmap node status
router.put('/:projectId/:id/nodes/:nodeId', authMiddleware, async (req, res) => {
  try {
    if (!NODE_STATUSES.includes(req.body?.status)) {
      return res.status(400).json({ error: 'status must be locked, unlocked or mastered' });
    }
    const roadmap = await Roadmap.findOne({ 
      _id: req.params.id, 
      userId: req.userId,
      projectId: req.params.projectId 
    });
    if (!roadmap) {
      return res.status(404).json({ error: 'Roadmap not found' });
    }
    
    const node = roadmap.nodes.find(n => n.id === req.params.nodeId);
    if (node) {
      node.status = req.body.status;
      await roadmap.save();
    }
    
    res.json(roadmap);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Generate challenges for a roadmap node
router.post('/:projectId/:id/nodes/:nodeId/challenges', authMiddleware, async (req, res) => {
  try {
    const { nodeLabel } = req.body;
    const roadmap = await Roadmap.findOne({ 
      _id: req.params.id, 
      userId: req.userId,
      projectId: req.params.projectId 
    });
    
    if (!roadmap) {
      return res.status(404).json({ error: 'Roadmap not found' });
    }
    
    // Return success - challenges will be generated on frontend
    res.json({ success: true, nodeLabel, roadmapId: roadmap._id });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
