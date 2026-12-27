/**
 * 外向屏模块声明：注册免登录顾客外向屏路由与内容管理下的轮播管理页。
 * 复用约定：通过 defineModule 声明 anonymousRoutes 与 routes，由 groups=display 驱动加载与删除隔离。
 * 关键约束：/ws/:storeId 不进入后台鉴权布局；/content/display/ads 仅在 display 套件启用时存在。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'ws',
    anonymousRoutes: [
        {
            path: '/ws/:storeId',
            title: '顾客外向屏',
            component: () => import('./WsPage'),
        },
    ],
    routes: [
        {
            path: '/content/display/ads',
            title: '外向屏轮播',
            component: () => import('./views/DisplayAdsPage'),
        },
    ],
} satisfies ModuleDefinition)
