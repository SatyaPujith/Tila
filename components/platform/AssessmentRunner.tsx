// Timed assessment screen. The countdown is display-only: it is derived from the
// server's expiresAt and the client/server clock offset. The server rejects saves
// after expiry and auto-submits the last saved answers.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Play, Send, Save, CheckCircle2, AlertTriangle, ShieldAlert } from 'lucide-react';
import { platformApi, CustomTest } from '../../services/platformApi';
import { Badge, Btn, Modal, Notify, Spinner, cx } from './ui';
import { CodePane, QuestionStatement, SolverLayout, TestPanel, starterFor } from './coding';
import { DEFAULT_PROCTORING, Proctoring, ProctorBlocker, exitFullscreen, useProctoring } from './proctoring';
import { isTouched } from './codeModes';

const AUTOSAVE_MS = 8000;

const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h > 0 ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

export const AssessmentRunner: React.FC<{ attemptId: string; notify: Notify; onExit: () => void }> = ({ attemptId, notify, onExit }) => {
  const [attempt, setAttempt] = useState<any>(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const [answers, setAnswers] = useState<Record<string, { type: string; language?: string; code?: string; selectedOption?: number }>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [offset, setOffset] = useState(0); // serverNow - clientNow
  const [now, setNow] = useState(Date.now());
  const [runResult, setRunResult] = useState<any>(null);
  const [running, setRunning] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [customTests, setCustomTests] = useState<Record<string, CustomTest[]>>({});
  const [panelTab, setPanelTab] = useState<'tests' | 'results'>('tests');
  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  const dirtyRef = useRef(dirty);
  answersRef.current = answers;
  dirtyRef.current = dirty;

  const load = useCallback(async () => {
    try {
      const a = await platformApi.assessments.attempt(attemptId);
      setOffset(new Date(a.serverNow).getTime() - Date.now());
      setAttempt(a);
      const initial: Record<string, any> = {};
      for (const q of a.questions) {
        const saved = a.answers.find((x: any) => String(x.questionId) === String(q.id));
        if (q.type === 'mcq') {
          initial[q.id] = { type: 'mcq', selectedOption: saved?.selectedOption ?? null };
        } else {
          const lang = saved?.language || (a.assessment.allowedLanguages.includes('python') ? 'python' : a.assessment.allowedLanguages[0]);
          initial[q.id] = { type: 'coding', language: lang, code: saved?.code ?? starterFor(q, lang) };
        }
      }
      setAnswers(initial);
      if (a.status !== 'in_progress') submittedRef.current = true;
    } catch (e: any) {
      setError(e.message);
    }
  }, [attemptId]);

  useEffect(() => { load(); }, [load]);

  // Clock tick
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const saveDirty = useCallback(async () => {
    const ids = Object.keys(dirtyRef.current).filter((k) => dirtyRef.current[k]);
    if (!ids.length || submittedRef.current) return true;
    setSaveState('saving');
    try {
      for (const id of ids) {
        const a = answersRef.current[id];
        const body: any = { questionId: id, type: a.type };
        if (a.type === 'mcq') {
          body.selectedOption = a.selectedOption;
        } else {
          body.language = a.language;
          body.code = a.code;
        }
        const r = await platformApi.assessments.saveAnswer(attemptId, body);
        if (r?.serverNow) setOffset(new Date(r.serverNow).getTime() - Date.now());
        setDirty((d) => ({ ...d, [id]: false }));
      }
      setSaveState('saved');
      return true;
    } catch (e: any) {
      setSaveState('error');
      if (/time is up|closed/i.test(e.message)) {
        submittedRef.current = true;
        notify('Time is up. Your last saved answers were submitted.', 'warning');
        load();
      }
      return false;
    }
  }, [attemptId, load, notify]);

  // Autosave loop
  useEffect(() => {
    const t = setInterval(() => { saveDirty(); }, AUTOSAVE_MS);
    return () => clearInterval(t);
  }, [saveDirty]);

  // Exam-mode proctoring: tab/window switches, full screen, monitors, AI extensions,
  // copy/paste and right-click. Violations are counted on the server.
  const proctoring: Proctoring = { ...DEFAULT_PROCTORING, ...(attempt?.assessment?.proctoring || {}) };
  const examActive = attempt?.status === 'in_progress';
  const onTerminated = useCallback(() => {
    submittedRef.current = true;
    notify('Your test was submitted automatically because the malpractice limit was reached.', 'error');
    load();
  }, [load, notify]);
  const proctor = useProctoring({
    attemptId,
    proctoring,
    active: examActive,
    initialViolations: attempt?.violations || 0,
    onTerminated,
    notify
  });
  // Leave full screen once the test is over.
  useEffect(() => { if (attempt && attempt.status !== 'in_progress') exitFullscreen(); }, [attempt?.status]);

  const submit = useCallback(async (auto = false) => {
    if (submittedRef.current && !auto) return;
    setSubmitting(true);
    await saveDirty();
    try {
      await platformApi.assessments.submit(attemptId);
      submittedRef.current = true;
      notify(auto ? 'Time is up. Your answers were submitted.' : 'Assessment submitted', auto ? 'warning' : 'success');
      await load();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setSubmitting(false);
      setConfirmSubmit(false);
    }
  }, [attemptId, load, notify, saveDirty]);

  const remaining = attempt ? new Date(attempt.expiresAt).getTime() - (now + offset) : 0;

  // Auto-submit when the (server-derived) clock reaches zero.
  useEffect(() => {
    if (attempt?.status === 'in_progress' && remaining <= 0 && !submittedRef.current) submit(true);
  }, [remaining <= 0, attempt?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll for evaluation results after submission.
  useEffect(() => {
    if (!attempt || attempt.status === 'in_progress' || attempt.evaluationStatus === 'done' || attempt.evaluationStatus === 'failed') return;
    const t = setTimeout(load, 3000);
    return () => clearTimeout(t);
  }, [attempt, load]);

  if (error) return <div className="p-8 text-center"><div className="text-red-400 mb-4">{error}</div><Btn onClick={onExit}>Back</Btn></div>;
  if (!attempt) return <Spinner label="Loading assessment..." />;

  // ----- Submitted view -----
  if (attempt.status !== 'in_progress') {
    return (
      <div className="max-w-3xl mx-auto p-8">
        <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-8 text-center">
          <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-white">{attempt.assessment.title}</h2>
          <p className="text-zinc-400 mt-1">{attempt.terminatedForMalpractice
            ? 'Submitted automatically because the malpractice limit was reached. Your lecturer can see the recorded events.'
            : attempt.status === 'auto_submitted' ? 'Submitted automatically when time ran out.' : 'Your answers have been submitted.'}</p>
          {attempt.violations > 0 && <p className="text-xs text-amber-300 mt-1">Malpractice events recorded: {attempt.violations}</p>}
          {attempt.score !== undefined ? (
            <div className="mt-6">
              <div className="text-4xl font-bold text-violet-400">{attempt.score} <span className="text-lg text-zinc-500">/ {attempt.maxScore}</span></div>
              <div className="mt-4 text-left space-y-1.5">
                {attempt.results?.map((r: any) => {
                  const q = attempt.questions.find((x: any) => String(x.id) === String(r.questionId));
                  return (
                    <div key={r.questionId} className="flex items-center gap-2 border border-zinc-800 rounded-lg px-3 py-2 text-sm">
                      <span className="flex-1 text-white">{q?.title || 'Question'}</span>
                      <Badge tone={r.verdict === 'accepted' ? 'accepted' : r.verdict === 'not_attempted' ? 'draft' : 'wrong_answer'}>{r.verdict}</Badge>
                      <span className="text-zinc-400">{r.passed}/{r.total} tests</span>
                      <span className="text-violet-300 font-semibold w-20 text-right">{r.marksAwarded}/{r.maxMarks}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-500 mt-6">
              {attempt.evaluationStatus === 'done' ? 'Results will be visible when your lecturer releases them.' : 'Evaluating your code...'}
            </p>
          )}
          <Btn className="mt-6" onClick={onExit}>Back to assessments</Btn>
        </div>
      </div>
    );
  }

  const q = attempt.questions[active];
  const ans = answers[q.id];
  const lowTime = remaining < 5 * 60_000;
  const isMCQ = q.type === 'mcq';

  const setAns = (patch: any) => {
    setAnswers((a) => {
      const cur = a[q.id];
      const next = { ...cur, ...patch };
      if (!isMCQ && patch.language && patch.language !== cur.language && patch.code === undefined) {
        if (!isTouched(cur.language, cur.code, starterFor(q, cur.language))) next.code = starterFor(q, patch.language);
      }
      return { ...a, [q.id]: next };
    });
    setDirty((d) => ({ ...d, [q.id]: true }));
    setSaveState('idle');
  };

  const selectMCQOption = (optionIndex: number) => {
    setAns({ selectedOption: optionIndex });
  };

  const run = async () => {
    setRunning(true);
    setPanelTab('results');
    try {
      const custom = (customTests[q.id] || []).filter((t) => t.input.trim() || (t.expectedOutput || '').trim());
      setRunResult(await platformApi.assessments.run(attemptId, { questionId: q.id, language: ans.language, code: ans.code, customTests: custom }));
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setRunning(false);
    }
  };

  return (
    // Exam mode covers the whole viewport (no sidebar); text selection is off outside the editor.
    <div className={cx('fixed inset-0 z-[100] bg-black flex flex-col min-h-0', proctoring.disableCopyPaste && 'select-none')}>
      <div className="flex items-center gap-3 px-4 py-2 border-b border-zinc-800 bg-zinc-950">
        <div className="font-bold text-white truncate">{attempt.assessment.title}</div>
        <div className="flex gap-1 ml-2 overflow-x-auto">
          {attempt.questions.map((x: any, i: number) => (
            <button key={x.id} onClick={() => { setActive(i); setRunResult(null); }}
              className={cx('w-8 h-8 rounded-lg text-xs font-bold border', i === active ? 'bg-violet-600 border-violet-500 text-white' : 'bg-zinc-900 border-zinc-800 text-zinc-400', dirty[x.id] && 'ring-1 ring-amber-500')}>
              {i + 1}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-[11px] text-zinc-500 flex items-center gap-1">
            <Save className="w-3 h-3" />{saveState === 'saving' ? 'Saving...' : saveState === 'saved' ? 'Saved' : saveState === 'error' ? 'Save failed' : Object.values(dirty).some(Boolean) ? 'Unsaved changes' : 'All changes saved'}
          </span>
          <span className={cx('flex items-center gap-1.5 font-mono font-bold text-sm px-2.5 py-1 rounded-lg', lowTime ? 'bg-red-950 text-red-300' : 'bg-zinc-900 text-white')}>
            <Clock className="w-3.5 h-3.5" />{fmtClock(remaining)}
          </span>
          <span title="Tab/window switches, leaving full screen, extra monitors and AI extensions"
            className={cx('flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg', proctor.violations > 0 ? 'bg-red-950 text-red-300' : 'bg-zinc-900 text-zinc-400')}>
            <ShieldAlert className="w-3.5 h-3.5" />Malpractice {proctor.violations}{proctoring.maxViolations > 0 ? `/${proctoring.maxViolations}` : ''}
          </span>
          <Btn variant="success" size="sm" onClick={() => setConfirmSubmit(true)}><Send className="w-3.5 h-3.5" />Submit test</Btn>
        </div>
      </div>
      <div className="px-4 py-1.5 text-[11px] text-amber-300 bg-amber-950/30 border-b border-amber-900/40 flex items-center gap-1.5">
        <AlertTriangle className="w-3 h-3 flex-shrink-0" />
        <span className="flex-1 truncate">
          {proctor.lastWarning || `Exam mode: switching tabs or windows${proctoring.requireFullscreen ? ', leaving full screen' : ''} is recorded as malpractice${proctoring.disableCopyPaste ? '. Copy, paste and right-click are disabled' : ''}${!attempt.assessment.aiAssistAllowed ? '. AI tutor is off' : ''}.`}
        </span>
        {proctor.lastWarning && <button onClick={proctor.clearWarning} className="text-amber-500 hover:text-amber-200">dismiss</button>}
      </div>
      {proctoring.requireFullscreen && !proctor.fullscreen && <ProctorBlocker reason="fullscreen" violations={proctor.violations} maxViolations={proctoring.maxViolations} />}
      {proctoring.blockMultipleScreens && proctor.multipleScreens && <ProctorBlocker reason="screens" violations={proctor.violations} maxViolations={proctoring.maxViolations} />}
      
      {isMCQ ? (
        // MCQ Interface
        <div className="flex-1 overflow-auto p-6">
          <div className="max-w-4xl mx-auto space-y-6">
            <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-6">
              <div className="flex items-center gap-2 mb-4">
                <Badge tone="sky">MCQ</Badge>
                <Badge>{q.difficulty}</Badge>
                <span className="text-xs text-zinc-500 ml-auto">{q.topic}</span>
              </div>
              <h3 className="text-xl font-bold text-white mb-4">{q.title}</h3>
              <div className="prose prose-invert max-w-none mb-6">
                <QuestionStatement question={q} showEditorial={false} />
              </div>
            </div>

            <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-6">
              <h4 className="text-sm font-semibold text-zinc-400 mb-4">Select the correct answer:</h4>
              <div className="space-y-3">
                {q.options?.map((option: string, i: number) => (
                  <label
                    key={i}
                    className={cx(
                      'flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all',
                      ans.selectedOption === i
                        ? 'border-violet-500 bg-violet-950/30'
                        : 'border-zinc-800 hover:border-zinc-700 bg-zinc-900/40'
                    )}
                  >
                    <input
                      type="radio"
                      name={`mcq-${q.id}`}
                      checked={ans.selectedOption === i}
                      onChange={() => selectMCQOption(i)}
                      className="mt-1 flex-shrink-0"
                      disabled={!proctoring.disableCopyPaste}
                    />
                    <div className="flex-1">
                      <div className="text-xs font-semibold text-zinc-500 mb-1">
                        Option {String.fromCharCode(65 + i)}
                      </div>
                      <div className="text-sm text-zinc-200">{option}</div>
                    </div>
                  </label>
                ))}
              </div>
              {ans.selectedOption !== null && (
                <div className="mt-4 p-3 bg-emerald-950/30 border border-emerald-800/50 rounded-lg text-sm text-emerald-300">
                  ✓ You selected Option {String.fromCharCode(65 + (ans.selectedOption ?? 0))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => saveDirty()}>
                <Save className="w-3.5 h-3.5" />Save answer
              </Btn>
            </div>
          </div>
        </div>
      ) : (
        // Coding Interface
        <SolverLayout
          storageKey="assessment"
          problem={<div className="p-4"><QuestionStatement question={q} showEditorial={false} /></div>}
          editor={
            <CodePane
              language={ans.language}
              languages={attempt.assessment.allowedLanguages.filter((l: string) => (q.languages || []).includes(l))}
              onLanguage={(l, c) => setAns(c !== undefined ? { language: l, code: c } : { language: l })}
              code={ans.code}
              onCode={(c) => setAns({ code: c })}
              starterOf={(l) => starterFor(q, l)}
              allowConvert={!!attempt.assessment.aiAssistAllowed}
              examMode={proctoring.disableCopyPaste}
              modelKey={`attempt-${attemptId}-${q.id}`}
              toolbar={<>
                <Btn variant="ghost" size="sm" onClick={() => saveDirty()}><Save className="w-3.5 h-3.5" />Save</Btn>
                <Btn variant="outline" size="sm" loading={running} onClick={run}><Play className="w-3.5 h-3.5" />Run</Btn>
              </>}
            />
          }
          bottom={
            <TestPanel
              samples={q.samples || []}
              customTests={customTests[q.id] || []}
              setCustomTests={(t) => setCustomTests({ ...customTests, [q.id]: t })}
              result={runResult}
              resultKind="run"
              busyLabel={running ? 'Running tests...' : undefined}
              tab={panelTab}
              setTab={setPanelTab}
            />
          }
        />
      )}
      {confirmSubmit && (
        <Modal title="Submit assessment?" onClose={() => setConfirmSubmit(false)} footer={<>
          <Btn variant="ghost" onClick={() => setConfirmSubmit(false)}>Keep working</Btn>
          <Btn variant="success" loading={submitting} onClick={() => submit(false)}>Submit now</Btn>
        </>}>
          <p className="text-sm text-zinc-300">You will not be able to change your answers after submitting.</p>
          <ul className="mt-3 text-xs text-zinc-400 space-y-1">
            {attempt.questions.map((x: any, i: number) => {
              const a = answers[x.id];
              let started = false;
              if (x.type === 'mcq') {
                started = a?.selectedOption !== null && a?.selectedOption !== undefined;
              } else {
                started = a && isTouched(a.language, a.code, starterFor(x, a.language));
              }
              return <li key={x.id}>Q{i + 1}. {x.title} ({x.type === 'mcq' ? 'MCQ' : 'Coding'}) — {started ? <span className="text-emerald-400">answered</span> : <span className="text-amber-400">not attempted</span>}</li>;
            })}
          </ul>
        </Modal>
      )}
    </div>
  );
};
