/**
 * 官网构建期静态预渲染：先按需拉取公开内容，再 Vite 构建客户端资源，最后按 PRERENDER_PATHS
 * 用 React Router data mode 的 createStaticHandler / createStaticRouter / renderToString 生成各路由 HTML。
 * 复用约定：内容经 WEBIAN_CONTENT_API_BASE 指向的内容云函数公开端点读取，非空内容覆盖展示基线。
 * 关键约束：请求超时 5 秒，配置后拉取失败即终止构建；仅输出静态 HTML，CDN 刷新由部署侧执行。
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
const contentBase = (process.env.WEBIAN_CONTENT_API_BASE ?? '').replace(/\/+$/, '')
const CONTENT_TIMEOUT_MS = 5000

async function fetchPublicContent(path, body) {
    const response = await fetch(`${contentBase}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(CONTENT_TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`官网内容端点 ${path} 返回 HTTP ${response.status}`)
    const envelope = await response.json()
    if (typeof envelope !== 'object' || envelope === null || envelope.code !== undefined) {
        const code = envelope !== null && typeof envelope === 'object' && typeof envelope.code === 'string'
            ? envelope.code
            : 'UNKNOWN'
        throw new Error(`官网内容端点 ${path} 返回业务错误 ${code}`)
    }
    return envelope.result
}

async function loadDynamicContent() {
    if (contentBase.length === 0) {
        console.log('[prerender] 未配置 WEBIAN_CONTENT_API_BASE，使用静态展示基线')
        return null
    }
    const dynamic = {}
    const siteContent = {}
    for (const pageKey of ['HOME', 'PRODUCT', 'PRICING', 'HELP', 'CONTACT']) {
        const result = await fetchPublicContent('/content/public/site/content', { pageKey })
        const items = result && Array.isArray(result.items) ? result.items : []
        if (items.length > 0) siteContent[pageKey] = items
    }
    if (Object.keys(siteContent).length > 0) dynamic.siteContent = siteContent

    const pricing = await fetchPublicContent('/content/public/pricing/plans', {})
    const pricingItems = pricing && Array.isArray(pricing.items) ? pricing.items : []
    if (pricingItems.length > 0) dynamic.pricingPlans = pricingItems

    const articleList = await fetchPublicContent('/content/public/help/articles', {})
    const articles = []
    for (const item of articleList && Array.isArray(articleList.items) ? articleList.items : []) {
        const detail = await fetchPublicContent('/content/public/help/article', { slug: item.slug })
        if (detail && detail.item) articles.push(detail.item)
    }
    if (articles.length > 0) dynamic.helpArticles = articles

    console.log(`[prerender] 已同步公开内容：栏目 ${Object.keys(siteContent).length}、套餐 ${pricingItems.length}、帮助 ${articles.length}`)
    return Object.keys(dynamic).length > 0 ? dynamic : null
}

const dynamicContent = await loadDynamicContent()
if (dynamicContent !== null) globalThis.__WEBIAN_SITE_CONTENT__ = dynamicContent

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
