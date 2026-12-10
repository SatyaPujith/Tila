import express from 'express';
import Project from '../models/Project.js';
import { authMiddleware } from '../middleware/auth.js';
import { pick } from '../utils/validate.js';

const router = express.Router();

// Fields a client is allowed to set on a project. userId, _id, createdAt are server-owned.
const PROJECT_FIELDS = [
  'title', 'description', 'files', 'messages', 'code', 'language',
  'snippets', 'editorFiles', 'challenges', 'roadmaps'
];
const SNIPPET_FIELDS = ['id', 'title', 'code', 'language', 'explanation', 'tags', 'createdAt', 'complexity'];

// Roadmap documents from the separate Roadmap collection use `topic`; the
// embedded copy uses `title`. A single object (older clients) is wrapped into
// an array — older Mongoose versions fail to cast a bare object into a
// document array ("Cast to embedded failed ... at path roadmaps").
const cleanRoadmaps = (input) => {
  const list = Array.isArray(input) ? input : (input && typeof input === 'object' ? [input] : []);
  return list.map(roadmap => {
    const nodes = Array.isArray(roadmap?.nodes) ? roadmap.nodes : [];
    const links = Array.isArray(roadmap?.links) ? roadmap.links : [];
    return {
      id: String(roadmap?.id || roadmap?._id || ''),
      title: String(roadmap?.title || roadmap?.topic || ''),
      description: String(roadmap?.description || ''),
      nodes: nodes.map(n => ({
        id: String(n?.id || ''),
        label: String(n?.label || ''),
        type: String(n?.type || 'concept'),
        status: String(n?.status || 'locked')
      })),
      links: links.map(l => ({
        source: String(l?.source || ''),
        target: String(l?.target || '')
      })),
      progress: Number(roadmap?.progress) || 0
    };
  });
};

// Get all projects for user
router.get('/', authMiddleware, async (req, res) => {
  try {
    const projects = await Project.find({ userId: req.userId }).sort({ lastEdited: -1 });
    res.json(projects);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Get single project
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const project = await Project.findOne({ _id: req.params.id, userId: req.userId });
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    res.json(project);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Create project
router.post('/', authMiddleware, async (req, res) => {
  try {
    const fields = pick(req.body, PROJECT_FIELDS);
    if (typeof fields.title !== 'string' || !fields.title.trim() || fields.title.length > 200) {
      return res.status(400).json({ error: 'Project title is required (max 200 characters)' });
    }
    if (fields.roadmaps !== undefined) fields.roadmaps = cleanRoadmaps(fields.roadmaps);

    const project = new Project({ ...fields, userId: req.userId });
    await project.save();
    res.status(201).json(project);
  } catch (error) {
    console.error('Create project error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update project
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const fields = pick(req.body, PROJECT_FIELDS);
    if (fields.title !== undefined && (typeof fields.title !== 'string' || fields.title.length > 200)) {
      return res.status(400).json({ error: 'Invalid project title' });
    }
    if (fields.roadmaps !== undefined) fields.roadmaps = cleanRoadmaps(fields.roadmaps);

    const project = await Project.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      { $set: { ...fields, lastEdited: new Date() } },
      { new: true, runValidators: false }
    );

    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    res.json(project);
  } catch (error) {
    console.error('Update project error:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete project
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const project = await Project.findOneAndDelete({ _id: req.params.id, userId: req.userId });
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    res.json({ message: 'Project deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Save snippet to project
router.post('/:id/snippets', authMiddleware, async (req, res) => {
  try {
    const project = await Project.findOne({ _id: req.params.id, userId: req.userId });
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    project.snippets.push(pick(req.body, SNIPPET_FIELDS));
    project.lastEdited = new Date();
    await project.save();

    res.status(201).json(project);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
