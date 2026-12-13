// Exam-mode proctoring for assessments (only used on the assessment screens).
//
// What a normal web page can and can't do:
// - Full screen, tab/window switches, extra monitors (Chromium's screen.isExtended)
//   and copy/paste/right-click can be detected or blocked reliably in the page.
// - Browser extensions are invisible to web pages. We can only spot AI assistants
//   that inject their UI into the page (ChatGPT sidebars, Monica, Sider, Merlin...),
//   so detection is best-effort. A determined student with a second device can't be
//   stopped by a browser; this raises the bar and gives lecturers evidence.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize, Monitor, Puzzle, Video, ShieldCheck, ShieldAlert, CheckCircle2, XCircle, AlertTriangle, Loader2, Code2, Smartphone } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import { DEVTOOLS_EVENT, isDevtoolsOpen, devtoolsAllowed } from '../../services/appGuard';
import { Btn, Notify, cx } from './ui';

export type Proctoring = {
  requireFullscreen: boolean;
  blockMultipleScreens: boolean;
  disableCopyPaste: boolean;
  detectAiExtensions: boolean;
  maxViolations: number;
};

export const DEFAULT_PROCTORING: Proctoring = { requireFullscreen: true, blockMultipleScreens: true, disableCopyPaste: true, detectAiExtensions: true, maxViolations: 5 };

// ---------- Detection helpers ----------

// Signatures of AI assistant extensions that inject UI into web pages.
const AI_EXTENSION_SIGNATURES: [RegExp, string][] = [
  [/sider/i, 'Sider (ChatGPT sidebar)'],
  [/monica/i, 'Monica AI'],
  [/merlin/i, 'Merlin'],
  [/maxai|max-ai|usechatgpt/i, 'MaxAI'],
  [/harpa/i, 'HARPA AI'],
  [/chatgpt|chat-gpt|openai/i, 'ChatGPT extension'],
  [/gemini-ext|bard-ext/i, 'Gemini extension'],
  [/claude-ext|anthropic/i, 'Claude extension'],
  [/perplexity/i, 'Perplexity'],
  [/copilot/i, 'Copilot extension'],
  [/superpower/i, 'Superpower ChatGPT'],
  [/wiseone/i, 'Wiseone'],
  [/glasp/i, 'Glasp'],
  [/compose-?ai/i, 'Compose AI'],
  [/blackbox/i, 'Blackbox AI'],
  [/codeium|tabnine/i, 'AI code assistant'],
  [/tactiq/i, 'Tactiq'],
  [/aitopia/i, 'AITOPIA'],
  [/liner-?(ai|extension)|getliner/i, 'Liner']
];

const describe = (el: Element) => `${el.tagName} ${el.id} ${typeof (el as any).className === 'string' ? (el as any).className : ''}`;

const matchElement = (el: Element): string | null => {
  // Our own app never uses these names; Monaco classes are excluded explicitly.
  const text = describe(el);
  if (/monaco|tila/i.test(text) && !/sider|monica|merlin|harpa/i.test(text)) return null;
  for (const [re, name] of AI_EXTENSION_SIGNATURES) if (re.test(text)) return name;
  const src = el.getAttribute?.('src') || el.getAttribute?.('href') || '';
  if (/^(chrome|moz|safari-web)-extension:\/\//.test(src)) {
    for (const [re, name] of AI_EXTENSION_SIGNATURES) if (re.test(src)) return name;
  }
  return null;
};

/** Scans the page for UI injected by known AI assistant extensions. */
export const detectAiExtensions = (root: ParentNode = document): string[] => {
  const found = new Set<string>();
  // Extensions usually inject into <html> / <body> top level or shadow hosts.
  const candidates = root.querySelectorAll('body > *, html > *:not(head):not(body), [id], [class*="-ext"], iframe[src^="chrome-extension"], script[src*="extension://"], link[href*="extension://"]');
  candidates.forEach((el) => {
    if ((el as HTMLElement).closest?.('#root')) return; // our React app
    const name = matchElement(el);
    if (name) found.add(name);
  });
  // Custom elements with extension-like tag names anywhere in the document.
  document.querySelectorAll('*').forEach((el) => {
    if (!el.tagName.includes('-')) return;
    const name = matchElement(el);
    if (name) found.add(name);
  });
  return [...found];
};

/** Multiple displays: Chromium exposes screen.isExtended. Other browsers can't tell. */
export const screenInfo = () => {
  const s: any = window.screen;
  const supported = typeof s.isExtended === 'boolean';
  return { supported, multiple: supported ? Boolean(s.isExtended) : false, label: `${s.width}x${s.height}` };
};

