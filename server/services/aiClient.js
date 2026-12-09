import AiUsageLog from '../models/AiUsageLog.js';

// Central server-side AI access. Every call is attributed to a user, college and
// feature in aiUsageLogs, which is what quotas and the usage dashboards read.

const UPSTREAM_TIMEOUT_MS = 90_000;

export class AiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

// Picks a model per feature. Override any of them in server/.env.
// Defaults are models that work on the free Gemini tier.
const DEFAULT_MODEL = 'gemini-flash-lite-latest';
const modelFor = (feature) => {
  const fallback = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const map = {
    tutor: process.env.GEMINI_MODEL_TUTOR,
    question_generation: process.env.GEMINI_MODEL_GENERATION,
    material_generation: process.env.GEMINI_MODEL_GENERATION,
    evaluation: process.env.GEMINI_MODEL_EVALUATION,
    code_conversion: process.env.GEMINI_MODEL_CONVERSION
  };
  return map[feature] || fallback;
};

// Tried in order when the chosen model is busy (503), over quota (429) or retired (404).
const fallbackModels = () => (process.env.GEMINI_FALLBACK_MODELS || 'gemini-flash-lite-latest,gemini-3.5-flash-lite,gemini-3-flash-preview,gemini-3.1-flash-lite')
  .split(',').map((s) => s.trim()).filter(Boolean);
const RETRYABLE = new Set([404, 429, 500, 503]);

const startOfMonth = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
};

// Throws AiError(429) when the college's monthly AI budget is used up.
export const checkCollegeQuota = async (college) => {
  if (!college || !college.aiMonthlyRequestBudget) return;
  const used = await AiUsageLog.countDocuments({
    collegeId: college._id,
    createdAt: { $gte: startOfMonth() },
    status: { $ne: 'rate_limited' }
  });
  if (used >= college.aiMonthlyRequestBudget) {
    throw new AiError('Your college has used its AI request budget for this month.', 429);
  }
};

export const isAiConfigured = () => Boolean(process.env.GEMINI_API_KEY);

/**
 * @returns {Promise<{ text: string, candidates: any[] }>}
 */
export const generate = async ({ prompt, systemInstruction, user = null, college = null, feature = 'tutor', json = false }) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AiError('AI is not configured on the server (GEMINI_API_KEY).', 503);

  const chain = [...new Set([modelFor(feature), ...fallbackModels()])];
  let lastError;
  for (const model of chain) {
    try {
      return await callModel({ model, apiKey, prompt, systemInstruction, user, college, feature, json });
    } catch (error) {
      lastError = error;
      if (!(error instanceof AiError) || !RETRYABLE.has(error.upstreamStatus)) throw error;
      console.warn(`Gemini model ${model} unavailable (${error.upstreamStatus}); trying the next one`);
    }
  }
  throw lastError;
};

const callModel = async ({ model, apiKey, prompt, systemInstruction, user, college, feature, json }) => {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const started = Date.now();
  const log = (status, usage = {}) => AiUsageLog.create({
    userId: user?._id || user?.id || null,
    collegeId: college?._id || user?.collegeId || null,
    role: user?.role || 'guest',
    feature,
    model,
    inputTokens: usage.promptTokenCount || 0,
    outputTokens: usage.candidatesTokenCount || 0,
    latencyMs: Date.now() - started,
    status
  }).catch((err) => console.error('AI usage log failed:', err.message));

  let upstream;
  try {
    upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        ...(systemInstruction && { systemInstruction: { parts: [{ text: systemInstruction }] } }),
        // Output is capped so one request can't burn a large share of the quota.
        generationConfig: { maxOutputTokens: Number(process.env.GEMINI_MAX_OUTPUT_TOKENS || 8192), ...(json && { responseMimeType: 'application/json' }) }
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });
  } catch (error) {
    log('error');
    throw new AiError('AI request timed out or failed. Please try again.', 504);
  }

  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    const message = data?.error?.message || `AI provider error (${upstream.status})`;
    console.error('Gemini error:', upstream.status, message);
    log(upstream.status === 429 ? 'rate_limited' : 'error');
    const err = upstream.status === 429
      ? new AiError(`429 RESOURCE_EXHAUSTED: ${message}`, 429)
      : new AiError(upstream.status === 503 ? 'The AI service is busy right now. Please try again in a moment.' : 'AI provider error. Please try again.', upstream.status === 503 ? 503 : 502);
    err.upstreamStatus = upstream.status;
    throw err;
  }

  log('ok', data.usageMetadata);
  const candidates = data.candidates || [];
  const text = candidates[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  return { text, candidates };
};

// Parses JSON out of a model reply, tolerating ```json fences.
export const parseJson = (text) => {
  const cleaned = String(text || '').replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new AiError('AI returned an unreadable response. Please try again.', 502);
  }
};
