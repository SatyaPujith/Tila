// Shared coding components: problem statement, editor pane, run results, and the
// practice solver used by students (and lecturers previewing questions).
import React, { useEffect, useMemo, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  ArrowLeft, Bookmark, BookmarkCheck, Play, Send, AlertTriangle, CheckCircle2, XCircle, Lock, Lightbulb,
  GripVertical, GripHorizontal, PanelLeftClose, PanelLeftOpen, Maximize2, Minimize2, Plus, Trash2,
  FileCode2, Braces, Wand2, History, FilePlus2, Loader2
} from 'lucide-react';
import { platformApi, CustomTest } from '../../services/platformApi';
import { dataCache } from '../../services/dataCache';
import { Badge, Btn, Markdown, Modal, Notify, Spinner, Select, cx, fmtDate, useLoad } from './ui';
import { CodeMode, composeFunction, functionPart, isTouched, modeOf, templateFor } from './codeModes';
import { useTheme } from '../../utils/theme';
import { MONACO_LIGHT_THEME, monacoBeforeMount } from '../../utils/monacoTheme';

export const LANGUAGE_LABELS: Record<string, string> = { python: 'Python 3', javascript: 'JavaScript (Node)', java: 'Java', cpp: 'C++', c: 'C' };
const MONACO_LANG: Record<string, string> = { python: 'python', javascript: 'javascript', java: 'java', cpp: 'cpp', c: 'c' };

export const DEFAULT_STARTER: Record<string, string> = {
  python: 'import sys\n\ndef main():\n    data = sys.stdin.read().split()\n    # write your solution here\n\nmain()\n',
  javascript: "const data = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/);\n// write your solution here\n",
  java: 'import java.util.*;\nimport java.io.*;\n\npublic class Main {\n    public static void main(String[] args) throws IOException {\n        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));\n        // write your solution here\n    }\n}\n',
  cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // write your solution here\n    return 0;\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n    // write your solution here\n    return 0;\n}\n'
};

export const starterFor = (question: any, lang: string) => question?.starterCode?.[lang] || DEFAULT_STARTER[lang] || '';

const Pre: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <pre className="bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 text-xs font-mono text-zinc-200 whitespace-pre-wrap break-all">{children || ' '}</pre>
);

export const QuestionStatement: React.FC<{ question: any; showEditorial?: boolean }> = ({ question, showEditorial = true }) => {
  const [showHints, setShowHints] = useState(false);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-white">{question.title}</h2>
        <div className="flex flex-wrap gap-1.5 mt-2">
          <Badge>{question.difficulty}</Badge>
          <Badge tone="zinc">{question.topic}</Badge>
          {question.scope && <Badge tone={question.scope}>{question.scope === 'global' ? 'NextGen bank' : 'College'}</Badge>}
          {(question.companyTags || []).slice(0, 5).map((t: string) => <Badge key={t} tone="zinc">{t}</Badge>)}
          {question.marks != null && <Badge tone="evaluated">{`${question.marks} marks`}</Badge>}
        </div>
      </div>
      <Markdown text={question.statement} />
      {question.inputFormat && <div><div className="text-xs font-bold text-zinc-400 mb-1">Input</div><Markdown text={question.inputFormat} /></div>}
      {question.outputFormat && <div><div className="text-xs font-bold text-zinc-400 mb-1">Output</div><Markdown text={question.outputFormat} /></div>}
      {question.constraints && <div><div className="text-xs font-bold text-zinc-400 mb-1">Constraints</div>
        {/!\[[^\]]*\]\(/.test(question.constraints) ? <Markdown text={question.constraints} /> : <Pre>{question.constraints}</Pre>}</div>}
      {(question.samples || []).map((s: any, i: number) => (
        <div key={i} className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div><div className="text-xs font-bold text-zinc-400 mb-1">Sample input {i + 1}</div><Pre>{s.input}</Pre></div>
          <div><div className="text-xs font-bold text-zinc-400 mb-1">Sample output {i + 1}</div><Pre>{s.output}</Pre></div>
          {s.explanation && <Markdown text={s.explanation} className="md:col-span-2 !text-xs !text-zinc-400" />}
        </div>
      ))}
      {question.hints?.length > 0 && (
        <div>
          <button className="flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300" onClick={() => setShowHints(!showHints)}>
            <Lightbulb className="w-3.5 h-3.5" />{showHints ? 'Hide hints' : `Show hints (${question.hints.length})`}
          </button>
          {showHints && <ol className="list-decimal pl-5 mt-2 text-sm text-zinc-400 space-y-1">{question.hints.map((h: string, i: number) => <li key={i}>{h}</li>)}</ol>}
        </div>
      )}
      {showEditorial && question.editorial && (
        <div className="border-t border-zinc-800 pt-3">
          <div className="text-xs font-bold text-emerald-400 mb-1">Editorial</div>
          <Markdown text={question.editorial} />
          {(question.timeComplexity || question.spaceComplexity) && (
            <div className="text-xs text-zinc-500 mt-1">Time {question.timeComplexity || '—'} · Space {question.spaceComplexity || '—'}</div>
          )}
        </div>
      )}
    </div>
  );
};