export const isFullscreen = () => Boolean(document.fullscreenElement || (document as any).webkitFullscreenElement);

// Assessments are desktop/laptop only. A mobile browser's "desktop site" mode
// spoofs the user agent and viewport width, but the primary pointer type, touch
// support and the physical screen size still give the device away. Touchscreen
// laptops pass: their primary pointer is fine and the screen is large.
export const isMobileDevice = (): boolean => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const touch = (navigator.maxTouchPoints || 0) > 0;
  const smallScreen = Math.min(window.screen.width, window.screen.height) < 768;
  const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(navigator.userAgent || '');
  return (coarse && touch) || (touch && smallScreen) || (uaMobile && touch) || (coarse && smallScreen);
};

/** Reactive version of isMobileDevice() so layout and feature gates stay in sync on viewport/device changes. */
export const useIsMobileDevice = (): boolean => {
  const [mobile, setMobile] = useState<boolean>(() => isMobileDevice());
  useEffect(() => {
    const update = () => setMobile(isMobileDevice());
    const mq = window.matchMedia?.('(pointer: coarse)');
    window.addEventListener('resize', update);
    mq?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      mq?.removeEventListener?.('change', update);
    };
  }, []);
  return mobile;
};

export const enterFullscreen = async () => {
  const el: any = document.documentElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  } catch { /* user gesture required / denied */ }
};

export const exitFullscreen = async () => {
  try { if (isFullscreen()) await document.exitFullscreen(); } catch { /* ignore */ }
};

const environmentSnapshot = (extensions: string[]) => {
  const s = screenInfo();
  return {
    fullscreen: isFullscreen(),
    multipleScreens: s.supported ? s.multiple : null,
    screenCheckSupported: s.supported,
    extensionsDetected: extensions,
    devtoolsOpen: isDevtoolsOpen(),
    userAgent: navigator.userAgent,
    screen: s.label
  };
};

// ---------- Pre-exam check screen ----------

const Row: React.FC<{ icon: React.ReactNode; title: string; detail: React.ReactNode; state: 'ok' | 'fail' | 'warn' | 'off'; action?: React.ReactNode }> = ({ icon, title, detail, state, action }) => (
  <div className={cx('flex flex-wrap items-start gap-3 border rounded-xl p-3', state === 'fail' ? 'border-red-800/70 bg-red-950/20' : state === 'ok' ? 'border-emerald-800/50 bg-emerald-950/10' : 'border-zinc-800')}>
    <div className="mt-0.5 text-zinc-400">{icon}</div>
    <div className="flex-1 min-w-[12rem]">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        {title}
        {state === 'ok' && <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />}
        {state === 'fail' && <XCircle className="w-4 h-4 text-red-400 flex-shrink-0" />}
        {state === 'warn' && <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />}
      </div>
      <div className="text-xs text-zinc-400 mt-0.5">{detail}</div>
    </div>
    {action}
  </div>
);

