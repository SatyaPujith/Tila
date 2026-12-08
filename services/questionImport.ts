// Bulk question import: Word (.docx), Markdown/Text and Excel/CSV.
//
// Everything is parsed in the browser. Word images stay exactly where they are in
// the document: each one becomes ![image](data:...) at its position in the text, and
// is uploaded only when the lecturer clicks Import (see services/media.ts).
//
// Template (labels are case-insensitive; "Label:" alone on a line starts a
// multi-line block, "Label: value" is a one-liner):
//
//   Title: Two Sum
//   Topic: Arrays            Difficulty: Easy
//   Statement:
//   ...text, lists, images...
//   Input Format: / Output Format: / Constraints:
//   Sample Input 1: / Sample Output 1: / Explanation 1:
//   Test Input 1: / Test Output 1:         (hidden tests used for grading)
//   Hints: / Editorial: / Solution (python): / Tags: / Languages:
//   ---                                    (or just start the next "Title:")

export type ImportedQuestion = {
  title: string;
  topic: string;
  subtopic: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string;
  samples: { input: string; output: string; explanation: string }[];
  tests: { input: string; expectedOutput: string; hidden: boolean }[];
  hints: string[];
  editorial: string;
  referenceSolution: string;
  referenceLanguage: string;
  companyTags: string[];
  languages: string[];
  timeComplexity: string;
  spaceComplexity: string;
};

export type ParsedItem = { question: ImportedQuestion; warnings: string[]; errors: string[] };
export type ParseResult = { items: ParsedItem[]; notes: string[] };

const ALL_LANGS = ['python', 'javascript', 'java', 'cpp', 'c'];
const MAX_TESTS = 50;
const MAX_SAMPLES = 10;

const LANG_ALIASES: Record<string, string> = {
  python: 'python', python3: 'python', py: 'python',
  javascript: 'javascript', js: 'javascript', node: 'javascript', nodejs: 'javascript',
  java: 'java',
  cpp: 'cpp', 'c++': 'cpp', cplusplus: 'cpp',
  c: 'c'
};
const toLang = (s: string) => LANG_ALIASES[String(s || '').trim().toLowerCase().replace(/\s+/g, '')] || '';

// ---------- Section keys ----------
// Every source format is turned into a map of canonical keys -> raw text, e.g.
// { title, statement, sample_input_1, test_output_3, solution, solution_language }.

type Sections = Map<string, string>;

// Label text (lowercase, single spaces, no number) -> canonical key.
const LABELS: Record<string, string> = {
  'title': 'title', 'question title': 'title', 'problem title': 'title', 'question name': 'title',
  'topic': 'topic', 'subtopic': 'subtopic', 'sub topic': 'subtopic',
  'difficulty': 'difficulty', 'level': 'difficulty',
  'statement': 'statement', 'problem statement': 'statement', 'description': 'statement', 'problem': 'statement', 'question': 'statement',
  'input format': 'input_format', 'output format': 'output_format',
  'constraints': 'constraints', 'constraint': 'constraints',
  'sample input': 'sample_input', 'example input': 'sample_input',
  'sample output': 'sample_output', 'example output': 'sample_output',
  'explanation': 'explanation', 'sample explanation': 'explanation', 'example explanation': 'explanation',
  'test input': 'test_input', 'test case input': 'test_input', 'hidden test input': 'test_input', 'testcase input': 'test_input',
  'test output': 'test_output', 'test case output': 'test_output', 'hidden test output': 'test_output', 'testcase output': 'test_output',
  'expected output': 'test_output',
  'hints': 'hints', 'hint': 'hints',
  'editorial': 'editorial', 'approach': 'editorial',
  'solution': 'solution', 'reference solution': 'solution',
  'solution language': 'solution_language',
  'tags': 'tags', 'company tags': 'tags', 'companies': 'tags',
  'languages': 'languages', 'allowed languages': 'languages',
  'time complexity': 'time_complexity', 'space complexity': 'space_complexity'
};

const NUMBERED = new Set(['sample_input', 'sample_output', 'explanation', 'test_input', 'test_output']);