// The editor owns its text (uncontrolled). Feeding `value` back on every render makes
// Monaco overwrite keystrokes typed between renders, so external changes (Reset,
// loading an old submission, switching question) are pushed in explicitly instead.
//
// `code` is always the complete program. In Function mode the editor shows only the
// student's function and wraps it with the driver on every change (see codeModes.ts).
const STASH_PREFIX = 'tila:codestash:';
const readStash = (key: string | undefined, lang: string, mode: CodeMode) => {
  if (!key) return null;
  try { return localStorage.getItem(`${STASH_PREFIX}${key}:${lang}:${mode}`); } catch { return null; }
};
const writeStash = (key: string | undefined, lang: string, mode: CodeMode, code: string) => {
  if (!key) return;
  try { localStorage.setItem(`${STASH_PREFIX}${key}:${lang}:${mode}`, code); } catch { /* storage full */ }
};
export const preferredCodeMode = (): CodeMode => {
  try { return localStorage.getItem('tila:code-mode') === 'function' ? 'function' : 'script'; } catch { return 'script'; }
};

export const CodePane: React.FC<{
  language: string;
  languages: string[];
  /** Called with the new language and, when the editor decided it, the code to use for it. */
  onLanguage: (l: string, code?: string) => void;
  code: string;
  onCode: (c: string) => void;
  readOnly?: boolean;
  toolbar?: React.ReactNode;
  examMode?: boolean;
  modelKey?: string;
  /** Script starter for a language (question starter code). */
  starterOf?: (lang: string) => string;
  /** Code the student already has for another language (practice drafts). */
  savedCodeFor?: (lang: string) => string | undefined;
  /** Offer "Convert with AI" when switching language. */
  allowConvert?: boolean;
}> = ({
  language, languages, onLanguage, code, onCode, readOnly, toolbar, examMode, modelKey, starterOf, savedCodeFor, allowConvert = true
}) => {
  const editorRef = React.useRef<any>(null);
  const [appTheme] = useTheme();
  const mode: CodeMode = modeOf(language, code);
  const visible = mode === 'function' ? (functionPart(language, code) as string) : code;
  // Recent values produced by typing. While React catches up, `visible` can briefly be
  // an older one of these; those must never be written back into the editor.
  const emitted = React.useRef<string[]>([visible]);
  const onCodeRef = React.useRef(onCode);
  onCodeRef.current = onCode;
  const modeRef = React.useRef(mode);
  modeRef.current = mode;
  const langRef = React.useRef(language);
  langRef.current = language;
  const fallbackKey = React.useId();
  const path = `tila://${modelKey || fallbackKey}/${language}`;
  const [pendingLang, setPendingLang] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState('');
  const [showProgram, setShowProgram] = useState(false);

  const scriptStarter = (l: string) => (starterOf ? starterOf(l) : DEFAULT_STARTER[l] || '');

  useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    // Caught up with the editor: forget older values so "Reset" to an earlier text still applies.
    if (visible === ed.getValue()) { emitted.current = [visible]; return; }
    if (!emitted.current.includes(visible)) {
      ed.setValue(visible); // external change: reset, loaded submission, language or mode switch
      emitted.current = [visible];
    }
  }, [visible, path]);

  // ----- Script / Function -----
  const switchMode = (next: CodeMode) => {
    if (next === mode || readOnly) return;
    writeStash(modelKey, language, mode, code);
    try { localStorage.setItem('tila:code-mode', next); } catch { /* ignore */ }
    const saved = readStash(modelKey, language, next);
    onCode(saved && modeOf(language, saved) === next ? saved : templateFor(language, next, scriptStarter(language)));
  };

  // ----- Language switch -----
  const savedFor = (l: string) => {
    const fromParent = savedCodeFor?.(l);
    if (fromParent && isTouched(l, fromParent, scriptStarter(l))) return fromParent;
    const stashed = readStash(modelKey, l, mode);
    return stashed && isTouched(l, stashed, scriptStarter(l)) ? stashed : null;
  };
  const applyLanguage = (l: string, nextCode: string) => {
    writeStash(modelKey, language, mode, code);
    setPendingLang(null);
    setConvertError('');
    onLanguage(l, nextCode);
  };
  const requestLanguage = (l: string) => {
    if (l === language) return;
    if (!isTouched(language, code, scriptStarter(language))) {
      applyLanguage(l, savedFor(l) || templateFor(l, mode, scriptStarter(l)));
    } else {
      setConvertError('');
      setPendingLang(l);
    }
  };
  const convert = async (l: string) => {
    setConverting(true);
    setConvertError('');
    try {
      const r = await platformApi.ai.convertCode({ code: visible, from: language, to: l, mode });
      applyLanguage(l, mode === 'function' ? composeFunction(l, r.code) : r.code);
    } catch (e: any) {
      setConvertError(e?.message || 'Conversion failed');
    } finally {
      setConverting(false);
    }
  };

  const pendingSaved = pendingLang ? savedFor(pendingLang) : null;
  const fromLabel = LANGUAGE_LABELS[language] || language;
  const toLabel = pendingLang ? LANGUAGE_LABELS[pendingLang] || pendingLang : '';

  return (
  <div className="flex flex-col h-full min-h-0 border border-zinc-800 rounded-xl overflow-hidden bg-[var(--editor-bg)]">
    <div className="flex items-center justify-between gap-2 px-2 py-1.5 bg-zinc-950 border-b border-zinc-800">
      <div className="flex items-center gap-2 min-w-0">
        <Select value={language} onChange={(e) => requestLanguage(e.target.value)} className="!w-40 !py-1 !text-xs" disabled={readOnly}>
          {languages.map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l] || l}</option>)}
        </Select>
        <div className="flex items-center p-0.5 rounded-lg bg-zinc-900 border border-zinc-800" role="radiogroup" aria-label="Code mode">
          {(['script', 'function'] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} disabled={readOnly} onClick={() => switchMode(m)}
              title={m === 'script' ? 'Write the whole program: read the input and print the answer yourself' : 'Write only solve(): NextGen reads the input and prints what you return'}
              className={cx('flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors',
                mode === m ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white')}>
              {m === 'script' ? <FileCode2 className="w-3 h-3" /> : <Braces className="w-3 h-3" />}
              {m === 'script' ? 'Script' : 'Function'}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2">{toolbar}</div>
    </div>
    {mode === 'function' && (
      <div className="flex items-center gap-2 px-3 py-1 text-[11px] text-zinc-400 bg-violet-950/20 border-b border-zinc-800">
        <Braces className="w-3 h-3 text-violet-400 shrink-0" />
        <span className="truncate">Function mode: write <code className="text-violet-300">solve</code>. The input is passed in as text and whatever you return is printed.</span>
        <button type="button" className="ml-auto shrink-0 text-violet-300 hover:text-white" onClick={() => setShowProgram(true)}>See full program</button>
      </div>
    )}
    <div className="flex-1 min-h-0">
      <Editor
        height="100%"
        beforeMount={monacoBeforeMount}
        theme={appTheme === 'light' ? MONACO_LIGHT_THEME : 'vs-dark'}
        path={path}
        language={MONACO_LANG[language] || 'plaintext'}
        defaultValue={visible}
        onMount={(ed) => {
          editorRef.current = ed;
          if (ed.getValue() !== visible) ed.setValue(visible);
          emitted.current = [visible];
        }}
        onChange={(v) => {
          const text = v ?? '';
          emitted.current = [...emitted.current.slice(-49), text];
          onCodeRef.current(modeRef.current === 'function' ? composeFunction(langRef.current, text) : text);
        }}
        options={{
          minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, readOnly, automaticLayout: true, tabSize: 4,
          // Exam mode: no editor context menu (copy/paste entries) and no drag-and-drop of text.
          ...(examMode && { contextmenu: false, dragAndDrop: false, dropIntoEditor: { enabled: false }, copyWithSyntaxHighlighting: false })
        }}
      />
    </div>
    {pendingLang && (
      <Modal title={`Switch to ${toLabel}?`} onClose={() => !converting && setPendingLang(null)}>
        <p className="text-sm text-zinc-400 mb-4">
          You have {mode === 'function' ? 'a function' : 'code'} written in {fromLabel}. What should the {toLabel} editor start with?
          Your {fromLabel} code is kept, so you can switch back to it.
        </p>
        <div className="space-y-2">
          {allowConvert && (
            <ChoiceButton icon={<Wand2 className="w-4 h-4 text-fuchsia-300" />} loading={converting} disabled={converting}
              title={`Convert my ${mode === 'function' ? 'function' : 'code'} to ${toLabel}`}
              text={`AI rewrites the same logic in ${toLabel}${mode === 'function' ? ' and keeps the solve() function' : ''}. Check it before you submit.`}
              onClick={() => convert(pendingLang)} />
          )}
          {pendingSaved && (
            <ChoiceButton icon={<History className="w-4 h-4 text-sky-300" />} disabled={converting}
              title={`Continue my earlier ${toLabel} code`} text="Open the code you already wrote in this language."
              onClick={() => applyLanguage(pendingLang, pendingSaved)} />
          )}
          <ChoiceButton icon={<FilePlus2 className="w-4 h-4 text-emerald-300" />} disabled={converting}
            title="Start from scratch" text={`Empty ${toLabel} ${mode === 'function' ? 'solve() function' : 'program'} template.`}
            onClick={() => applyLanguage(pendingLang, templateFor(pendingLang, mode, scriptStarter(pendingLang)))} />
        </div>
        {convertError && <div className="mt-3 text-xs text-red-400">{convertError}</div>}
        <div className="flex justify-end mt-4"><Btn variant="ghost" disabled={converting} onClick={() => setPendingLang(null)}>Stay in {fromLabel}</Btn></div>
      </Modal>
    )}
    {showProgram && (
      <Modal title="Full program that runs" wide onClose={() => setShowProgram(false)}>
        <p className="text-xs text-zinc-500 mb-2">Your function is placed between the marked lines. The rest reads the input, calls <code>solve</code> and prints the result.</p>
        <Pre>{code}</Pre>
      </Modal>
    )}
  </div>
  );
};

const ChoiceButton: React.FC<{ icon: React.ReactNode; title: string; text: string; onClick: () => void; disabled?: boolean; loading?: boolean }> = ({ icon, title, text, onClick, disabled, loading }) => (
  <button type="button" onClick={onClick} disabled={disabled}
    className="w-full flex items-start gap-3 text-left px-3 py-2.5 rounded-xl border border-zinc-800 bg-zinc-900/50 hover:border-violet-500/70 hover:bg-zinc-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
    <span className="mt-0.5">{loading ? <Loader2 className="w-4 h-4 animate-spin text-zinc-400" /> : icon}</span>
    <span>
      <span className="block text-sm font-semibold text-white">{loading ? 'Converting...' : title}</span>
      <span className="block text-xs text-zinc-500 mt-0.5">{text}</span>
    </span>
  </button>
);

const VERDICT_TEXT: Record<string, string> = {
  accepted: 'Accepted', wrong_answer: 'Wrong answer', runtime_error: 'Runtime error', compile_error: 'Compilation error',
  time_limit: 'Time limit exceeded', error: 'Execution error', ran: 'Ran'
};

// ---------- Resizable solver layout (problem | editor / tests), like the AI Lab ----------

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const readLayout = (key: string) => {
  try { return JSON.parse(localStorage.getItem(`tila:layout:${key}`) || '{}'); } catch { return {}; }
};

export const SolverLayout: React.FC<{
  storageKey: string;
  problem: React.ReactNode;
  editor: React.ReactNode;
  bottom: React.ReactNode;
}> = ({ storageKey, problem, editor, bottom }) => {
  const saved = readLayout(storageKey);
  const [leftPct, setLeftPct] = useState<number>(saved.leftPct ?? 42);
  const [bottomPct, setBottomPct] = useState<number>(saved.bottomPct ?? 35);
  const [problemHidden, setProblemHidden] = useState<boolean>(Boolean(saved.problemHidden));
  const [bottomMax, setBottomMax] = useState(false);
  const [drag, setDrag] = useState<'' | 'x' | 'y'>('');
  const rootRef = React.useRef<HTMLDivElement>(null);
  const rightRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    localStorage.setItem(`tila:layout:${storageKey}`, JSON.stringify({ leftPct, bottomPct, problemHidden }));
  }, [storageKey, leftPct, bottomPct, problemHidden]);

  useEffect(() => {
    if (!drag) return;
    const move = (e: MouseEvent) => {
      if (drag === 'x' && rootRef.current) {
        const r = rootRef.current.getBoundingClientRect();
        setLeftPct(clamp(((e.clientX - r.left) / r.width) * 100, 18, 75));
      } else if (drag === 'y' && rightRef.current) {
        const r = rightRef.current.getBoundingClientRect();
        setBottomPct(clamp(((r.bottom - e.clientY) / r.height) * 100, 12, 80));
      }
    };
    const up = () => setDrag('');
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
  }, [drag]);

  const effectiveBottom = bottomMax ? 80 : bottomPct;

  return (
    <div ref={rootRef} className={cx('flex-1 min-h-0 flex relative', drag && 'select-none')}>
      {/* While dragging, a transparent overlay keeps Monaco from swallowing mouse events. */}
      {drag && <div className={cx('absolute inset-0 z-40', drag === 'x' ? 'cursor-col-resize' : 'cursor-row-resize')} />}

      {!problemHidden && (
        <>
          <div className="min-h-0 overflow-y-auto" style={{ width: `${leftPct}%` }}>{problem}</div>
          <div onMouseDown={(e) => { e.preventDefault(); setDrag('x'); }} onDoubleClick={() => setLeftPct(42)}
            title="Drag to resize · double-click to reset"
            className={cx('w-1.5 flex-shrink-0 cursor-col-resize flex items-center justify-center border-x border-zinc-800 hover:bg-violet-600/60 transition-colors', drag === 'x' ? 'bg-violet-600' : 'bg-zinc-950')}>
            <GripVertical className="w-3 h-3 text-zinc-600" />
          </div>
        </>
      )}

      <div ref={rightRef} className="flex-1 min-w-0 flex flex-col min-h-0 p-2 gap-0">
        <div className="flex items-center gap-1 pb-1.5">
          <button onClick={() => setProblemHidden(!problemHidden)} title={problemHidden ? 'Show problem' : 'Hide problem (wider editor)'}
            className="flex items-center gap-1 text-[11px] text-zinc-500 hover:text-white px-2 py-0.5 rounded hover:bg-zinc-900">
            {problemHidden ? <PanelLeftOpen className="w-3.5 h-3.5" /> : <PanelLeftClose className="w-3.5 h-3.5" />}{problemHidden ? 'Show problem' : 'Hide problem'}
          </button>
          <div className="flex-1" />
          <button onClick={() => { setLeftPct(42); setBottomPct(35); setProblemHidden(false); setBottomMax(false); }}
            className="text-[11px] text-zinc-600 hover:text-white px-2 py-0.5 rounded hover:bg-zinc-900">Reset layout</button>
        </div>
        <div className="min-h-0" style={{ height: `${100 - effectiveBottom}%` }}>{editor}</div>
        <div onMouseDown={(e) => { e.preventDefault(); setBottomMax(false); setDrag('y'); }} onDoubleClick={() => { setBottomPct(35); setBottomMax(false); }}
          title="Drag to resize · double-click to reset"
          className={cx('h-1.5 my-1 flex-shrink-0 cursor-row-resize rounded flex items-center justify-center hover:bg-violet-600/60 transition-colors', drag === 'y' ? 'bg-violet-600' : 'bg-zinc-900')}>
          <GripHorizontal className="w-3 h-3 text-zinc-600" />
        </div>
        <div className="min-h-0 flex-1 border border-zinc-800 rounded-xl bg-zinc-950 flex flex-col overflow-hidden">
          <BottomMaxContext.Provider value={{ max: bottomMax, toggle: () => setBottomMax(!bottomMax) }}>{bottom}</BottomMaxContext.Provider>
        </div>
      </div>
    </div>
  );
};

