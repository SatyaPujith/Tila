import { useCallback, useEffect, useState } from 'react';

// App color theme. Dark is the default and the original design; light is an
// inverted neutral palette defined in index.css (:root.light). The choice is
// persisted in localStorage and applied by toggling classes on <html>, which
// re-points every CSS variable the Tailwind neutral colors resolve through.
export type Theme = 'dark' | 'light';

const STORAGE_KEY = 'tila-theme';
const CHANGE_EVENT = 'tila-theme-change';

export function getTheme(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle('light', theme === 'light');
  root.classList.toggle('dark', theme === 'dark');
  try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* storage unavailable */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#ffffff' : '#000000');
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function toggleTheme(): Theme {
  const next: Theme = getTheme() === 'light' ? 'dark' : 'light';
  applyTheme(next);
  return next;
}

// React binding: every component using this hook re-renders on a theme change,
// which is how the Monaco editors switch between vs-dark and vs.
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(getTheme);

  useEffect(() => {
    const sync = () => setTheme(getTheme());
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggle = useCallback(() => { setTheme(toggleTheme()); }, []);
  return [theme, toggle];
}