// "**Sample Input 2 :**  5 3" -> { key: 'sample_input', n: 2, rest: '5 3' }
const LABEL_RE = /^\s*(?:#{1,6}\s*)?([A-Za-z][A-Za-z+ ]*?)\s*(?:#?\s*(\d{1,3}))?\s*(?:\(([^)]{1,30})\))?\s*[:：]\s?(.*)$/;
const matchLabel = (line: string) => {
  const plain = line.replace(/\*\*|__/g, '');
  const m = plain.match(LABEL_RE);
  if (!m) return null;
  const key = LABELS[m[1].trim().toLowerCase().replace(/\s+/g, ' ')];
  if (!key) return null;
  return { key, n: m[2] ? Number(m[2]) : 0, paren: (m[3] || '').trim(), rest: m[4] };
};

const isSeparator = (line: string) => /^\s*(-{3,}|_{3,}|\*{3,}|={3,})\s*$/.test(line);

/** Splits labelled text (one array entry per line) into one Sections map per question. */
export const splitLabelledLines = (lines: string[]): Sections[] => {
  const out: Sections[] = [];
  let cur: Sections | null = null;
  let key = '';
  let buf: string[] = [];
  let sampleN = 0;
  let testN = 0;

  const flush = () => {
    if (cur && key) {
      const prev = cur.get(key);
      const text = buf.join('\n');
      cur.set(key, prev ? `${prev}\n${text}` : text);
    }
    key = '';
    buf = [];
  };
  const finish = () => {
    flush();
    if (cur && [...cur.values()].some((v) => v.trim())) out.push(cur);
    cur = null;
    sampleN = 0;
    testN = 0;
  };

  for (const line of lines) {
    if (isSeparator(line)) { finish(); continue; }
    const lab = matchLabel(line);
    // A bare "Explanation:" inside the statement (LeetCode style) is statement text;
    // it is a sample explanation only right after a sample.
    const usable = lab && !(lab.key === 'explanation' && !lab.n && !/^sample_/.test(key));
    if (!usable) {
      // Text before the first label (a document heading, instructions...) is ignored.
      if (!cur || !key) continue;
      buf.push(line);
      continue;
    }
    if (lab!.key === 'title' && cur && cur.has('title')) finish();
    flush();
    if (!cur) cur = new Map();
    let k = lab!.key;
    if (NUMBERED.has(k)) {
      let n = lab!.n;
      if (k === 'sample_input') { n = n || sampleN + 1; sampleN = n; }
      else if (k === 'sample_output' || k === 'explanation') n = n || Math.max(sampleN, 1);
      else if (k === 'test_input') { n = n || testN + 1; testN = n; }
      else if (k === 'test_output') n = n || Math.max(testN, 1);
      k = `${k}_${n}`;
    }
    if (k === 'solution' && lab!.paren) cur.set('solution_language', lab!.paren);
    key = k;
    buf = lab!.rest.trim() ? [lab!.rest] : [];
  }
  finish();
  return out;
};

// ---------- Section text clean-up ----------

const IMG_MD = /!\[[^\]\n]*\]\([^)\s]*\)/g;
const trimBlock = (s: string) => String(s || '').replace(/^\s*\n/, '').replace(/\s+$/, '').replace(/^\s+$/, '');
// Program input/output: drop code fences and trailing spaces, keep inner blank lines.
const ioText = (s: string) => {
  let t = String(s || '').replace(/\r/g, '');
  t = t.split('\n').filter((l) => !/^\s*```/.test(l)).map((l) => l.replace(/\s+$/, '')).join('\n');
  t = t.replace(/^\n+/, '').replace(/\n+$/, '');
  // Word/Markdown formatting markers make no sense in stdin/stdout.
  return t.replace(/\*\*(.+?)\*\*/g, '$1');
};
const oneLine = (s: string) => String(s || '').replace(IMG_MD, '').replace(/\*\*|__/g, '').split('\n').map((l) => l.trim()).filter(Boolean).join(' ').trim();
const listOf = (s: string, splitCommas: boolean) => String(s || '')
  .split(splitCommas ? /[\n,;]/ : /\n/)
  .map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s+/, '').replace(/\*\*/g, '').trim())
  .filter(Boolean);

const normDifficulty = (s: string): ImportedQuestion['difficulty'] | null => {
  const v = oneLine(s).toLowerCase();
  if (/^e(asy)?$/.test(v)) return 'Easy';
  if (/^m(ed|edium)?$/.test(v)) return 'Medium';
  if (/^h(ard)?$/.test(v)) return 'Hard';
  return null;
};

/** Turns one Sections map into a question plus warnings/errors for the preview. */
export const buildQuestion = (s: Sections): ParsedItem => {
  const warnings: string[] = [];
  const errors: string[] = [];
  const get = (k: string) => s.get(k) || '';

  const title = oneLine(get('title')).slice(0, 200);
  const statement = trimBlock(get('statement'));
  if (!title) errors.push('Missing "Title:"');
  if (!statement.trim()) errors.push('Missing "Statement:"');

  let difficulty = normDifficulty(get('difficulty'));
  if (!difficulty) {
    if (get('difficulty').trim()) warnings.push(`Unknown difficulty "${oneLine(get('difficulty'))}", set to Medium`);
    else warnings.push('No difficulty, set to Medium');
    difficulty = 'Medium';
  }
  let topic = oneLine(get('topic')).slice(0, 60);
  if (!topic) { topic = 'General'; warnings.push('No topic, set to "General"'); }

  // Images belong in the statement/explanations; test data is plain program text.
  let strippedIo = false;
  const io = (k: string) => {
    const raw = get(k);
    if (IMG_MD.test(raw)) strippedIo = true;
    IMG_MD.lastIndex = 0;
    return ioText(raw.replace(IMG_MD, ''));
  };
  const numbers = (prefix: string) => [...s.keys()]
    .map((k) => k.match(new RegExp(`^${prefix}_(\\d+)$`)))
    .filter(Boolean).map((m) => Number(m![1]));
  const sampleNs = [...new Set([...numbers('sample_input'), ...numbers('sample_output')])].sort((a, b) => a - b);
  const testNs = [...new Set([...numbers('test_input'), ...numbers('test_output')])].sort((a, b) => a - b);

  let samples = sampleNs.map((n) => {
    if (!s.has(`sample_output_${n}`)) warnings.push(`Sample ${n} has no output`);
    return { input: io(`sample_input_${n}`), output: io(`sample_output_${n}`), explanation: trimBlock(get(`explanation_${n}`)).slice(0, 2000) };
  }).filter((x) => x.input || x.output);
  if (samples.length > MAX_SAMPLES) { warnings.push(`Only the first ${MAX_SAMPLES} samples are kept`); samples = samples.slice(0, MAX_SAMPLES); }

  let tests = testNs.map((n) => {
    if (!s.has(`test_output_${n}`)) warnings.push(`Test ${n} has no expected output`);
    return { input: io(`test_input_${n}`), expectedOutput: io(`test_output_${n}`), hidden: true };
  }).filter((t) => t.input || t.expectedOutput);
  if (strippedIo) warnings.push('Images found inside sample/test input or output were removed (programs read text only). Put them in the statement or an explanation.');
  if (!tests.length && samples.length) {
    tests = samples.map((x) => ({ input: x.input, expectedOutput: x.output, hidden: false }));
    warnings.push('No hidden tests: the samples will be used as visible tests');
  }
  if (!tests.length) warnings.push('No test cases: add some before approving');
  if (tests.length > MAX_TESTS) { warnings.push(`Only the first ${MAX_TESTS} tests are kept`); tests = tests.slice(0, MAX_TESTS); }

  let solution = get('solution').replace(/\r/g, '');
  const fence = solution.match(/```\s*([a-zA-Z+]*)\s*\n([\s\S]*?)```/);
  let referenceLanguage = toLang(oneLine(get('solution_language')));
  if (fence) { solution = fence[2]; referenceLanguage = referenceLanguage || toLang(fence[1]); }
  solution = solution.replace(/^\n+/, '').replace(/\s+$/, '');
  if (get('solution_language').trim() && !referenceLanguage) warnings.push(`Unknown solution language "${oneLine(get('solution_language'))}", assumed Python`);
  referenceLanguage = referenceLanguage || 'python';

  let languages = listOf(get('languages'), true).map(toLang).filter(Boolean);
  languages = languages.length ? [...new Set(languages)] : [...ALL_LANGS];

  return {
    question: {
      title, topic, difficulty, statement,
      subtopic: oneLine(get('subtopic')).slice(0, 100),
      inputFormat: trimBlock(get('input_format')),
      outputFormat: trimBlock(get('output_format')),
      constraints: trimBlock(get('constraints')),
      samples, tests,
      hints: listOf(get('hints'), false).slice(0, 10),
      editorial: trimBlock(get('editorial')),
      referenceSolution: solution,
      referenceLanguage,
      companyTags: listOf(get('tags'), true).slice(0, 20),
      languages,
      timeComplexity: oneLine(get('time_complexity')),
      spaceComplexity: oneLine(get('space_complexity'))
    },
    warnings,
    errors
  };
};

const toResult = (sections: Sections[], notes: string[] = []): ParseResult => {
  const items = sections.map(buildQuestion);
  if (!items.length) notes.push('No questions were found. Each question needs at least "Title:" and "Statement:" lines.');
  return { items, notes };
};

// ---------- Text / Markdown ----------

export const parseText = (text: string): ParseResult =>
  toResult(splitLabelledLines(String(text || '').replace(/\r\n?/g, '\n').split('\n')));

// ---------- Word (.docx) ----------

const BROWSER_SAFE = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

// Re-encodes images the server won't accept (e.g. BMP) as PNG when the browser can decode them.
const toPngDataUrl = async (b64: string, type: string) => {
  try {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bin], { type }));
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
};

// Mammoth HTML -> Markdown-ish lines. One Word paragraph = one line; images stay in place.
const htmlToLines = (html: string): { lines: string[]; unsupportedImages: number } => {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const lines: string[] = [];
  let unsupportedImages = 0;

  const inlineOf = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent || '').replace(/\u00a0/g, ' ');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const inner = () => Array.from(el.childNodes).map(inlineOf).join('');
    if (tag === 'br') return '\n';
    if (tag === 'img') {
      const src = el.getAttribute('src') || '';
      if (/^data:image\/(png|jpeg|gif|webp);base64,/i.test(src)) return `![${(el.getAttribute('alt') || 'image').replace(/[\[\]\n]/g, ' ').slice(0, 60) || 'image'}](${src})`;
      unsupportedImages++;
      return '[image could not be imported]';
    }
    if (tag === 'strong' || tag === 'b') { const t = inner(); return t.trim() ? `**${t}**` : t; }
    if (tag === 'em' || tag === 'i') { const t = inner(); return t.trim() && !t.includes('![') ? `*${t}*` : t; }
    if (tag === 'sup') return `^${inner()}`;
    if (tag === 'sub') return `_${inner()}`;
    return inner();
  };

  const block = (el: Element, listPrefix = '') => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') {
      let i = 1;
      Array.from(el.children).forEach((li) => {
        if (li.tagName.toLowerCase() !== 'li') return;
        const nested = Array.from(li.children).filter((c) => /^(ul|ol)$/i.test(c.tagName));
        const text = Array.from(li.childNodes).filter((c) => !(c instanceof Element && /^(ul|ol)$/i.test(c.tagName))).map(inlineOf).join('').trim();
        lines.push(`${listPrefix}${tag === 'ol' ? `${i++}.` : '-'} ${text}`);
        nested.forEach((n) => block(n, `${listPrefix}  `));
      });
      return;
    }
    if (tag === 'table') {
      el.querySelectorAll('tr').forEach((tr) => {
        lines.push(Array.from(tr.children).map((td) => inlineOf(td).replace(/\n/g, ' ').trim()).join(' | '));
      });
      return;
    }
    const h = tag.match(/^h([1-6])$/);
    const text = inlineOf(el);
    for (const part of text.split('\n')) lines.push(h ? `${'#'.repeat(Math.min(Number(h[1]), 4))} ${part}` : part);
  };

  Array.from(doc.body.children).forEach((el) => block(el));
  return { lines, unsupportedImages };
};

export const parseDocx = async (file: File): Promise<ParseResult> => {
  const mammoth = (await import('mammoth')).default as any;
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer }, {
    ignoreEmptyParagraphs: false,
    convertImage: mammoth.images.imgElement(async (image: any) => {
      const b64 = await image.read('base64');
      const type = String(image.contentType || '').toLowerCase();
      if (BROWSER_SAFE.includes(type)) return { src: `data:${type};base64,${b64}` };
      const png = await toPngDataUrl(b64, type);
      return png ? { src: png } : { src: '', alt: type };
    })
  });
  const { lines, unsupportedImages } = htmlToLines(result.value);
  const notes: string[] = [];
  if (unsupportedImages) notes.push(`${unsupportedImages} image(s) use a format browsers can't show (for example EMF/WMF drawings). Copy them as PNG pictures in Word and import again, or add them later in the editor.`);
  return toResult(splitLabelledLines(lines), notes);
};

// ---------- Excel (.xlsx) / CSV ----------
// One question per row. Header names are flexible: "Sample Input 1", "sample_input_1"
// and "SampleInput1" all work.

const headerKey = (h: string) => {
  const raw = String(h ?? '').trim();
  const m = raw.replace(/[_\-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([a-zA-Z])(\d)/g, '$1 $2').match(/^([A-Za-z+ ]+?)\s*(\d+)?\s*(?:\(([^)]*)\))?$/);
  if (!m) return null;
  const key = LABELS[m[1].trim().toLowerCase().replace(/\s+/g, ' ')];
  if (!key) return null;
  if (NUMBERED.has(key)) return { key: `${key}_${m[2] ? Number(m[2]) : 1}`, paren: m[3] || '' };
  return { key, paren: m[3] || '' };
};

const cellText = (v: any) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

export const rowsToResult = (rows: any[][]): ParseResult => {
  const notes: string[] = [];
  const headerIdx = rows.findIndex((r) => (r || []).some((c) => headerKey(cellText(c))?.key === 'title'));
  if (headerIdx < 0) return { items: [], notes: ['The first row must contain column names, including "Title" and "Statement". Download the Excel template to see the layout.'] };
  const header = rows[headerIdx].map((c) => headerKey(cellText(c)));
  const unknown = rows[headerIdx].filter((c, i) => cellText(c).trim() && !header[i]).map(cellText);
  if (unknown.length) notes.push(`Ignored columns: ${unknown.join(', ')}`);
  const sections: Sections[] = [];
  for (const row of rows.slice(headerIdx + 1)) {
    if (!row || !row.some((c) => cellText(c).trim())) continue;
    const s: Sections = new Map();
    row.forEach((c, i) => {
      const h = header[i];
      if (!h) return;
      const text = cellText(c).replace(/\r\n?/g, '\n');
      if (!text.trim()) return;
      s.set(h.key, text);
      if (h.key === 'solution' && h.paren) s.set('solution_language', h.paren);
    });
    sections.push(s);
  }
  return toResult(sections, notes);
};

export const parseSheetFile = async (file: File): Promise<ParseResult> => {
  const { readSheet } = await import('read-excel-file/browser');
  return rowsToResult(await readSheet(file) as any[][]);
};

// Small RFC 4180 CSV parser (quoted fields may contain commas and newlines).
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
};

