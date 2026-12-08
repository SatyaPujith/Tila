import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Dev-server hardening.
//
// The dev server has to send the source of every module to the browser (that is how
// `npm run dev` works), so it can't hide source from someone determined. What it
// can do:
//  - never serve files the app doesn't need: the backend folder, config files, docs;
//  - not show source files when someone types their URL into the address bar
//    (module imports still work, because browsers mark them as script requests);
//  - listen on this computer only, unless DEV_HOST is set.
// Production (`npm run build`, Vercel) serves only the minified bundle in dist/,
// without source maps, so /App.tsx does not exist there.
const BLOCKED_ALWAYS = [
  /^\/server(\/|$)/i,
  /^\/(package(-lock)?\.json|tsconfig\.json|vite\.config\.ts|vercel\.json|metadata\.json)$/i,
  /^\/[^/]+\.(md|bat|cmd|ps1|log)$/i,
  /^\/\.(git|vscode|kiro|agents)(\/|$)/i,
  /^\/[^?]*\.(map)$/i
];
const SOURCE_FILE = /\.(tsx?|jsx?|mjs|cjs|json|css)$/i;
const PAGE_DESTS = new Set(['document', 'iframe', 'frame', 'embed', 'object']);

const protectSource = (): Plugin => ({
  name: 'tila-protect-source',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      let pathname = '/';
      try { pathname = decodeURIComponent(new URL(req.url || '/', 'http://x').pathname); } catch { /* keep "/" */ }
      const dest = String(req.headers['sec-fetch-dest'] || '');
      const blocked = BLOCKED_ALWAYS.some((re) => re.test(pathname)) ||
        // Typed into the address bar or opened in a frame: not a module import.
        (PAGE_DESTS.has(dest) && SOURCE_FILE.test(pathname) && !pathname.startsWith('/@') && !pathname.startsWith('/node_modules/'));
      if (!blocked) return next();
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end('Not found');
    });
  }
});

export default defineConfig(() => ({
  server: {
    port: 3000,
    // Only this computer can open the dev server. To test on a phone on the same
    // Wi-Fi, run: $env:DEV_HOST="0.0.0.0"; npm run dev
    host: process.env.DEV_HOST || 'localhost',
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/server/**']
    }
  },
  preview: {
    host: process.env.DEV_HOST || 'localhost'
  },
  build: {
    // No source maps in production: they would let anyone rebuild the original source.
    sourcemap: false
  },
  plugins: [protectSource(), react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    }
  }
}));
