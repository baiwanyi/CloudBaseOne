import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const appsDir = fileURLToPath(new URL('.', import.meta.url))
const rootDir = resolve(appsDir, '..')

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, rootDir, '')
    const envId = (env.CLOUDBASE_ENV_ID || process.env.CLOUDBASE_ENV_ID || '').trim()
    const apiTarget = (env.VITE_API_URL || process.env.VITE_API_URL || '').trim() ||
        (envId ? `https://${envId}.service.tcloudbase.com` : '')

    return {
        root: appsDir,
        envDir: rootDir,
        base: '/',
        define: {
            'import.meta.env.CLOUDBASE_ENV_ID': JSON.stringify(envId),
        },
        plugins: [react(), tailwindcss()],
        resolve: {
            alias: [
                { find: /^@apps\/(.*)$/, replacement: resolve(appsDir, 'src/$1') },
                { find: /^@ext\/(.*)$/, replacement: resolve(rootDir, 'extensions/$1') },
                { find: /^@components\/(.*)$/, replacement: resolve(rootDir, 'packages/shadcn/$1') },
                { find: /^@packages\/(.*)$/, replacement: resolve(rootDir, 'packages/$1') },
                { find: /^@shared-types$/, replacement: resolve(rootDir, 'packages/shared-types/index.ts') },
                { find: /^@shared-types\/(.*)$/, replacement: resolve(rootDir, 'packages/shared-types/$1') },
            ],
        },
        server: {
            port: 5173,
            strictPort: true,
            ...(apiTarget
                ? {
                      proxy: {
                          '/api': {
                              target: apiTarget,
                              changeOrigin: true,
                              rewrite: (path) => path.replace(/^\/api/u, ''),
                          },
                      },
                  }
                : {}),
        },
        build: {
            outDir: resolve(rootDir, 'dist'),
            emptyOutDir: true,
            target: 'baseline-widely-available',
        },
    }
})
