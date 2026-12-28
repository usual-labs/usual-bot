import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { releaseNumbers } from '../scripts/release-numbers.mjs'

const api = `http://127.0.0.1:${process.env.USUALBOT_API_PORT ?? 8788}`

const { version, plugin } = releaseNumbers()

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(version), __PLUGIN_VERSION__: JSON.stringify(plugin.version), __PLUGIN_REF__: JSON.stringify(plugin.ref ?? '') },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@vendor/hermes': fileURLToPath(new URL('./vendor/hermes', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
      // Bot pictures and the Hermes mark come from the Apple apps' resources, so there's one set.
      '@artwork': fileURLToPath(new URL('../Packages/UsualUI/Sources/UsualUI/Resources', import.meta.url))
    }
  },
  server: {
    port: Number(process.env.USUALBOT_PAGE_PORT ?? 5173),
    strictPort: true,
    // The page talks only to our server; in development Vite hands it /api and its sockets.
    proxy: { '/api': { target: api, ws: true, changeOrigin: false } },
    fs: { allow: ['..'] }
  },
  build: { outDir: 'dist', sourcemap: true },
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'server/**/*.test.ts', 'src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node'
  }
})
