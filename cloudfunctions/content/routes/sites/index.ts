/**
 * 站点路由汇总：把站点、模板、内容关联、生成与页面独立上传端点组装为一张路由表。
 * 复用约定：各分组通过工厂注入依赖，复用内容函数的守卫链与响应包络。
 * 关键约束：内部下架回调使用服务间令牌守卫，其余端点均为会话鉴权。
 */
import { createBuildRoutes } from './builds'
import { createContentRoutes } from './contents'
import { createPageRoutes } from './pages'
import { createSiteRoutes } from './sites'
import { createTemplateRoutes } from './templates'
import type { SessionAuthStore } from '../../lib/session-auth'
import type { SiteDeps } from '../../lib/sites/site-service'
import type { ContentRoute } from './shared'

export function buildSiteRoutes(deps: SiteDeps, store: SessionAuthStore): readonly ContentRoute[] {
    return [
        ...createSiteRoutes(deps, store),
        ...createTemplateRoutes(deps, store),
        ...createContentRoutes(deps, store),
        ...createBuildRoutes(deps, store),
        ...createPageRoutes(deps, store),
    ]
}
