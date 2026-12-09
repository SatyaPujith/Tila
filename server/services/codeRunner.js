import { generate, parseJson, isAiConfigured, AiError } from './aiClient.js';

// Student code is NEVER executed inside this API process. Providers, first one configured wins:
//
// 1. onlinecompiler.io: set ONLINECOMPILER_API_KEY. Hosted sandboxes, no setup.
// 2. Judge0: set JUDGE0_URL (self-hosted Judge0 CE or RapidAPI) and optionally JUDGE0_API_KEY.
// 3. Development fallback: outputs are PREDICTED by the AI model. Not real execution and can
//    be wrong; results are tagged evaluationMode "ai-simulated" everywhere they are shown.

const JUDGE0_LANGUAGE_IDS = { python: 71, javascript: 63, java: 62, cpp: 54, c: 50 };
const MAX_TESTS = 25;
const MAX_CODE_CHARS = 50_000;
const MAX_PARALLEL_JUDGE0 = Number(process.env.JUDGE0_MAX_PARALLEL || 4);

export const executionMode = () => (process.env.ONLINECOMPILER_API_KEY ? 'onlinecompiler' : process.env.JUDGE0_URL ? 'judge0'
  : process.env.NODE_ENV !== 'production' && process.env.ALLOW_AI_SIMULATED_EXECUTION === 'true' ? 'ai-simulated' : 'none');

// ---------- onlinecompiler.io ----------

const OC_BASE = (process.env.ONLINECOMPILER_URL || 'https://api.onlinecompiler.io/api').replace(/\/$/, '');
// typescript is used only by the AI Tutor Lab editor.
const OC_COMPILERS = { python: 'python-3.14', javascript: 'nodejs-24', java: 'openjdk-25', cpp: 'g++-15', c: 'gcc-15', typescript: 'typescript-deno' };
const OC_TIME_LIMIT = Number(process.env.ONLINECOMPILER_TIME_LIMIT || 2); // seconds per test (Java gets extra start-up time)
const OC_MEMORY_MB = Number(process.env.ONLINECOMPILER_MEMORY_MB || 256);
const OC_PARALLEL = Number(process.env.ONLINECOMPILER_MAX_PARALLEL || 2);

const providerBusy = () => new AiError('The code runner is busy right now. Please try again in a few seconds.', 503);

// POST with retries: 429/503 with Retry-After are temporary (per-minute or runs-at-once limits).
const ocPost = async (path, body) => {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(`${OC_BASE}${path}`, {
        method: 'POST',
        headers: { Authorization: process.env.ONLINECOMPILER_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000)
      });
    } catch (err) {
      console.error('onlinecompiler.io request failed:', err.message);
      if (attempt >= 3) throw providerBusy();
      await new Promise((r) => setTimeout(r, 1000 * attempt));
      continue;
    }
    const wait = Number(res.headers.get('retry-after'));
    if ((res.status === 429 || res.status === 503) && wait && attempt < 4) {
      await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    const message = data?.detail || data?.error || data?.message || `status ${res.status}`;
    console.error(`onlinecompiler.io ${path} ${res.status}:`, typeof message === 'string' ? message : JSON.stringify(message));
    if (res.status === 429) throw new AiError(wait ? 'The code runner is busy right now. Please try again in a few seconds.' : 'The monthly code-execution allowance is used up. Ask your administrator.', 429);
    if (res.status === 400 || res.status === 413 || res.status === 422) {
      throw new AiError(`The code could not be run: ${typeof message === 'string' ? message : 'invalid request'}`, 400);
    }
    throw providerBusy();
  }
};

const secs = (v) => (v === undefined || v === null || v === '' ? null : Math.round(Number(v) * 1000));
const kb = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const COMPILE_ERROR_RE = /^(code\.(cc|c)|Main\.java|code\.java):\d+(:\d+)?: error/m;

// One plain run (no expected output). Used for custom tests and the AI Tutor Lab.
const ocRunOnce = async (code, language, input) => {
  const d = await ocPost('/run-code-sync/', { compiler: OC_COMPILERS[language], code, input: String(input ?? ''), time_limit: OC_TIME_LIMIT, memory_limit: OC_MEMORY_MB });
  const exit = d.exit_code;
  let verdict = 'ran';
  let stderr = d.error || '';
  if (exit === 124) verdict = 'time_limit';
  else if (exit === 137) { verdict = 'runtime_error'; stderr = `${stderr}\nMemory limit exceeded`.trim(); }
  else if (exit !== 0) verdict = ['cpp', 'c', 'java'].includes(language) && COMPILE_ERROR_RE.test(stderr) ? 'compile_error' : 'runtime_error';
  return { verdict, stdout: d.output || '', stderr, exitCode: exit, timeMs: secs(d.time), memoryKb: kb(d.memory) };
};

