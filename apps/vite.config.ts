/**
 * 前端构建与开发服务器配置：注入环境定义、API 代理与生产 CSP 元策略。
 * 复用约定：环境变量从项目根目录加载，页面组件经约定式扫描懒加载。
 * 关键约束：CSP 仅在生产构建注入，避免拦截本地开发的 inline script 与 HMR WebSocket。
 */
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

const appsDir = fileURLToPath(new URL('.', import.meta.url))
const rootDir = resolve(appsDir, '..')

/** 生产页面 CSP：收紧脚本与连接目标，缓解 XSS 读取 sessionStorage 中的 CSRF Token */
const PRODUCTION_CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.service.tcloudbase.com https://*.api.tcloudbasegateway.com https://*.tcb-api.tencentcloudapi.com https://*.tcloudbaseapp.com https://*.app.tcloudbase.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
].join('; ')

/** 仅生产构建注入 CSP meta，避免本地开发的 inline script 与 HMR WebSocket 被拦截 */
function injectProductionCsp(): Plugin {
    return {
        name: 'inject-production-csp',
        apply: 'build',
        transformIndexHtml: {
            order: 'pre',
            handler: (html: string): string =>
                html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`),
        },
    }
}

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
        plugins: [react(), tailwindcss(), injectProductionCsp()],
        resolve: {
            alias: [
                { find: /^@apps\/(.*)$/, replacement: resolve(appsDir, 'src/$1') },
                { find: /^@cloudbaseone\/(.*)$/, replacement: resolve(rootDir, 'packages/$1') },
                { find: /^@ext\/(.*)$/, replacement: resolve(rootDir, 'extensions/$1') },
                { find: /^@components\/(.*)$/, replacement: resolve(rootDir, 'packages/shadcn/$1') },
                { find: /^@packages\/(.*)$/, replacement: resolve(rootDir, 'packages/$1') },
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
