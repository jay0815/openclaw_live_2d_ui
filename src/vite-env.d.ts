/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_TITLE: string
  // 更多环境变量...
}

interface ImportMeta {
  readonly env: ImportMetaEnv
  readonly hot?: {
    accept: (cb?: (mod: unknown) => void) => void
    dispose: (cb: () => void) => void
    decline: () => void
    invalidate: () => void
    on: (event: string, cb: (...args: unknown[]) => void) => void
  }
}
