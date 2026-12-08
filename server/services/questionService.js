import Question, { LANGUAGES, TOPICS } from '../models/Question.js';
import TestCase from '../models/TestCase.js';
import QuestionVersion from '../models/QuestionVersion.js';

const DIFFICULTIES = ['Easy', 'Medium', 'Hard'];
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const strList = (v, maxItems, maxLen) =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, maxLen)).slice(0, maxItems) : undefined;

// Validates the editable fields of a question. Returns { fields, error }.
export const cleanQuestionFields = (body = {}, partial = false) => {
  const f = {};
  if (body.title !== undefined || !partial) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.length > 200) return { error: 'Title is required (max 200 characters)' };
    f.title = body.title.trim();
  }
  if (body.statement !== undefined || !partial) {
    if (typeof body.statement !== 'string' || !body.statement.trim() || body.statement.length > 20000) return { error: 'Problem statement is required (max 20000 characters)' };
    f.statement = body.statement;
  }
  for (const key of ['inputFormat', 'outputFormat', 'constraints', 'subtopic', 'timeComplexity', 'spaceComplexity', 'source']) {
    const v = str(body[key], 5000);
    if (v !== undefined) f[key] = v;
  }
  if (body.editorial !== undefined) f.editorial = str(body.editorial, 30000) ?? '';
  if (body.referenceSolution !== undefined) f.referenceSolution = str(body.referenceSolution, 50000) ?? '';
  if (body.referenceLanguage !== undefined) {
    if (!LANGUAGES.includes(body.referenceLanguage)) return { error: 'Invalid reference language' };
    f.referenceLanguage = body.referenceLanguage;
  }
  if (body.topic !== undefined) {
    if (typeof body.topic !== 'string' || !body.topic.trim() || body.topic.length > 60) return { error: 'Invalid topic' };
    f.topic = body.topic.trim();
  }
  if (body.difficulty !== undefined) {
    if (!DIFFICULTIES.includes(body.difficulty)) return { error: 'difficulty must be Easy, Medium or Hard' };
    f.difficulty = body.difficulty;
  }
  if (body.languages !== undefined) {
    const langs = strList(body.languages, 10, 20)?.filter((l) => LANGUAGES.includes(l));
    if (!langs?.length) return { error: 'Choose at least one supported language' };
    f.languages = langs;
  }
  const tags = strList(body.companyTags, 20, 40);
  if (tags) f.companyTags = tags;
  const hints = strList(body.hints, 10, 1000);
  if (hints) f.hints = hints;
  if (body.samples !== undefined) {
    if (!Array.isArray(body.samples) || body.samples.length > 10) return { error: 'samples must be a list (max 10)' };
    f.samples = body.samples.map((s) => ({
      input: String(s?.input ?? '').slice(0, 5000),
      output: String(s?.output ?? '').slice(0, 5000),
      explanation: String(s?.explanation ?? '').slice(0, 2000)
    }));
  }
  if (body.starterCode !== undefined) {
    if (typeof body.starterCode !== 'object' || body.starterCode === null) return { error: 'starterCode must be an object' };
    f.starterCode = Object.fromEntries(Object.entries(body.starterCode)
      .filter(([lang, code]) => LANGUAGES.includes(lang) && typeof code === 'string')
      .map(([lang, code]) => [lang, code.slice(0, 20000)]));
  }
  return { fields: f };
};

export const cleanTests = (tests) => {
  if (!Array.isArray(tests)) return { error: 'tests must be a list' };
  if (tests.length > 50) return { error: 'At most 50 test cases' };
  const cleaned = tests.map((t, i) => ({
    input: String(t?.input ?? '').slice(0, 100000),
    expectedOutput: String(t?.expectedOutput ?? t?.output ?? '').slice(0, 100000),
    hidden: t?.hidden !== false,
    order: i
  }));
  return { tests: cleaned };
};

export const replaceTests = async (questionId, tests) => {
  await TestCase.deleteMany({ questionId });
  if (tests.length) await TestCase.insertMany(tests.map((t) => ({ ...t, questionId })));
};

export const getTests = (questionId, { includeHidden = true } = {}) =>
  TestCase.find({ questionId, ...(includeHidden ? {} : { hidden: false }) }).sort({ order: 1 }).lean();

// Tests used for "Run": visible test cases, or the samples when there are none.
export const sampleTests = async (question) => {
  const visible = await getTests(question._id, { includeHidden: false });
  if (visible.length) return visible;
  return (question.samples || []).map((s) => ({ input: s.input, expectedOutput: s.output, hidden: false }));
};

export const snapshotVersion = async (question, editedBy) => {
  const snapshot = question.toObject();
  delete snapshot._id;
  await QuestionVersion.create({ questionId: question._id, version: question.version, snapshot, editedBy });
};

// Fields safe to show students. Never includes reference solution or tests.
export const toStudentQuestion = (q) => ({
  id: q._id,
  title: q.title,
  statement: q.statement,
  inputFormat: q.inputFormat,
  outputFormat: q.outputFormat,
  constraints: q.constraints,
  samples: q.samples,
  topic: q.topic,
  subtopic: q.subtopic,
  difficulty: q.difficulty,
  languages: q.languages,
  companyTags: q.companyTags,
  hints: q.hints,
  starterCode: q.starterCode instanceof Map ? Object.fromEntries(q.starterCode) : (q.starterCode || {}),
  scope: q.tenantId ? 'college' : 'global',
  timeComplexity: q.timeComplexity,
  spaceComplexity: q.spaceComplexity
});

export const toSummary = (q) => ({
  id: q._id,
  title: q.title,
  topic: q.topic,
  difficulty: q.difficulty,
  companyTags: q.companyTags,
  scope: q.tenantId ? 'college' : 'global',
  status: q.status,
  aiGenerated: q.aiGenerated,
  createdBy: q.createdBy,
  updatedAt: q.updatedAt,
  audience: q.audience
});

export { TOPICS, LANGUAGES, Question };
