/**
 * 官网 React Router data mode 路由表：构建期 createStaticHandler 预渲染与客户端接管共用。
 * 复用约定：loader 优先取构建期注入的公开内容，否则返回静态展示基线。
 * 关键约束：五页与租户单页、帮助文章详情路径需与 PRERENDER_PATHS 对齐。
 */
import { getSiteDynamicContent, HELP_ARTICLES, PRICING_PLANS, SITE_CONTENT } from './data'
import {
    ContactPage,
    HelpArticlePage,
    HelpPage,
    HomePage,
    Layout,
    PricingPage,
    ProductPage,
    TenantPage,
} from './pages'
import type { RouteObject } from 'react-router'

const dynamic = getSiteDynamicContent()
const sections = (pageKey: string): unknown[] => dynamic?.siteContent?.[pageKey] ?? SITE_CONTENT[pageKey] ?? []
const articles = dynamic?.helpArticles ?? HELP_ARTICLES

export const routes: RouteObject[] = [
    {
        path: '/',
        Component: Layout,
        children: [
            { index: true, Component: HomePage, loader: () => sections('HOME') },
            { path: 'product', Component: ProductPage, loader: () => sections('PRODUCT') },
            { path: 'pricing', Component: PricingPage, loader: () => dynamic?.pricingPlans ?? PRICING_PLANS },
            { path: 'help', Component: HelpPage, loader: () => articles },
            {
                path: 'help/:slug',
                Component: HelpArticlePage,
                loader: ({ params }) => articles.find((article) => article.slug === params.slug) ?? null,
            },
            { path: 'contact', Component: ContactPage, loader: () => sections('CONTACT') },
            { path: 'tenant/:slug', Component: TenantPage },
        ],
    },
]
