import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const { version } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))

const core = { target: 'http://127.0.0.1:1430' }

export default defineConfig({
  plugins: [react()],
  define: { __VERSI__: JSON.stringify(version) },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: process.env.TAURI_DEV_HOST || '127.0.0.1',
    // Dipakai hanya saat tampilan dibuka di browser biasa (npm run dev:core).
    proxy: { '/core': core, '/asset': core },
    watch: { ignored: ['**/src-tauri/**', '**/crates/**', '**/target/**'] },
  },
  build: { target: 'chrome111', modulePreload: false, chunkSizeWarningLimit: 600 },
})
