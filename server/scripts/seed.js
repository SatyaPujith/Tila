// Seeding / bootstrap commands.
//
//   npm run seed:questions    Load or update the global DSA bank from seed/globalQuestions.json
//   npm run seed:superadmin   Create the platform owner account (uses SUPER_ADMIN_* env vars)
//   npm run seed:demo         Development only: demo college + admin, lecturer, students,
//                             a published college question and a live assessment
//
// Works against MONGODB_URI from server/.env.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import User from '../models/User.js';
import College from '../models/College.js';
import Question from '../models/Question.js';
import TestCase from '../models/TestCase.js';
import Assessment from '../models/Assessment.js';
import { generateShareCode } from '../utils/validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const ROUNDS = 12;

export const seedQuestions = async () => {
  const file = path.join(__dirname, '..', 'seed', 'globalQuestions.json');
  const items = JSON.parse(fs.readFileSync(file, 'utf8'));
  let created = 0;
  let updated = 0;
  for (const item of items) {
    const { tests, ...fields } = item;
    const existing = await Question.findOne({ slug: item.slug });
    const doc = { ...fields, tenantId: null, visibility: 'global', status: 'published', publishedAt: new Date(), updatedAt: new Date() };
    let question;
    if (existing) {
      Object.assign(existing, doc, { version: existing.version + 1 });
      question = await existing.save();
      updated++;
    } else {
      question = await Question.create(doc);
      created++;
    }
    await TestCase.deleteMany({ questionId: question._id });
    await TestCase.insertMany(tests.map((t, i) => ({ ...t, order: i, questionId: question._id })));
  }
  console.log(`Global question bank: ${created} created, ${updated} updated (${items.length} total).`);
};

export const seedSuperAdmin = async ({ email, password, name }) => {
  if (!email || !password) throw new Error('Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD in server/.env');
  if (password.length < 8) throw new Error('SUPER_ADMIN_PASSWORD must be at least 8 characters');
  const clean = email.trim().toLowerCase();
  const existing = await User.findOne({ email: clean });
  if (existing) {
    existing.role = 'super_admin';
    existing.collegeId = null;
    existing.status = 'active';
    await existing.save();
    console.log(`Existing account ${clean} is now a super admin (password unchanged).`);
    return existing;
  }
  const user = await User.create({
    name: name || 'Platform Owner',
    email: clean,
    password: await bcrypt.hash(password, ROUNDS),
    role: 'super_admin',
    shareCode: generateShareCode()
  });
  console.log(`Super admin created: ${clean}`);
  return user;
};

const DEMO_PASSWORD = 'Demo@12345';

const upsertUser = async (fields) => {
  const existing = await User.findOne({ email: fields.email });
  if (existing) return existing;
  return User.create({ ...fields, password: await bcrypt.hash(DEMO_PASSWORD, ROUNDS), shareCode: generateShareCode() });
};

