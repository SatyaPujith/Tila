import defaultTheme from 'tailwindcss/defaultTheme.js';

// Colors resolve through CSS variables (defined in index.css) so the light
// theme can re-palette the whole UI by redefining variables instead of
// editing component markup. Only the shades the app actually uses are routed
// this way; every other shade keeps its stock Tailwind value. The
// <alpha-value> placeholder keeps opacity modifiers like bg-violet-600/20
// and border-white/5 working.
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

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
      colors: {
        black: v('black'),
        white: v('white'),
        zinc: {
          50: v('zinc-50'), 100: v('zinc-100'), 200: v('zinc-200'), 300: v('zinc-300'),
          400: v('zinc-400'), 500: v('zinc-500'), 600: v('zinc-600'), 700: v('zinc-700'),
          800: v('zinc-800'), 900: v('zinc-900'), 950: v('zinc-950')
        },
        violet: {
          100: v('violet-100'), 200: v('violet-200'), 300: v('violet-300'), 400: v('violet-400'),
          500: v('violet-500'), 600: v('violet-600'), 700: v('violet-700'), 800: v('violet-800'),
          900: v('violet-900'), 950: v('violet-950')
        },
        purple: { 300: v('purple-300'), 500: v('purple-500'), 600: v('purple-600') },
        fuchsia: { 300: v('fuchsia-300'), 400: v('fuchsia-400'), 900: v('fuchsia-900') },
        pink: { 400: v('pink-400'), 500: v('pink-500'), 600: v('pink-600') },
        indigo: { 500: v('indigo-500') },
        blue: {
          200: v('blue-200'), 300: v('blue-300'), 400: v('blue-400'),
          500: v('blue-500'), 600: v('blue-600'), 900: v('blue-900')
        },
        sky: { 300: v('sky-300'), 400: v('sky-400'), 900: v('sky-900') },
        cyan: { 400: v('cyan-400'), 500: v('cyan-500') },
        green: { 300: v('green-300'), 400: v('green-400'), 500: v('green-500'), 600: v('green-600') },
        emerald: {
          300: v('emerald-300'), 400: v('emerald-400'), 500: v('emerald-500'), 600: v('emerald-600'),
          800: v('emerald-800'), 900: v('emerald-900'), 950: v('emerald-950')
        },
        red: {
          200: v('red-200'), 300: v('red-300'), 400: v('red-400'), 500: v('red-500'),
          600: v('red-600'), 800: v('red-800'), 900: v('red-900'), 950: v('red-950')
        },
        amber: {
          200: v('amber-200'), 300: v('amber-300'), 400: v('amber-400'), 500: v('amber-500'),
          600: v('amber-600'), 800: v('amber-800'), 900: v('amber-900'), 950: v('amber-950')
        },
        yellow: { 400: v('yellow-400'), 500: v('yellow-500') },
        orange: { 400: v('orange-400'), 500: v('orange-500') }
      },
      fontFamily: {
        sans: ['Inter', ...defaultTheme.fontFamily.sans],
        mono: ['"JetBrains Mono"', ...defaultTheme.fontFamily.mono]
      }
    }
  },
  plugins: []
};
