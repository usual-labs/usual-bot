import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { folderOf, hermesClient, licencesOf, packagesIn, partsAt } from '../scripts/licences.mjs'
import { releaseNumbers } from '../scripts/release-numbers.mjs'

const api = `http://127.0.0.1:${process.env.USUALBOT_API_PORT ?? 8788}`

const { version, plugin } = releaseNumbers()
// Tests are the same on a release's own commit as on any other.
if (process.env.VITEST) plugin.ref = null

/**
 * `licences.json`, for Settings › About: every package in the page as it was just built. The styles name
 * no files, and the server's packages aren't in the page, so those are said here.
 */
const licences = {
  name: 'licences',
  generateBundle(this: { emitFile: (file: { type: 'asset'; fileName: string; source: string }) => void }, _: unknown, bundle: Record<string, { type: string; moduleIds?: string[] }>) {
    const web = fileURLToPath(new URL('.', import.meta.url))
    const files = Object.values(bundle).flatMap(({ moduleIds }) => moduleIds ?? [])
    const others = ['tailwindcss', 'tw-animate-css', '@hono/node-server', 'hono', 'ws'].map((name) => folderOf(name, web))
    this.emitFile({ type: 'asset', fileName: 'licences.json', source: JSON.stringify(licencesOf([...partsAt([...packagesIn(files), ...others]), hermesClient()])) })
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), licences],
  define: { __APP_VERSION__: JSON.stringify(version), __PLUGIN_VERSION__: JSON.stringify(plugin.version), __PLUGIN_REF__: JSON.stringify(plugin.ref ?? ''), __GUIDES_BRANCH__: JSON.stringify(process.env.USUALBOT_GUIDES ?? '') },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@vendor/hermes': fileURLToPath(new URL('./vendor/hermes', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
      '@artwork': fileURLToPath(new URL('./artwork', import.meta.url))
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