export const seedDemo = async () => {
  if (process.env.NODE_ENV === 'production') throw new Error('seed:demo is disabled when NODE_ENV=production');
  await seedQuestions();
  await seedSuperAdmin({
    email: process.env.SUPER_ADMIN_EMAIL || 'owner@tila.dev',
    password: process.env.SUPER_ADMIN_PASSWORD || DEMO_PASSWORD,
    name: 'Platform Owner'
  });

  let college = await College.findOne({ code: 'DEMO001' });
  if (!college) {
    college = await College.create({
      name: 'Demo Engineering College',
      code: 'DEMO001',
      contactEmail: 'admin@demo.college',
      studentCapacity: 200,
      lecturerCapacity: 20,
      departments: ['CSE', 'ECE', 'IT'],
      batches: ['2026', '2027', '2028'],
      validUntil: new Date(Date.now() + 365 * 86400000)
    });
  }

  const people = [
    { name: 'Demo College Admin', email: 'admin@demo.college', role: 'college_admin' },
    { name: 'Dr. Lecturer', email: 'lecturer@demo.college', role: 'lecturer', assignedDepartments: [], assignedBatches: [] },
    { name: 'Asha (CSE 2026)', email: 'student1@demo.college', role: 'student', department: 'CSE', batch: '2026', rollNumber: 'CSE26001' },
    { name: 'Ravi (ECE 2027)', email: 'student2@demo.college', role: 'student', department: 'ECE', batch: '2027', rollNumber: 'ECE27001' }
  ];
  const users = {};
  for (const p of people) {
    const before = await User.exists({ email: p.email });
    users[p.role === 'student' ? p.email : p.role] = await upsertUser({ ...p, collegeId: college._id });
    if (!before && (p.role === 'student' || p.role === 'lecturer')) {
      await College.updateOne({ _id: college._id }, { $inc: { [p.role === 'student' ? 'studentCount' : 'lecturerCount']: 1 } });
    }
  }
  const lecturer = users.lecturer;

  let q = await Question.findOne({ tenantId: college._id, title: 'Sum of Even Numbers' });
  if (!q) {
    q = await Question.create({
      tenantId: college._id,
      visibility: 'college',
      status: 'published',
      title: 'Sum of Even Numbers',
      statement: 'Given N integers, print the sum of the even ones.',
      inputFormat: 'First line: N. Second line: N integers.',
      outputFormat: 'Print the sum of the even integers.',
      constraints: '1 <= N <= 10^5',
      samples: [{ input: '5\n1 2 3 4 5\n', output: '6', explanation: '2 + 4 = 6' }],
      topic: 'Arrays',
      difficulty: 'Easy',
      referenceSolution: 'n=int(input())\nprint(sum(x for x in map(int,input().split()) if x%2==0))\n',
      referenceLanguage: 'python',
      createdBy: lecturer._id,
      approvedBy: lecturer._id,
      publishedBy: lecturer._id,
      publishedAt: new Date(),
      audience: { departments: ['CSE'], batches: [] }
    });
    await TestCase.insertMany([
      { questionId: q._id, input: '5\n1 2 3 4 5\n', expectedOutput: '6', hidden: false, order: 0 },
      { questionId: q._id, input: '3\n1 3 5\n', expectedOutput: '0', hidden: true, order: 1 },
      { questionId: q._id, input: '4\n-2 -4 6 7\n', expectedOutput: '0', hidden: true, order: 2 },
      { questionId: q._id, input: '1\n10\n', expectedOutput: '10', hidden: true, order: 3 }
    ]);
  }

  if (!(await Assessment.exists({ collegeId: college._id, title: 'Weekly Coding Test 1' }))) {
    const twoSum = await Question.findOne({ slug: 'DSA_HASH_001' });
    const now = Date.now();
    await Assessment.create({
      collegeId: college._id,
      createdBy: lecturer._id,
      title: 'Weekly Coding Test 1',
      description: 'Two questions, 45 minutes. AI tutor is disabled during the test.',
      questions: [{ questionId: q._id, marks: 10 }, ...(twoSum ? [{ questionId: twoSum._id, marks: 20 }] : [])],
      audience: { departments: ['CSE'], batches: [], studentIds: [] },
      startAt: new Date(now - 60_000),
      endAt: new Date(now + 7 * 86400000),
      durationMinutes: 45,
      attemptsAllowed: 1,
      resultPolicy: 'immediate',
      status: 'published',
      publishedAt: new Date()
    });
  }

  console.log('\nDemo data ready. Accounts (password for all demo users: ' + DEMO_PASSWORD + '):');
  console.log(`  Super admin    ${process.env.SUPER_ADMIN_EMAIL || 'owner@tila.dev'}${process.env.SUPER_ADMIN_PASSWORD ? ' (password from SUPER_ADMIN_PASSWORD)' : ''}`);
  console.log('  College admin  admin@demo.college');
  console.log('  Lecturer       lecturer@demo.college');
  console.log('  Student (CSE)  student1@demo.college   <- sees the college question and the live test');
  console.log('  Student (ECE)  student2@demo.college   <- global practice only (not in the test audience)');
};

const main = async () => {
  const cmd = process.argv[2];
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set');
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    if (cmd === 'questions') await seedQuestions();
    else if (cmd === 'superadmin') {
      await seedSuperAdmin({ email: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD, name: process.env.SUPER_ADMIN_NAME });
    } else if (cmd === 'demo') await seedDemo();
    else console.log('Usage: node scripts/seed.js <questions|superadmin|demo>');
  } finally {
    await mongoose.disconnect();
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('Seed failed:', err.message);
    process.exit(1);
  });
}
