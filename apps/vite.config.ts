/**
 * 前端构建与开发服务器配置：注入环境定义、API 代理与生产 CSP 元策略。
 * 复用约定：环境变量与站点配置从项目根加载，页面组件经约定式扫描懒加载；
 * 基座仓单布局与业务项目 cloudbaseone/ 嵌套布局共用同一份配置，由项目根解析区分。
 * 关键约束：CSP 仅在生产构建注入，避免拦截本地开发的 inline script 与 HMR WebSocket。
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { resolveProjectRoot } from '../scripts/lib/project-roots.ts'

const appsDir = fileURLToPath(new URL('.', import.meta.url))
const baseDir = resolve(appsDir, '..')
const rootDir = resolveProjectRoot(baseDir)
const businessPermissionCandidate = resolve(rootDir, 'modules/mall/shared/cloudbase/permission-business.ts')
const businessCreditCandidate = resolve(rootDir, 'modules/mall/shared/services/credit.ts')
const businessSceneCustomerCandidate = resolve(rootDir, 'modules/mall/shared/cloudbase/scene-customer.ts')
const businessTerminalSessionCandidate = resolve(rootDir, 'modules/mall/shared/cloudbase/terminal-session.ts')
const businessPermissionEntry = existsSync(businessPermissionCandidate)
    ? businessPermissionCandidate
    : resolve(baseDir, 'packages/contracts/permission-extension.ts')
const businessCreditEntry = existsSync(businessCreditCandidate)
    ? businessCreditCandidate
    : resolve(baseDir, 'packages/fn/credit-extension.ts')
const businessSceneCustomerEntry = existsSync(businessSceneCustomerCandidate)
    ? businessSceneCustomerCandidate
    : resolve(baseDir, 'packages/fn/scene-customer-extension.ts')
const businessTerminalSessionEntry = existsSync(businessTerminalSessionCandidate)
    ? businessTerminalSessionCandidate
    : resolve(baseDir, 'packages/fn/terminal-session-extension.ts')

/** 生产页面 CSP：收紧脚本与连接目标，仅放行合法 VITE_FILE_DOMAIN 的媒体域名 */
function buildProductionCsp(fileDomain: string): string {
    let imgSrc = "img-src 'self' data: blob:"
    if (fileDomain) {
        try {
            const url = new URL(fileDomain)
            if (url.protocol === 'https:' || url.protocol === 'http:') imgSrc = `${imgSrc} ${url.origin}`
        } catch {
            // 非法域名不放行，与 getMediaUrl 校验口径一致
        }
    }
    return [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        imgSrc,
        "font-src 'self' data:",
        "connect-src 'self' https://*.service.tcloudbase.com https://*.api.tcloudbasegateway.com https://*.tcb-api.tencentcloudapi.com https://*.tcloudbaseapp.com https://*.app.tcloudbase.com wss://*.service.tcloudbase.com wss://*.app.tcloudbase.com wss://*.tcloudbaseapp.com",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ')
}

/** 仅生产构建注入 CSP meta，避免本地开发的 inline script 与 HMR WebSocket 被拦截 */
function injectProductionCsp(csp: string): Plugin {
    return {
        name: 'inject-production-csp',
        apply: 'build',
        transformIndexHtml: {
            order: 'pre',
            handler: (html: string): string =>
                html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`),
        },
    }
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, rootDir, '')
    const envId = (env.CLOUDBASE_ENV_ID || process.env.CLOUDBASE_ENV_ID || '').trim()
    const apiTarget = (env.VITE_API_URL || process.env.VITE_API_URL || '').trim() ||
        (envId ? `https://${envId}.service.tcloudbase.com` : '')
    const fileDomain = (env.VITE_FILE_DOMAIN || process.env.VITE_FILE_DOMAIN || '').trim()

    return {
        root: appsDir,
        envDir: rootDir,
        publicDir: resolve(baseDir, 'public'),
        base: '/',
        define: {
            'import.meta.env.CLOUDBASE_ENV_ID': JSON.stringify(envId),
        },
        plugins: [react(), tailwindcss(), injectProductionCsp(buildProductionCsp(fileDomain))],
        resolve: {
            alias: [
                { find: /^@apps\/(.*)$/, replacement: resolve(appsDir, 'src/$1') },
                { find: /^@modules\/(.*)$/, replacement: resolve(rootDir, 'modules/$1') },
                { find: /^@components\/(.*)$/, replacement: resolve(baseDir, 'packages/shadcn/$1') },
                { find: /^@packages\/(.*)$/, replacement: resolve(baseDir, 'packages/$1') },
                { find: /^@project-config$/, replacement: resolve(rootDir, 'cloudbaseone.config.ts') },
                { find: /^@business-permission$/, replacement: businessPermissionEntry },
                { find: /^@business-credit$/, replacement: businessCreditEntry },
                { find: /^@business-scene-customer$/, replacement: businessSceneCustomerEntry },
                { find: /^@business-terminal-session$/, replacement: businessTerminalSessionEntry },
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
