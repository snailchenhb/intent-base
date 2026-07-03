/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_INTENT_BASE_API?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