const BottomMaxContext = React.createContext<{ max: boolean; toggle: () => void }>({ max: false, toggle: () => {} });

// Bottom panel: sample + custom test cases, and results.
export const TestPanel: React.FC<{
  samples: { input: string; output: string }[];
  customTests: CustomTest[];
  setCustomTests: (t: CustomTest[]) => void;
  result: any;
  resultKind: 'run' | 'submit';
  busyLabel?: string;
  tab: 'tests' | 'results';
  setTab: (t: 'tests' | 'results') => void;
}> = ({ samples, customTests, setCustomTests, result, resultKind, busyLabel, tab, setTab }) => {
  const { max, toggle } = React.useContext(BottomMaxContext);
  const update = (i: number, patch: Partial<CustomTest>) => setCustomTests(customTests.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  return (
    <>
      <div className="flex items-center gap-1 px-2 border-b border-zinc-800 flex-shrink-0">
        {(['tests', 'results'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={cx('px-3 py-1.5 text-xs font-semibold border-b-2 -mb-px', tab === t ? 'border-violet-500 text-white' : 'border-transparent text-zinc-500 hover:text-zinc-300')}>
            {t === 'tests' ? `Test cases (${samples.length + customTests.length})` : 'Results'}
            {t === 'results' && result && <span className={cx('ml-1.5 inline-block w-1.5 h-1.5 rounded-full', result.verdict === 'accepted' || result.verdict === 'ran' ? 'bg-emerald-500' : 'bg-red-500')} />}
          </button>
        ))}
        <div className="flex-1" />
        <button onClick={toggle} title={max ? 'Restore' : 'Maximize'} className="text-zinc-500 hover:text-white p-1">
          {max ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {tab === 'results' ? (busyLabel ? <Spinner label={busyLabel} /> : <RunResults result={result} kind={resultKind} />) : (
          <div className="p-3 space-y-2 text-xs">
            {samples.map((s, i) => (
              <div key={`s${i}`} className="grid grid-cols-[auto_1fr_1fr] gap-2 items-start">
                <span className="text-zinc-500 pt-2 w-14">Sample {i + 1}</span>
                <Pre>{s.input}</Pre>
                <Pre>{s.output}</Pre>
              </div>
            ))}
            {customTests.map((t, i) => (
              <div key={`c${i}`} className="grid grid-cols-[auto_1fr_1fr_auto] gap-2 items-start">
                <span className="text-violet-300 pt-2 w-14">Custom {i + 1}</span>
                <textarea value={t.input} onChange={(e) => update(i, { input: e.target.value })} rows={2} placeholder="stdin"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg p-2 font-mono text-xs text-zinc-200 focus:outline-none focus:border-violet-500 resize-y" />
                <textarea value={t.expectedOutput || ''} onChange={(e) => update(i, { expectedOutput: e.target.value })} rows={2} placeholder="expected output (optional)"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg p-2 font-mono text-xs text-zinc-200 focus:outline-none focus:border-violet-500 resize-y" />
                <button onClick={() => setCustomTests(customTests.filter((_, j) => j !== i))} className="text-zinc-600 hover:text-red-400 pt-2"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
            {customTests.length < 5 && (
              <button onClick={() => setCustomTests([...customTests, { input: '', expectedOutput: '' }])}
                className="flex items-center gap-1 text-violet-400 hover:text-violet-300 pt-1"><Plus className="w-3.5 h-3.5" />Add custom test</button>
            )}
            <p className="text-[10px] text-zinc-600">"Run" uses the samples plus your custom tests. "Submit" is graded on the full hidden test set.</p>
          </div>
        )}
      </div>
    </>
  );
};

export const RunResults: React.FC<{ result: any; kind: 'run' | 'submit' }> = ({ result, kind }) => {
  if (!result) return <div className="text-xs text-zinc-600 p-3">Run your code against the sample tests, then submit for full evaluation.</div>;
  const ok = result.verdict === 'accepted' || result.verdict === 'ran';
  return (
    <div className="p-3 space-y-2 text-xs">
      {result.mode === 'ai-simulated' && (
        <div className="flex items-start gap-2 bg-amber-950/40 border border-amber-800/60 text-amber-200 rounded-lg p-2">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          <span>Development mode: outputs were predicted by AI, not executed. Set ONLINECOMPILER_API_KEY on the server for real execution.</span>
        </div>
      )}
      <div className="flex items-center gap-2">
        {ok ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <XCircle className="w-4 h-4 text-red-400" />}
        <span className={cx('font-bold text-sm', ok ? 'text-emerald-400' : 'text-red-400')}>{VERDICT_TEXT[result.verdict] || result.verdict}</span>
        {result.total > 0 && <span className="text-zinc-500">{result.passed}/{result.total} {kind === 'run' ? 'checked tests' : 'tests'} passed</span>}
        {result.runtimeMs != null && <span className="text-zinc-600">· {result.runtimeMs} ms</span>}
        {result.pointsAwarded > 0 && <Badge tone="evaluated">{`+${result.pointsAwarded} points`}</Badge>}
      </div>
      <div className="space-y-1.5">
        {result.results?.map((r: any) => (
          <div key={r.index} className="border border-zinc-800 rounded-lg p-2">
            <div className="flex items-center gap-2">
              <span className={r.custom ? 'text-violet-300' : 'text-zinc-400'}>{r.custom ? 'Custom test' : 'Test'} {r.index}</span>
              <Badge tone={r.verdict === 'accepted' ? 'accepted' : r.verdict === 'ran' ? 'scheduled' : 'wrong_answer'}>{VERDICT_TEXT[r.verdict] || r.verdict}</Badge>
              {r.hidden && <span className="flex items-center gap-1 text-zinc-600"><Lock className="w-3 h-3" />hidden</span>}
            </div>
            {!r.hidden && (r.verdict !== 'accepted' || r.custom) && (
              <div className={cx('grid grid-cols-1 gap-2 mt-2', r.expectedOutput != null ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
                <div><div className="text-zinc-500 mb-0.5">Input</div><Pre>{r.input}</Pre></div>
                {r.expectedOutput != null && <div><div className="text-zinc-500 mb-0.5">Expected</div><Pre>{r.expectedOutput}</Pre></div>}
                <div><div className="text-zinc-500 mb-0.5">Your output</div><Pre>{r.stdout}{r.stderr ? `\n${r.stderr}` : ''}</Pre></div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// Full practice screen for one question.
export const PracticeSolver: React.FC<{ questionId: string; notify: Notify; onBack: () => void }> = ({ questionId, notify, onBack }) => {
  const [question, setQuestion] = useState<any>(null);
  const [error, setError] = useState('');
  const [language, setLanguage] = useState('python');
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [result, setResult] = useState<any>(null);
  const [resultKind, setResultKind] = useState<'run' | 'submit'>('run');
  const [busy, setBusy] = useState<'' | 'run' | 'submit'>('');
  const [history, setHistory] = useState<any[]>([]);
  const [tab, setTab] = useState<'problem' | 'submissions'>('problem');
  const [panelTab, setPanelTab] = useState<'tests' | 'results'>('tests');
  const [customTests, setCustomTests] = useState<CustomTest[]>([]);
  const draftKey = `tila:draft:${questionId}`;

  useEffect(() => {
    setQuestion(null);
    setResult(null);
    platformApi.questions.get(questionId).then((q) => {
      setQuestion(q);
      const saved = JSON.parse(localStorage.getItem(draftKey) || '{}');
      const first = q.languages?.includes(saved.language) ? saved.language : (q.languages?.[0] || 'python');
      setLanguage(first);
      setCodes(saved.codes || {});
    }).catch((e) => setError(e.message));
    platformApi.submissions.history(questionId).then(setHistory).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionId]);

  // New questions open in the mode the student used last (Script or Function).
  const freshCode = (lang: string) => templateFor(lang, preferredCodeMode(), starterFor(question, lang));
  const code = codes[language] ?? freshCode(language);
  const saveDraft = (lang: string, next: Record<string, string>) => {
    setCodes(next);
    localStorage.setItem(draftKey, JSON.stringify({ language: lang, codes: next }));
  };
  const setCode = (c: string) => saveDraft(language, { ...codes, [language]: c });
  const changeLanguage = (l: string, c?: string) => {
    setLanguage(l);
    saveDraft(l, c !== undefined ? { ...codes, [l]: c } : codes);
  };

  const act = async (kind: 'run' | 'submit') => {
    setBusy(kind);
    setPanelTab('results');
    try {
      const body = { questionId, language, code };
      const r = kind === 'run'
        ? await platformApi.submissions.run({ ...body, customTests: customTests.filter((t) => t.input.trim() || (t.expectedOutput || '').trim()) })
        : await platformApi.submissions.submit(body);
      setResult(r);
      setResultKind(kind);
      if (kind === 'submit') {
        // Show the new status in every cached question list right away (server refresh follows).
        const status = r.verdict === 'accepted' ? 'solved' : 'attempted';
        dataCache.mutate('questions:practice|', (d) => (d?.items ? {
          ...d,
          items: d.items.map((it: any) => (String(it.id) === String(questionId)
            ? { ...it, progress: it.progress === 'solved' ? 'solved' : status, attempts: (it.attempts || 0) + 1 } : it))
        } : d));
        platformApi.submissions.history(questionId).then(setHistory).catch(() => {});
        if (r.verdict === 'accepted') {
          notify(r.firstAccept ? `Accepted! +${r.pointsAwarded} points` : 'Accepted again', 'success');
          if (r.firstAccept) platformApi.questions.get(questionId).then(setQuestion).catch(() => {});
        }
      }
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const toggleBookmark = async () => {
    try {
      if (question.bookmarked) await platformApi.questions.unbookmark(questionId);
      else await platformApi.questions.bookmark(questionId);
      setQuestion({ ...question, bookmarked: !question.bookmarked });
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  if (error) return <div className="p-6"><Btn variant="ghost" onClick={onBack}><ArrowLeft className="w-4 h-4" />Back</Btn><div className="text-red-400 mt-4">{error}</div></div>;
  if (!question) return <Spinner />;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between px-4 py-2 border-b border-zinc-800">
        <Btn variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="w-3.5 h-3.5" />Back to list</Btn>
        <div className="flex items-center gap-2">
          {question.progress && question.progress !== 'new' && <Badge>{question.progress}</Badge>}
          <Btn variant="ghost" size="sm" onClick={toggleBookmark}>{question.bookmarked ? <BookmarkCheck className="w-3.5 h-3.5 text-violet-400" /> : <Bookmark className="w-3.5 h-3.5" />}{question.bookmarked ? 'Bookmarked' : 'Bookmark'}</Btn>
        </div>
      </div>
      <SolverLayout
        storageKey="practice"
        problem={<>
          <div className="flex gap-1 px-4 pt-3 border-b border-zinc-800">
            {(['problem', 'submissions'] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={cx('px-3 py-1.5 text-xs font-semibold border-b-2 -mb-px capitalize', tab === t ? 'border-violet-500 text-white' : 'border-transparent text-zinc-500')}>{t}</button>
            ))}
          </div>
          <div className="p-4">
            {tab === 'problem' ? <QuestionStatement question={question} /> : (
              history.length === 0 ? <div className="text-sm text-zinc-500">No submissions yet.</div> : (
                <div className="space-y-1.5">
                  {history.map((h) => (
                    <button key={h._id} className="w-full text-left border border-zinc-800 rounded-lg p-2 hover:border-zinc-600"
                      onClick={() => { changeLanguage(h.language, h.code); notify('Loaded submission into the editor', 'info'); }}>
                      <div className="flex items-center gap-2 text-xs">
                        <Badge tone={h.verdict === 'accepted' ? 'accepted' : 'wrong_answer'}>{VERDICT_TEXT[h.verdict] || h.verdict}</Badge>
                        <span className="text-zinc-400">{LANGUAGE_LABELS[h.language]}</span>
                        <span className="text-zinc-500">{h.passed}/{h.total}</span>
                        <span className="text-zinc-600 ml-auto">{fmtDate(h.createdAt)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )
            )}
          </div>
        </>}
        editor={
          <CodePane
            modelKey={`practice-${questionId}`}
            language={language}
            languages={question.languages || ['python']}
            onLanguage={changeLanguage}
            code={code}
            onCode={setCode}
            starterOf={(l) => starterFor(question, l)}
            savedCodeFor={(l) => codes[l]}
            toolbar={<>
              <Btn variant="ghost" size="sm" title="Back to the empty template (keeps Script/Function mode)"
                onClick={() => { if (!isTouched(language, code, starterFor(question, language)) || confirm('Replace your code with the empty template?')) setCode(templateFor(language, modeOf(language, code), starterFor(question, language))); }}>Reset</Btn>
              <Btn variant="outline" size="sm" loading={busy === 'run'} disabled={!!busy} onClick={() => act('run')}><Play className="w-3.5 h-3.5" />Run</Btn>
              <Btn variant="success" size="sm" loading={busy === 'submit'} disabled={!!busy} onClick={() => act('submit')}><Send className="w-3.5 h-3.5" />Submit</Btn>
            </>}
          />
        }
        bottom={
          <TestPanel
            samples={question.samples || []}
            customTests={customTests}
            setCustomTests={setCustomTests}
            result={result}
            resultKind={resultKind}
            busyLabel={busy === 'run' ? 'Running tests...' : busy === 'submit' ? 'Evaluating against all tests...' : undefined}
            tab={panelTab}
            setTab={setPanelTab}
          />
        }
      />
    </div>
  );
};

// Filterable question list used by students (practice) and staff (pickers).
export const QuestionList: React.FC<{
  scope: 'global' | 'college' | 'bookmarked';
  onOpen: (id: string) => void;
  topicFilter?: string;
}> = ({ scope, onOpen, topicFilter }) => {
  const [topic, setTopic] = useState(topicFilter || '');
  const [difficulty, setDifficulty] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebouncedSearch(search), 250); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setTopic(topicFilter || ''); }, [topicFilter]);
  const { data: topicData } = useLoad(() => platformApi.questions.topics(), [], 'questions:topics');
  const { data, loading } = useLoad<any>(
    () => platformApi.questions.practice({ scope, topic, difficulty, search: debouncedSearch, limit: 100 }),
    [scope, topic, difficulty, debouncedSearch],
    'questions:practice'
  );
  const topicNames = useMemo(() => ((topicData as any)?.topics || []).map((t: any) => t.topic), [topicData]);

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search questions..."
          className="flex-1 min-w-[180px] bg-zinc-900/60 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-violet-500" />
        {scope !== 'bookmarked' && (
          <Select value={topic} onChange={(e) => setTopic(e.target.value)} className="w-full sm:!w-52">
            <option value="">All topics</option>
            {topicNames.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
        )}
        <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="w-full sm:!w-36">
          <option value="">All levels</option>
          <option>Easy</option><option>Medium</option><option>Hard</option>
        </Select>
      </div>
      {loading ? <Spinner /> : !data?.items?.length ? (
        <div className="text-center text-sm text-zinc-500 py-10">
          {scope === 'college' ? 'Your lecturers have not published any questions for you yet.' : scope === 'bookmarked' ? 'No bookmarks yet.' : 'No questions match these filters.'}
        </div>
      ) : (
        <div className="border border-zinc-800 rounded-xl divide-y divide-zinc-900 overflow-hidden">
          {data.items.map((q: any) => (
            <button key={q.id} onClick={() => onOpen(q.id)} className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-zinc-900/60 text-left">
              <span className={cx('w-2 h-2 rounded-full flex-shrink-0', q.progress === 'solved' ? 'bg-emerald-500' : q.progress === 'attempted' ? 'bg-amber-500' : 'bg-zinc-700')} />
              <span className="flex-1 text-sm text-white truncate">{q.title}</span>
              <span className="hidden md:inline text-xs text-zinc-500">{q.topic}</span>
              <Badge>{q.difficulty}</Badge>
              {q.bookmarked && <BookmarkCheck className="w-3.5 h-3.5 text-violet-400" />}
            </button>
          ))}
        </div>
      )}
      {data?.total > (data?.items?.length || 0) && <div className="text-xs text-zinc-600 mt-2">Showing {data.items.length} of {data.total}. Narrow the filters to see more.</div>}
    </div>
  );
};
