/**
 * 官网 React Router data mode 路由表：构建期 createStaticHandler 预渲染与客户端接管共用。
 * 复用约定：loader 返回静态展示基线，客户端交互在页面组件内完成。
 * 关键约束：五页与租户单页、帮助文章详情路径需与 PRERENDER_PATHS 对齐。
 */
import { HELP_ARTICLES, PRICING_PLANS, SITE_CONTENT } from './data'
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

export const routes: RouteObject[] = [
    {
        path: '/',
        Component: Layout,
        children: [
            { index: true, Component: HomePage, loader: () => SITE_CONTENT.HOME ?? [] },
            { path: 'product', Component: ProductPage, loader: () => SITE_CONTENT.PRODUCT ?? [] },
            { path: 'pricing', Component: PricingPage, loader: () => PRICING_PLANS },
            { path: 'help', Component: HelpPage, loader: () => HELP_ARTICLES },
            {
                path: 'help/:slug',
                Component: HelpArticlePage,
                loader: ({ params }) => HELP_ARTICLES.find((article) => article.slug === params.slug) ?? null,
            },
            { path: 'contact', Component: ContactPage, loader: () => SITE_CONTENT.CONTACT ?? [] },
            { path: 'tenant/:slug', Component: TenantPage },
        ],
    },
]
