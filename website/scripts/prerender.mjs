/**
 * 官网构建期静态预渲染：先 Vite 构建客户端资源，再按 PRERENDER_PATHS 用 React Router data mode
 * 的 createStaticHandler / createStaticRouter / renderToString 生成各路由 HTML。
 * 复用约定：默认路径覆盖五页、租户单页与帮助文章详情，可通过环境变量覆盖。
 * 关键约束：仅输出静态 HTML，不启动运行时服务；增量重建后由部署侧刷新 CDN。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router'
import { build, createServer } from 'vite'

const websiteDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const configFile = resolve(websiteDir, 'vite.config.ts')
const defaultPaths = [
    '/',
    '/product',
    '/pricing',
    '/help',
    '/contact',
    '/tenant/demo',
    '/help/getting-started',
]
const prerenderPaths = (process.env.PRERENDER_PATHS ?? defaultPaths.join(','))
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.startsWith('/'))

await build({ root: websiteDir, configFile, logLevel: 'warn' })
const template = readFileSync(resolve(websiteDir, 'dist/index.html'), 'utf8')

const server = await createServer({
    root: websiteDir,
    configFile,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'warn',
})

try {
    const { routes } = await server.ssrLoadModule('/src/routes.tsx')
    const handler = createStaticHandler(routes)
    for (const path of prerenderPaths) {
        const context = await handler.query(new Request(`http://localhost${path}`))
        if (context instanceof Response) continue
        const router = createStaticRouter(handler.dataRoutes, context)
        const markup = renderToString(createElement(StaticRouterProvider, { context, router }))
        const html = template.replace('<!--WEBIAN_SSR-->', markup)
        const file = path === '/' ? resolve(websiteDir, 'dist/index.html') : resolve(websiteDir, `dist${path}/index.html`)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, html, 'utf8')
        console.log(`[prerender] ${path}`)
    }
} finally {
    await server.close()
}