/** Picks the parser from the file extension. */
export const parseImportFile = async (file: File): Promise<ParseResult> => {
  const name = file.name.toLowerCase();
  if (name.endsWith('.docx')) return parseDocx(file);
  if (name.endsWith('.xlsx')) return parseSheetFile(file);
  if (name.endsWith('.csv')) return rowsToResult(parseCsv(await file.text()));
  if (name.endsWith('.txt') || name.endsWith('.md') || name.endsWith('.markdown')) return parseText(await file.text());
  if (name.endsWith('.doc')) throw new Error('Old .doc files are not supported. In Word choose File > Save As > Word Document (.docx).');
  if (name.endsWith('.pdf')) throw new Error('PDF can\'t be imported reliably (image positions are lost). Use the Word or Excel template instead.');
  throw new Error('Use a .docx, .xlsx, .csv, .txt or .md file');
};

// ---------- Templates ----------

export const TEXT_TEMPLATE = `Title: Sum of Two Numbers
Topic: Basics
Difficulty: Easy
Statement:
Read two integers and print their sum.

You can put pictures anywhere in the statement (in Word, just insert the picture where it belongs).

Input Format:
One line with two integers a and b.
Output Format:
Print a + b.
Constraints:
- -10^9 <= a, b <= 10^9
Sample Input 1:
2 3
Sample Output 1:
5
Explanation 1:
2 + 3 = 5.
Test Input 1:
10 20
Test Output 1:
30
Test Input 2:
-5 5
Test Output 2:
0
Hints:
Use 64-bit integers in C/C++/Java.
Solution (python):
a, b = map(int, input().split())
print(a + b)
Tags: Basics, Math
---
Title: Reverse a String
Topic: Strings
Difficulty: Easy
Statement:
Print the given string reversed.
Sample Input 1:
hello
Sample Output 1:
olleh
Test Input 1:
abc
Test Output 1:
cba
Solution (python):
print(input()[::-1])
`;

export const SHEET_COLUMNS = [
  'Title', 'Topic', 'Difficulty', 'Statement', 'Input Format', 'Output Format', 'Constraints',
  'Sample Input 1', 'Sample Output 1', 'Explanation 1',
  'Test Input 1', 'Test Output 1', 'Test Input 2', 'Test Output 2', 'Test Input 3', 'Test Output 3',
  'Hints', 'Editorial', 'Solution (python)', 'Tags'
];

export const SHEET_EXAMPLE = [
  'Sum of Two Numbers', 'Basics', 'Easy', 'Read two integers and print their sum.', 'One line with two integers a and b.', 'Print a + b.', '-10^9 <= a, b <= 10^9',
  '2 3', '5', '2 + 3 = 5.',
  '10 20', '30', '-5 5', '0', '0 0', '0',
  'Use 64-bit integers in C/C++/Java.', '', 'a, b = map(int, input().split())\nprint(a + b)', 'Basics, Math'
];