const OC_VERDICTS = {
  accepted: 'accepted', wrong_answer: 'wrong_answer', compilation_error: 'compile_error', time_limit_exceeded: 'time_limit',
  memory_limit_exceeded: 'runtime_error', output_limit_exceeded: 'runtime_error', runtime_error: 'runtime_error'
};

const runOnlineCompiler = async (code, language, tests) => {
  const out = new Array(tests.length);
  const graded = tests.map((t, i) => ({ t, i })).filter(({ t }) => hasExpected(t));
  const custom = tests.map((t, i) => ({ t, i })).filter(({ t }) => !hasExpected(t));

  if (graded.length) {
    // Every test is judged in its own sandbox, in one request. Hidden tests are hidden by
    // TILA (publicResults), so outputs are requested for all of them here.
    const d = await ocPost('/run-tests/', {
      compiler: OC_COMPILERS[language],
      code,
      tests: graded.map(({ t }) => ({ input: String(t.input ?? ''), expected_output: String(t.expectedOutput), hidden: false })),
      time_limit: OC_TIME_LIMIT,
      memory_limit: OC_MEMORY_MB,
      stop_on_failure: false
    });
    graded.forEach(({ t, i }, j) => {
      const r = d.tests?.[j] || {};
      let verdict = OC_VERDICTS[r.verdict] || 'error';
      const stdout = r.output || '';
      // Same whitespace-tolerant comparison as everywhere else in TILA (outputs over 4 KB
      // come back cut, so for those the provider's own verdict is kept).
      if ((verdict === 'accepted' || verdict === 'wrong_answer') && !r.truncated && stdout.length < 4096) {
        verdict = normalizeOutput(stdout) === normalizeOutput(t.expectedOutput) ? 'accepted' : 'wrong_answer';
      }
      let stderr = r.error || '';
      if (verdict === 'compile_error') stderr = d.compile_error || stderr;
      if (r.verdict === 'memory_limit_exceeded') stderr = `${stderr}\nMemory limit exceeded`.trim();
      if (r.verdict === 'output_limit_exceeded') stderr = `${stderr}\nOutput limit exceeded`.trim();
      if (r.verdict === 'internal_error' || r.verdict === 'skipped') stderr = stderr || 'The test could not be run. Please try again.';
      out[i] = { verdict, stdout, stderr, timeMs: secs(r.time), memoryKb: kb(r.memory) };
    });
  }
  const ran = await mapLimit(custom, OC_PARALLEL, ({ t }) => ocRunOnce(code, language, t.input));
  custom.forEach(({ i }, j) => { const { exitCode, ...rest } = ran[j]; out[i] = rest; });
  return out;
};

/**
 * Runs a program once per input, without grading (AI Tutor Lab "Run").
 * @returns {Promise<{mode: string, results: {verdict: string, stdout: string, stderr: string, exitCode: number|null, timeMs: number|null, memoryKb: number|null}[]}>}
 */
export const runProgram = async ({ code, language, inputs }) => {
  if (typeof code !== 'string' || !code.trim()) throw new AiError('Code is required', 400);
  if (code.length > MAX_CODE_CHARS) throw new AiError('Code is too long', 413);
  const list = (Array.isArray(inputs) && inputs.length ? inputs : ['']).slice(0, 10).map((s) => String(s ?? '').slice(0, 100_000));
  const mode = executionMode();
  if (mode === 'onlinecompiler') {
    if (!OC_COMPILERS[language]) throw new AiError(`Unsupported language "${language}"`, 400);
    return { mode, results: await mapLimit(list, OC_PARALLEL, (input) => ocRunOnce(code, language, input)) };
  }
  if (mode === 'judge0') {
    if (!JUDGE0_LANGUAGE_IDS[language]) throw new AiError(`Unsupported language "${language}"`, 400);
    const results = await mapLimit(list, MAX_PARALLEL_JUDGE0, (input) => runOneJudge0(code, language, { input }));
    return { mode, results: results.map((r) => ({ ...r, exitCode: null })) };
  }
  throw new AiError('Code execution is not configured. Set ONLINECOMPILER_API_KEY in server/.env.', 503);
};

