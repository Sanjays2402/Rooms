import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 1430, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  preview: { port: 4183, strictPort: true },
  build: { target: 'es2022' },
  test: { include: ['tests/unit/**/*.test.ts'] },
})