export const AssessmentGate: React.FC<{
  assessment: any;
  notify: Notify;
  onCancel: () => void;
  onStarted: (attemptId: string) => void;
}> = ({ assessment, notify, onCancel, onStarted }) => {
  const p: Proctoring = { ...DEFAULT_PROCTORING, ...(assessment.proctoring || {}) };
  const [fs, setFs] = useState(isFullscreen());
  const [screens, setScreens] = useState(screenInfo());
  const [extensions, setExtensions] = useState<string[]>(() => detectAiExtensions());
  const [devtools, setDevtools] = useState(isDevtoolsOpen());
  const [mobile, setMobile] = useState(isMobileDevice());
  const [agreed, setAgreed] = useState(false);
  const [starting, setStarting] = useState(false);

  const recheck = useCallback(() => {
    setFs(isFullscreen());
    setScreens(screenInfo());
    setExtensions(detectAiExtensions());
    setDevtools(isDevtoolsOpen());
    setMobile(isMobileDevice());
  }, []);

  useEffect(() => {
    const onDevtools = (e: Event) => setDevtools(Boolean((e as CustomEvent).detail?.open));
    window.addEventListener(DEVTOOLS_EVENT, onDevtools);
    return () => window.removeEventListener(DEVTOOLS_EVENT, onDevtools);
  }, []);

  useEffect(() => {
    const onFs = () => setFs(isFullscreen());
    document.addEventListener('fullscreenchange', onFs);
    const s: any = window.screen;
    s.addEventListener?.('change', recheck);
    const t = setInterval(recheck, 2000);
    return () => { document.removeEventListener('fullscreenchange', onFs); s.removeEventListener?.('change', recheck); clearInterval(t); };
  }, [recheck]);

  const fsOk = !p.requireFullscreen || fs;
  const screensOk = !p.blockMultipleScreens || !screens.multiple;
  const extOk = !p.detectAiExtensions || extensions.length === 0;
  const ready = fsOk && screensOk && extOk && !devtools && agreed && !mobile;

  const start = async () => {
    recheck();
    if (isMobileDevice()) {
      notify('Assessments can only be taken on a desktop or laptop computer.', 'error');
      return;
    }
    setStarting(true);
    try {
      const r = await platformApi.assessments.start(assessment.id, environmentSnapshot(detectAiExtensions()));
      onStarted(r.attemptId);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setStarting(false);
    }
  };

  const cancel = async () => { await exitFullscreen(); onCancel(); };

  return (
    <div className="min-h-full flex items-start justify-center p-3 sm:p-6">
      <div className="w-full max-w-2xl bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-6">
        <div className="flex items-center gap-2 mb-1">
          <ShieldCheck className="w-5 h-5 text-violet-400" />
          <h2 className="text-lg font-bold text-white">Exam check — {assessment.title}</h2>
        </div>
        <p className="text-sm text-zinc-500 mb-5">{assessment.durationMinutes} minutes · {assessment.questionCount} questions. Complete these checks to {assessment.activeAttemptId ? 'resume' : 'start'}.</p>

        <div className="space-y-2.5">
          <Row icon={<Smartphone className="w-4 h-4" />} title="Desktop or laptop required"
            state={mobile ? 'fail' : 'ok'}
            detail={mobile
              ? 'Assessments can only be taken on a desktop or laptop computer. Switching your mobile browser to "desktop site" mode does not count — open this page on a computer.'
              : 'You are on a desktop-class device.'} />
          <Row icon={<Maximize className="w-4 h-4" />} title="Full screen"
            state={!p.requireFullscreen ? 'off' : fs ? 'ok' : 'fail'}
            detail={!p.requireFullscreen ? 'Not required for this assessment.' : fs ? 'Full screen is on. Leaving it during the test counts as malpractice.' : 'The test runs in full screen. Leaving it is recorded.'}
            action={p.requireFullscreen && !fs && <Btn size="sm" onClick={enterFullscreen}>Enter full screen</Btn>} />
          <Row icon={<Monitor className="w-4 h-4" />} title="Single display"
            state={!p.blockMultipleScreens ? 'off' : !screens.supported ? 'warn' : screens.multiple ? 'fail' : 'ok'}
            detail={!p.blockMultipleScreens ? 'Not checked for this assessment.'
              : !screens.supported ? 'This browser cannot report extra monitors. Use Chrome or Edge for the full check.'
              : screens.multiple ? 'More than one monitor is connected. Disconnect the extra displays (or switch to "Show only on 1"), then re-check.'
              : `One display detected (${screens.label}).`}
            action={p.blockMultipleScreens && screens.multiple && <Btn size="sm" variant="outline" onClick={recheck}>Re-check</Btn>} />
          <Row icon={<Puzzle className="w-4 h-4" />} title="AI assistant extensions"
            state={!p.detectAiExtensions ? 'off' : extensions.length ? 'fail' : 'ok'}
            detail={!p.detectAiExtensions ? 'Not checked for this assessment.'
              : extensions.length ? <>Detected: <span className="text-red-300">{extensions.join(', ')}</span>. Disable them in your browser's extension settings, reload this page, then re-check.</>
              : 'No AI assistant extensions found on this page. Keep them disabled during the test.'}
            action={p.detectAiExtensions && extensions.length > 0 && <Btn size="sm" variant="outline" onClick={recheck}>Re-check</Btn>} />
          <Row icon={<Code2 className="w-4 h-4" />} title="Developer tools"
            state={devtools ? 'fail' : 'ok'}
            detail={devtools ? 'Developer tools look open. Close them (or close the browser side panel / vertical tab bar).' : 'Closed. Opening them during the test counts as malpractice.'} />
          <Row icon={<Video className="w-4 h-4" />} title="Camera & microphone" state="off" detail="Not required yet." />
        </div>

        <div className="mt-5 border border-zinc-800 rounded-xl p-4 text-xs text-zinc-300 space-y-1.5">
          <div className="font-semibold text-white text-sm mb-1 flex items-center gap-1.5"><ShieldAlert className="w-4 h-4 text-amber-400" />Exam rules</div>
          <div>• Switching tabs or windows, leaving full screen, connecting another monitor, opening developer tools or using AI extensions is recorded as malpractice.</div>
          {p.maxViolations > 0 && <div>• After <span className="text-amber-300 font-semibold">{p.maxViolations}</span> malpractice events your test is submitted automatically.</div>}
          {p.disableCopyPaste && <div>• Copy, cut, paste, drag-and-drop and right-click are disabled.</div>}
          <div>• The timer is controlled by the server and keeps running if you close the page. Answers are saved automatically.</div>
          {!assessment.aiAssistAllowed && <div>• The AI tutor is disabled during this assessment.</div>}
          <label className="flex items-center gap-2 pt-2 text-sm text-white cursor-pointer">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />I understand and agree to these rules
          </label>
        </div>

        <div className="flex justify-end gap-2 mt-5">
          <Btn variant="ghost" onClick={cancel}>Cancel</Btn>
          <Btn variant="success" disabled={!ready} loading={starting} onClick={start}>{assessment.activeAttemptId ? 'Resume assessment' : 'Start assessment'}</Btn>
        </div>
      </div>
    </div>
  );
};