export const normalizeOutput = (s) =>
  String(s ?? '').replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');

const b64 = (s) => Buffer.from(String(s ?? ''), 'utf8').toString('base64');
const unb64 = (s) => (s ? Buffer.from(s, 'base64').toString('utf8') : '');

const judge0Headers = () => {
  const headers = { 'Content-Type': 'application/json' };
  const key = process.env.JUDGE0_API_KEY;
  if (key) {
    if ((process.env.JUDGE0_URL || '').includes('rapidapi')) {
      headers['X-RapidAPI-Key'] = key;
      headers['X-RapidAPI-Host'] = new URL(process.env.JUDGE0_URL).host;
    } else {
      headers[process.env.JUDGE0_API_KEY_HEADER || 'X-Auth-Token'] = key;
    }
  }
  return headers;
};

const VERDICT_BY_STATUS = {
  3: 'accepted', 4: 'wrong_answer', 5: 'time_limit', 6: 'compile_error',
  7: 'runtime_error', 8: 'runtime_error', 9: 'runtime_error', 10: 'runtime_error',
  11: 'runtime_error', 12: 'runtime_error', 13: 'error', 14: 'error'
};

// Custom (student-written) inputs have no expected output; a clean run is verdict "ran".
const hasExpected = (test) => test.expectedOutput !== undefined && test.expectedOutput !== null;

const runOneJudge0 = async (code, language, test) => {
  const url = `${process.env.JUDGE0_URL.replace(/\/$/, '')}/submissions?base64_encoded=true&wait=true`;
  const res = await fetch(url, {
    method: 'POST',
    headers: judge0Headers(),
    body: JSON.stringify({
      source_code: b64(code),
      language_id: JUDGE0_LANGUAGE_IDS[language],
      stdin: b64(test.input),
      ...(hasExpected(test) && { expected_output: b64(test.expectedOutput) }),
      cpu_time_limit: Number(process.env.JUDGE0_CPU_LIMIT || 2),
      memory_limit: Number(process.env.JUDGE0_MEMORY_LIMIT_KB || 256000),
      enable_network: false
    }),
    signal: AbortSignal.timeout(30_000)
  });
  if (!res.ok) throw new Error(`Judge0 responded ${res.status}`);
  const data = await res.json();
  const stdout = unb64(data.stdout);
  let verdict = VERDICT_BY_STATUS[data.status?.id] || 'error';
  // Double-check accepted/wrong using our own whitespace-tolerant comparison.
  if (verdict === 'accepted' || verdict === 'wrong_answer') {
    if (!hasExpected(test)) verdict = 'ran';
    else verdict = normalizeOutput(stdout) === normalizeOutput(test.expectedOutput) ? 'accepted' : 'wrong_answer';
  }
  return {
    verdict,
    stdout,
    stderr: unb64(data.stderr) || unb64(data.compile_output),
    timeMs: data.time ? Math.round(Number(data.time) * 1000) : null,
    memoryKb: data.memory ?? null
  };
};

const mapLimit = async (items, limit, fn) => {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
};

// AI-predicted "execution" is never used in production: it looks like real execution,
// and a program that lists files or environment variables would get invented output.
// Local development can opt in with ALLOW_AI_SIMULATED_EXECUTION=true.
const aiSimulationAllowed = () => process.env.NODE_ENV !== 'production' && process.env.ALLOW_AI_SIMULATED_EXECUTION === 'true';

