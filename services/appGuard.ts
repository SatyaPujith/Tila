// App-wide guard, installed before React renders (see index.tsx):
// - disables the browser's right-click menu everywhere,
// - blocks keyboard shortcuts that open developer tools or view the page source,
// - covers the page while docked developer tools are detected as open.
//
// Limits (true of every website): a browser can't truly prevent dev tools. They can
// be opened from the browser menu, undocked into a separate window, or disabled
// detection by a determined user. This removes the easy paths; the server never
// trusts the browser for permissions, timing or grading anyway.
//
// ┌──────────────────────────────────────────────────────────────────────────┐
// │  DEVELOPER SWITCH — change `false` to `true` to use right-click and dev     │
// │  tools while developing (save the file; the page reloads automatically).    │
// │  Change it back to `false` when you're done.                                │
// │                                                                             │
// │  Safety: this switch only works with `npm run dev`. Production builds       │
// │  (`npm run build`, Vercel) always keep the protection on, even if you       │
// │  forget to change it back.                                                  │
// └──────────────────────────────────────────────────────────────────────────┘
const ALLOW_DEVTOOLS_WHILE_DEVELOPING = false;

// Read single variables only. Using the whole `import.meta.env` object makes Vite
// embed every VITE_* variable into this file.
const IS_DEV = Boolean(import.meta.env.DEV);
// Alternative to the switch: VITE_ALLOW_DEVTOOLS=true in .env.local (also dev-only).
const ALLOW = IS_DEV && (ALLOW_DEVTOOLS_WHILE_DEVELOPING || String(import.meta.env.VITE_ALLOW_DEVTOOLS || '').toLowerCase() === 'true');

/** True when the developer switch is on (dev server only). */
export const devtoolsAllowed = () => ALLOW;

if (ALLOW && typeof console !== 'undefined') {
  console.info('%c[TILA] Other tools allowed (developer switch is on in services/appGuard.ts)', 'color:#a78bfa');
}

// Docked dev tools shrink the page viewport relative to the browser window. Page zoom
// also changes the viewport (innerWidth/innerHeight are in zoomed CSS pixels, the
// window size is not), so a plain "window minus viewport" gap can be hidden by zooming
// out. Instead we estimate the zoom from the width (the browser adds almost nothing
// left/right) and check whether the HEIGHT then leaves a believable toolbar:
//   - no dev tools, any zoom:     height gap = toolbar  (≈ 25–230 px; ≈ 0 in full screen)
//   - dev tools docked left/right: estimated zoom is too big -> height gap goes negative
//   - dev tools docked bottom:     height gap far larger than any toolbar
// Undocked (separate window) dev tools can't be measured; exams catch the window switch.
const TOOLBAR_MIN = 25;   // smallest browser chrome above the page (app/PWA windows)
const TOOLBAR_MAX = 230;  // tabs + address bar + bookmarks bar + info bars
const CHROMELESS_TOLERANCE = 14; // full screen / F11: no toolbar at all
const SIDE_FRAME = 16;    // window borders when not maximised

const DESKTOP_GPU_RE = /nvidia|geforce|quadro|rtx\s?\d|gtx\s?\d|radeon|amd\s+radeon|intel\(r\)|intel\s+(uhd|hd|iris|arc)|mesa\s+intel|direct3d|d3d11|swiftshader|llvmpipe|apple\s+m\d+/i;

let cachedDesktopGpu: boolean | null = null;
const isDesktopGpu = (): boolean => {
  if (cachedDesktopGpu !== null) return cachedDesktopGpu;
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      cachedDesktopGpu = false;
      return false;
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const vendor = dbg ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '') : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedDesktopGpu = DESKTOP_GPU_RE.test(`${vendor} ${renderer}`);
  } catch {
    cachedDesktopGpu = false;
  }
  return cachedDesktopGpu;
};

const mobileSignals = () => {
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const touch = (navigator.maxTouchPoints || 0) > 0;
  const smallScreen = Math.min(window.screen.width, window.screen.height) < 768;
  const ua = navigator.userAgent || '';
  const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
  const any = (coarse && touch) || (touch && smallScreen) || (uaMobile && touch) || (coarse && smallScreen);
  return { coarse, touch, smallScreen, ua, uaMobile, any };
};

// Desktop DevTools in "mobile view" (Device Toolbar / Responsive Design Mode) spoofs
// viewport, UA, and touch signals, which otherwise fools both the viewport-gap check
// and real-mobile bypass. Catch it via desktop GPU / mismatched vendor / missing touch.
const isEmulatedMobile = (): boolean => {
  const m = mobileSignals();
  if ((m.any || m.uaMobile) && isDesktopGpu()) return true;
  if (m.uaMobile && !m.touch) return true;
  if (/iPhone|iPad|iPod/i.test(m.ua) && navigator.vendor && !/Apple/i.test(navigator.vendor)) return true;
  return false;
};