// ---------- In-exam monitoring ----------

type ActivityResult = { violations: number; maxViolations?: number; terminated: boolean; closed: boolean };

/**
 * Installs exam-mode listeners while `active` is true. Returns live state used to
 * show warnings and block the screen (left full screen / extra monitor).
 */
export const useProctoring = ({ attemptId, proctoring, active, initialViolations, onTerminated, notify }: {
  attemptId: string;
  proctoring: Proctoring;
  active: boolean;
  initialViolations: number;
  onTerminated: () => void;
  notify: Notify;
}) => {
  const [violations, setViolations] = useState(initialViolations);
  const [fullscreen, setFullscreen] = useState(isFullscreen());
  const [multipleScreens, setMultipleScreens] = useState(screenInfo().multiple);
  const [lastWarning, setLastWarning] = useState('');
  const reported = useRef<Record<string, number>>({});
  const extensionsSeen = useRef(new Set<string>());
  const terminatedRef = useRef(false);

  useEffect(() => { setViolations(initialViolations); }, [initialViolations]);

  const report = useCallback(async (type: string, detail = '', { dedupeMs = 1500 } = {}) => {
    if (!active || terminatedRef.current) return;
    const now = Date.now();
    if (now - (reported.current[type] || 0) < dedupeMs) return;
    reported.current[type] = now;
    try {
      const r: ActivityResult = await platformApi.assessments.activity(attemptId, type, detail);
      setViolations(r.violations);
      if (r.terminated && !terminatedRef.current) {
        terminatedRef.current = true;
        onTerminated();
      }
    } catch { /* offline: next event will sync */ }
  }, [active, attemptId, onTerminated]);

  const warn = useCallback((message: string) => {
    setLastWarning(message);
    notify(message, 'warning');
  }, [notify]);

  useEffect(() => {
    if (!active) return;
    let blurTimer: any = null;

    const onVisibility = () => {
      if (document.hidden) { report('tab_hidden'); warn('Tab switch recorded as malpractice.'); }
    };
    // A blur without the tab becoming hidden = another window/app/monitor was focused.
    const onBlur = () => {
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (!document.hidden && !document.hasFocus()) { report('window_blur'); warn('Leaving the exam window was recorded as malpractice.'); }
      }, 400);
    };
    const onFs = () => {
      const on = isFullscreen();
      setFullscreen(on);
      if (!on && proctoring.requireFullscreen) { report('fullscreen_exit'); warn('You left full screen. This was recorded.'); }
    };
    const checkScreens = () => {
      const s = screenInfo();
      setMultipleScreens(s.multiple);
      if (s.multiple && proctoring.blockMultipleScreens) { report('multiple_screens', s.label, { dedupeMs: 30000 }); }
    };
    const checkExtensions = () => {
      if (!proctoring.detectAiExtensions) return;
      detectAiExtensions().forEach((name) => {
        if (extensionsSeen.current.has(name)) return;
        extensionsSeen.current.add(name);
        report('ai_extension', name, { dedupeMs: 0 });
        warn(`AI extension detected (${name}). This was recorded as malpractice.`);
      });
    };

    // Copy / paste / right-click blocking (capture phase, before the editor sees it).
    const block = (type: string, label: string) => (e: Event) => {
      if (!proctoring.disableCopyPaste) return;
      e.preventDefault();
      e.stopPropagation();
      (e as any).stopImmediatePropagation?.();
      report(type, '', { dedupeMs: 3000 });
      setLastWarning(`${label} is disabled during the assessment.`);
    };
    const onCopy = block('copy_blocked', 'Copy');
    const onCut = block('cut_blocked', 'Cut');
    const onPaste = block('paste_blocked', 'Paste');
    const onDrop = block('drop_blocked', 'Drag and drop');
    const onContext = (e: Event) => { e.preventDefault(); report('context_menu_blocked', '', { dedupeMs: 3000 }); };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (proctoring.disableCopyPaste && mod && ['c', 'v', 'x'].includes(k)) {
        e.preventDefault(); e.stopPropagation();
        report(k === 'v' ? 'paste_blocked' : k === 'x' ? 'cut_blocked' : 'copy_blocked', 'keyboard', { dedupeMs: 3000 });
        setLastWarning('Copy and paste are disabled during the assessment.');
        return;
      }
      if (proctoring.disableCopyPaste && e.shiftKey && k === 'insert') { e.preventDefault(); e.stopPropagation(); return; }
      const devtools = k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) || (mod && k === 'u');
      if (devtools && !devtoolsAllowed()) { e.preventDefault(); e.stopPropagation(); report('devtools_blocked', e.key, { dedupeMs: 3000 }); return; }
      if (mod && ['p', 's'].includes(k)) { e.preventDefault(); return; } // no printing / saving the page
      if (k === 'printscreen') report('screenshot_key', '', { dedupeMs: 3000 });
    };

    const onDevtools = (e: Event) => {
      if ((e as CustomEvent).detail?.open) { report('devtools_open', '', { dedupeMs: 5000 }); warn('Developer tools were opened. This was recorded as malpractice.'); }
    };
    window.addEventListener(DEVTOOLS_EVENT, onDevtools);
    if (isDevtoolsOpen()) report('devtools_open', 'open at start', { dedupeMs: 5000 });

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('copy', onCopy, true);
    window.addEventListener('cut', onCut, true);
    window.addEventListener('paste', onPaste, true);
    window.addEventListener('drop', onDrop, true);
    window.addEventListener('contextmenu', onContext, true);
    window.addEventListener('keydown', onKey, true);
    const s: any = window.screen;
    s.addEventListener?.('change', checkScreens);
    const screenTimer = setInterval(checkScreens, 5000);
    checkScreens();
    checkExtensions();
    const observer = new MutationObserver(() => checkExtensions());
    observer.observe(document.documentElement, { childList: true, subtree: false });
    observer.observe(document.body, { childList: true, subtree: false });

    return () => {
      clearTimeout(blurTimer);
      window.removeEventListener(DEVTOOLS_EVENT, onDevtools);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('copy', onCopy, true);
      window.removeEventListener('cut', onCut, true);
      window.removeEventListener('paste', onPaste, true);
      window.removeEventListener('drop', onDrop, true);
      window.removeEventListener('contextmenu', onContext, true);
      window.removeEventListener('keydown', onKey, true);
      s.removeEventListener?.('change', checkScreens);
      clearInterval(screenTimer);
      observer.disconnect();
    };
  }, [active, proctoring.requireFullscreen, proctoring.blockMultipleScreens, proctoring.disableCopyPaste, proctoring.detectAiExtensions, report, warn]);

  return { violations, fullscreen, multipleScreens, lastWarning, clearWarning: () => setLastWarning('') };
};

