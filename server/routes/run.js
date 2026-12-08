import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { executionLimiter } from '../middleware/rateLimits.js';
import { runProgram } from '../services/codeRunner.js';
import { AiError } from '../services/aiClient.js';

// POST /api/run  { code, language, inputs?: string[] } -> { mode, results }
// Free-form "Run" for the AI Tutor Lab editor: runs the program once per stdin input in
// the sandbox. Signed-in users only (each run spends the execution allowance).
const router = express.Router();

router.post('/', authMiddleware, executionLimiter, async (req, res) => {
  try {
    const { code, language, inputs } = req.body || {};
    if (inputs !== undefined && !Array.isArray(inputs)) return res.status(400).json({ error: 'inputs must be a list' });
    res.json(await runProgram({ code, language: String(language || ''), inputs }));
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message });
    console.error('Run error:', error.message);
    res.status(500).json({ error: 'Execution failed' });
  }
});

export default router;