const isRealMobile = (): boolean => !isEmulatedMobile() && mobileSignals().any;

const measureDevtools = () => {
  // Desktop DevTools in mobile/device view must always be flagged as dev tools open.
  if (isEmulatedMobile()) return true;
  // Real mobile browsers have no docked dev tools, and their dynamic address bar /
  // virtual keyboard / screen-sized outerHeight would false-positive below.
  if (isRealMobile()) return false;

  const ow = window.outerWidth;
  const oh = window.outerHeight;
  const iw = window.innerWidth;
  const ih = window.innerHeight;
  if (!ow || !oh || !iw || !ih) return false;
  // Full screen (API or F11): the window fills the screen and has no toolbar.
  const chromeless = Boolean(document.fullscreenElement) || Math.abs(oh - window.screen.height) <= 2;
  // Zoom estimates for the two extremes of window border width; pick the one that
  // makes the window most plausible.
  const zooms = [ow / iw, Math.max(0.05, (ow - SIDE_FRAME) / iw)];
  const plausible = zooms.some((z) => {
    const heightGap = oh - ih * z;
    return chromeless
      ? Math.abs(heightGap) <= CHROMELESS_TOLERANCE
      : heightGap >= TOOLBAR_MIN && heightGap <= TOOLBAR_MAX;
  });
  return !plausible;
};

export const DEVTOOLS_EVENT = 'tila:devtools';
export const BLOCKED_KEY_EVENT = 'tila:blocked-key';

let devtoolsOpen = false;
let overlay: HTMLDivElement | null = null;

const showOverlay = () => {
  if (overlay) return;
  overlay = document.createElement('div');
  overlay.id = 'tila-devtools-guard';
  overlay.setAttribute('role', 'alertdialog');
  overlay.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:2147483647', 'background:rgba(0,0,0,0.97)', 'color:#fff',
    'display:flex', 'align-items:center', 'justify-content:center', 'text-align:center',
    'font-family:Inter,system-ui,sans-serif', 'padding:24px'
  ].join(';');
  overlay.innerHTML = `
    <div style="max-width:440px">
      <div style="font-size:40px;margin-bottom:12px">🛡️</div>
      <div style="font-size:20px;font-weight:700;margin-bottom:8px">Close other tools to continue</div>
      <div style="font-size:14px;color:#a1a1aa;line-height:1.5">
        Other tools are not allowed on NextGen Scholars. Close them and this message disappears.
      </div>
      <div style="font-size:12px;color:#52525b;margin-top:14px;line-height:1.5">
        Seeing this without dev tools open? close the browser's side panel.
      </div>
    </div>`;
  document.body.appendChild(overlay);
};

const hideOverlay = () => {
  overlay?.remove();
  overlay = null;
};

const checkDevtools = () => {
  const open = measureDevtools();
  if (open !== devtoolsOpen) {
    devtoolsOpen = open;
    window.dispatchEvent(new CustomEvent(DEVTOOLS_EVENT, { detail: { open } }));
  }
  if (open) showOverlay();
  else hideOverlay();
};

export const isDevtoolsOpen = () => devtoolsOpen;

const isDevtoolsShortcut = (e: KeyboardEvent) => {
  const k = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  return (
    k === 'f12' ||
    (mod && e.shiftKey && ['i', 'j', 'c', 'k', 'e', 'm'].includes(k)) || // Chrome/Edge/Firefox inspector, console, picker
    (e.metaKey && e.altKey && ['i', 'j', 'c', 'u'].includes(k)) || // macOS
    (mod && k === 'u') // view source
  );
};

export const installAppGuard = () => {
  if (ALLOW || typeof window === 'undefined') return;

  window.addEventListener('contextmenu', (e) => {
    // The code editor shows its own menu outside exams; only the browser menu is blocked.
    e.preventDefault();
  }, true);

  window.addEventListener('keydown', (e) => {
    if (isDevtoolsShortcut(e)) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent(BLOCKED_KEY_EVENT, { detail: { key: e.key } }));
    }
  }, true);

  // Dragging page content into another tab/app is not useful here and leaks question text.
  window.addEventListener('dragstart', (e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'IMG' || t.tagName === 'A')) e.preventDefault();
  }, true);

  const start = () => {
    checkDevtools();
    window.addEventListener('resize', checkDevtools);
    setInterval(checkDevtools, 1000);
  };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
};
