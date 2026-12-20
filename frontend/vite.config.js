import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { privateViteVars } from './src/lib/env.js'
import { buildVersion, versionFile } from './scripts/build-version.js'

// https://vite.dev/config/
const portraitPolicy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'"

function portraitWorkerAssets() {
  return {
    name: 'portrait-worker-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.startsWith('/src/lib/portraitSegmenter.worker.js')) {
          response.setHeader('Content-Security-Policy', portraitPolicy)
        }
        next()
      })
    },
    generateBundle() {
      const vision = dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision'))
      for (const name of ['LICENSE', 'NOTICE']) {
        this.emitFile({ type: 'asset', fileName: `licenses/mediapipe-${name.toLowerCase()}.txt`, source: readFileSync(join(vision, name)) })
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  // Vite inlines every VITE_ value into the browser bundle. Refuse to start or build if any VITE_ name
  // looks private (for example a Supabase secret key), so an elevated key can never reach the bundle.
  const leaked = privateViteVars(loadEnv(mode, process.cwd(), 'VITE_'))
  if (leaked.length) {
    throw new Error(
      `Private values must not use the VITE_ prefix (they ship to the browser): ${leaked.join(', ')}. ` +
        'Remove them from the frontend environment; server-only keys belong in the backend or host settings.',
    )
  }

  // Tests run without env files in CI. Any module that creates the Supabase client then needs a URL and a publishable
  // key, so tests get a local placeholder when the env files have none. Nothing is contacted with them, and a value
  // from the env files (local development) still wins.
  const fileEnv = loadEnv(mode, process.cwd(), 'VITE_')

  // SL_PHONE=1 (scripts/dev-phone.mjs): served over https on the local network so a phone can open the site and use its
  // motion sensors, which browsers give only to secure pages. Supabase is reached through /supabase on this same origin.
  const phone = process.env.SL_PHONE === '1'

  return {
    define: { __POSTER_BUILD_COMMIT__: JSON.stringify(buildVersion().commit) },
    worker: { format: 'es' },
    test: {
      // The browser flows in e2e/ run under Playwright, not Vitest.
      exclude: [...configDefaults.exclude, 'e2e/**'],
      env: {
        VITE_SUPABASE_URL: fileEnv.VITE_SUPABASE_URL || 'http://127.0.0.1:54321',
        VITE_SUPABASE_PUBLISHABLE_KEY: fileEnv.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_tests_only_placeholder',
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      versionFile(),
      portraitWorkerAssets(),
      ...(phone ? [basicSsl()] : []),
    ],
    // Local development is same-origin like the deployed site: /api goes to the API Worker (`pnpm --dir api dev`).
    server: {
      // The documented local address is http://127.0.0.1:5173 (Auth redirects, the Worker's media base). Bound explicitly: the
      // default `localhost` can resolve to IPv6 only, which refuses that address. `localhost` still opens it.
      host: phone ? '0.0.0.0' : '127.0.0.1',
      proxy: {
        ...(phone ? { '/supabase': { target: 'http://127.0.0.1:54321', changeOrigin: true, ws: true, rewrite: (path) => path.replace(/^\/supabase/, '') } } : {}),
        '/api': { target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:8787', changeOrigin: false },
      },
    },
  }
})
