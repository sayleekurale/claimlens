/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true },
  // Plain unit tests run in Node; page tests opt into jsdom with a `@vitest-environment` comment.
  test: { setupFiles: ['./src/test/setup.ts'] },
})
