interface ImportMetaEnv {
  /** Backend origin, e.g. https://api.example.com. Defaults to http://localhost:8000. */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
