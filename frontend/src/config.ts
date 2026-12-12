const LOCAL_API = 'http://localhost:8000'

/** Backend origin from VITE_API_BASE_URL (set at build time), or the local API in development. */
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL?.trim() || LOCAL_API).replace(/\/+$/, '')
