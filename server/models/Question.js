import mongoose from 'mongoose';
import { onSchemaWrite, cacheDelPrefix } from '../services/cache.js';

export const QUESTION_STATUSES = ['draft', 'approved', 'published', 'archived'];
export const LANGUAGES = ['python', 'javascript', 'java', 'cpp', 'c'];
export const TOPICS = [
  'Arrays', 'Strings', 'Searching and Sorting', 'Hashing', 'Two Pointers', 'Sliding Window',
  'Linked Lists', 'Stacks and Queues', 'Binary Trees', 'Binary Search Trees', 'Heaps',
  'Recursion and Backtracking', 'Greedy Algorithms', 'Dynamic Programming', 'Graphs',
  'Tries', 'Bit Manipulation', 'Mathematics'
];

const sampleSchema = new mongoose.Schema({
  input: { type: String, default: '' },
  output: { type: String, default: '' },
  explanation: { type: String, default: '' }
}, { _id: false });

const questionSchema = new mongoose.Schema({
  // null = global TILA bank; otherwise the owning college.
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', default: null, index: true },
  visibility: { type: String, enum: ['global', 'college'], required: true },
  status: { type: String, enum: QUESTION_STATUSES, default: 'draft' },
  slug: { type: String, default: '' }, // stable id for seeded global questions, e.g. DSA_ARRAY_001

  // Question type: 'coding' or 'mcq'
  type: { type: String, enum: ['coding', 'mcq'], default: 'coding' },

  title: { type: String, required: true, trim: true },
  statement: { type: String, required: true },
  
  // Coding question fields
  inputFormat: { type: String, default: '' },
  outputFormat: { type: String, default: '' },
  constraints: { type: String, default: '' },
  samples: { type: [sampleSchema], default: [] },

  // MCQ fields
  options: { type: [String], default: [] }, // Array of option texts
  correctOption: { type: Number, default: null }, // Index of correct option (0-based)
  explanation: { type: String, default: '' }, // Explanation for the correct answer

  topic: { type: String, default: 'Arrays' },
  subtopic: { type: String, default: '' },
  difficulty: { type: String, enum: ['Easy', 'Medium', 'Hard'], default: 'Easy' },
  languages: { type: [String], default: LANGUAGES },
  companyTags: { type: [String], default: [] },
  timeComplexity: { type: String, default: '' },
  spaceComplexity: { type: String, default: '' },
  hints: { type: [String], default: [] },
  editorial: { type: String, default: '' },
  // Never sent to students.
  referenceSolution: { type: String, default: '' },
  referenceLanguage: { type: String, default: 'python' },
  starterCode: { type: Map, of: String, default: {} },

  source: { type: String, default: 'original' },
  aiGenerated: { type: Boolean, default: false },

  // Publication scope for college questions. Empty arrays = whole college.
  audience: {
    departments: { type: [String], default: [] },
    batches: { type: [String], default: [] }
  },
  publishAt: { type: Date, default: null },
  publishUntil: { type: Date, default: null },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  publishedAt: { type: Date, default: null },

  version: { type: Number, default: 1 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

questionSchema.index({ tenantId: 1, visibility: 1, status: 1 });
questionSchema.index({ topic: 1, difficulty: 1, status: 1 });
questionSchema.index({ tenantId: 1, createdBy: 1, updatedAt: -1 });
questionSchema.index({ tenantId: 1, visibility: 1, status: 1, topic: 1, difficulty: 1 });

// Cached global-bank lists / topic counts are dropped whenever any question changes.
onSchemaWrite(questionSchema, () => cacheDelPrefix('q:'));

questionSchema.index({ slug: 1 }, { unique: true, partialFilterExpression: { slug: { $type: 'string', $gt: '' } } });

export default mongoose.model('Question', questionSchema);