const runAiSimulated = async (code, language, tests, context) => {
  if (!aiSimulationAllowed()) {
    throw new AiError('Code execution is not configured. Set ONLINECOMPILER_API_KEY (or JUDGE0_URL) on the server.', 503);
  }
  if (!isAiConfigured()) {
    throw new AiError('Code execution is not configured. Set ONLINECOMPILER_API_KEY (or JUDGE0_URL) in server/.env.', 503);
  }
  const prompt = `You are a precise ${language} interpreter. Determine the EXACT standard output the program below prints for each stdin input. Do not fix bugs, do not guess the intended behaviour: trace what this exact code does. If it would fail to compile or crash, report that.

PROGRAM (${language}):
${code}

INPUTS (JSON array of stdin strings):
${JSON.stringify(tests.map((t) => t.input))}

Reply with ONLY a JSON array with one object per input, in order:
[{"stdout": "<exact output>", "error": null | "compile_error" | "runtime_error" | "time_limit"}]`;

  const { text } = await generate({ prompt, feature: 'evaluation', json: true, ...context });
  const predictions = parseJson(text);
  return tests.map((test, i) => {
    const p = Array.isArray(predictions) ? predictions[i] || {} : {};
    const stdout = typeof p.stdout === 'string' ? p.stdout : '';
    const verdict = p.error ? String(p.error)
      : !hasExpected(test) ? 'ran'
      : (normalizeOutput(stdout) === normalizeOutput(test.expectedOutput) ? 'accepted' : 'wrong_answer');
    return { verdict, stdout, stderr: '', timeMs: null, memoryKb: null };
  });
};

/**
 * Runs code against test cases.
 * @param {{code: string, language: string, tests: {input: string, expectedOutput: string, hidden?: boolean}[], context?: object}} args
 * @returns {Promise<{mode: string, verdict: string, passed: number, total: number, results: object[], runtimeMs: number|null, memoryKb: number|null}>}
 */
export const runTests = async ({ code, language, tests, context = {} }) => {
  if (!JUDGE0_LANGUAGE_IDS[language]) throw new AiError(`Unsupported language "${language}"`, 400); // python, javascript, java, cpp, c
  if (typeof code !== 'string' || !code.trim()) throw new AiError('Code is required', 400);
  if (code.length > MAX_CODE_CHARS) throw new AiError('Code is too long', 413);
  const selected = tests.slice(0, MAX_TESTS);
  if (!selected.length) throw new AiError('This question has no test cases yet', 400);

  const mode = executionMode();
  let raw;
  if (mode === 'onlinecompiler') {
    raw = await runOnlineCompiler(code, language, selected);
  } else if (mode === 'judge0') {
    raw = await mapLimit(selected, MAX_PARALLEL_JUDGE0, async (t) => {
      try {
        return await runOneJudge0(code, language, t);
      } catch (err) {
        console.error('Judge0 error:', err.message);
        return { verdict: 'error', stdout: '', stderr: 'Execution service unavailable', timeMs: null, memoryKb: null };
      }
    });
  } else {
    raw = await runAiSimulated(code, language, selected, context);
  }

  const results = selected.map((t, i) => ({
    hidden: Boolean(t.hidden),
    custom: Boolean(t.custom),
    input: t.input,
    expectedOutput: t.expectedOutput,
    ...raw[i]
  }));
  const passed = results.filter((r) => r.verdict === 'accepted').length;
  const firstFailure = results.find((r) => r.verdict !== 'accepted' && r.verdict !== 'ran');
  const checked = results.filter((r) => r.verdict !== 'ran').length;
  const times = results.map((r) => r.timeMs).filter((x) => x != null);
  const mems = results.map((r) => r.memoryKb).filter((x) => x != null);

  return {
    mode,
    verdict: firstFailure ? firstFailure.verdict : checked ? 'accepted' : 'ran',
    passed,
    total: checked,
    results,
    runtimeMs: times.length ? Math.max(...times) : null,
    memoryKb: mems.length ? Math.max(...mems) : null
  };
};

// Student-written tests for "Run": up to 5, expected output optional.
export const cleanCustomTests = (raw) => {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 5).map((t) => {
    const expected = typeof t?.expectedOutput === 'string' && t.expectedOutput.trim() !== '' ? t.expectedOutput.slice(0, 20000) : undefined;
    return { input: String(t?.input ?? '').slice(0, 20000), ...(expected !== undefined && { expectedOutput: expected }), hidden: false, custom: true };
  });
};

// Strips hidden test details before sending results to a student.
export const publicResults = (run) => ({
  ...run,
  results: run.results.map((r, i) => (r.hidden
    ? { index: i + 1, hidden: true, verdict: r.verdict }
    : { index: i + 1, hidden: false, custom: Boolean(r.custom), verdict: r.verdict, input: r.input, expectedOutput: r.expectedOutput ?? null, stdout: r.stdout, stderr: r.stderr, timeMs: r.timeMs }))
});
