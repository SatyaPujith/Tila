import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../utils/theme';

// Sun/moon button that flips between the default dark theme and the light
// theme. Styled with the same zinc classes as neighbouring icon buttons, so
// it recolors itself along with the rest of the UI.
export const ThemeToggle: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => {
  const [theme, toggle] = useTheme();
  const isLight = theme === 'light';
  const label = isLight ? 'Switch to dark theme' : 'Switch to light theme';
  return (
    <button
      onClick={toggle}
      title={label}
      aria-label={label}
      className={`rounded-lg flex items-center justify-center text-zinc-500 hover:text-white hover:bg-zinc-900 transition-colors focus:outline-none active:outline-none active:ring-0 ${className}`}
    >
      {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
    </button>
  );
};
