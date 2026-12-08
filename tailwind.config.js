import defaultTheme from 'tailwindcss/defaultTheme.js';

/** @type {import('tailwindcss').Config} */
// Compiled at build time (previously the Tailwind Play CDN compiled CSS in every
// visitor's browser, which Tailwind says not to use in production).
export default {
  darkMode: 'class',
  content: [
    './index.html',
    './index.tsx',
    './App.tsx',
    './components/**/*.{ts,tsx}',
    './services/**/*.{ts,tsx}',
    './utils/**/*.{ts,tsx}'
  ],
  // Built from variables in components/LandingPage.tsx, so the scanner can't see them.
  safelist: [
    { pattern: /^(bg|text)-(green|amber|red)-(400|500)(\/20)?$/ }
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', ...defaultTheme.fontFamily.sans],
        mono: ['"JetBrains Mono"', ...defaultTheme.fontFamily.mono]
      }
    }
  },
  plugins: []
};