// Full-screen overlay that blocks the exam until the student fixes the problem.
export const ProctorBlocker: React.FC<{ reason: 'fullscreen' | 'screens'; violations: number; maxViolations: number }> = ({ reason, violations, maxViolations }) => (
  <div className="fixed inset-0 z-[400] bg-black/95 flex items-center justify-center p-6">
    <div className="max-w-md text-center">
      <ShieldAlert className="w-12 h-12 text-red-400 mx-auto mb-3" />
      <h2 className="text-xl font-bold text-white">{reason === 'fullscreen' ? 'You left full screen' : 'Extra monitor detected'}</h2>
      <p className="text-sm text-zinc-400 mt-2">
        {reason === 'fullscreen' ? 'This was recorded as malpractice. Return to full screen to continue your test.' : 'Disconnect the additional display to continue. This was recorded as malpractice.'}
      </p>
      <p className="text-sm text-amber-300 mt-2">Malpractice count: {violations}{maxViolations > 0 ? ` / ${maxViolations}` : ''}</p>
      {reason === 'fullscreen' && <Btn className="mt-5" onClick={enterFullscreen}><Maximize className="w-4 h-4" />Return to full screen</Btn>}
      {reason === 'screens' && <div className="flex items-center justify-center gap-2 text-xs text-zinc-500 mt-5"><Loader2 className="w-3.5 h-3.5 animate-spin" />Checking displays…</div>}
      <p className="text-[11px] text-zinc-600 mt-4">The timer keeps running.</p>
    </div>
  </div>
);
