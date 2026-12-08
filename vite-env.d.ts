/// <reference types="vite/client" />

// Only variables listed here are meant for the browser. Every VITE_* value ends up
// in the JavaScript users download, so never put API keys or secrets in VITE_*.
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_ELEVENLABS_AGENT_ID?: string;
  readonly VITE_ALLOW_DEVTOOLS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
