import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const board = 'http://127.0.0.1:' + (process.env.DOTCODE_PORT ?? '17316')

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0, sourcemap: false },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      // The board only accepts its own origin; the dev proxy presents it.
      '/api': {
        target: board, changeOrigin: true,
        configure: proxy => proxy.on('proxyReq', req => { if (req.getHeader('origin')) req.setHeader('origin', board) }),
      },
    },
  },
})
