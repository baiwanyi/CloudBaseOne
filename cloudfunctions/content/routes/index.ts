/**
 * 路由汇总：把公开面与管理面端点组装为一张路由表。
 * 复用约定：各分组通过工厂注入 RPC 端口与会话数据源，本文件只做拼接。
 * 关键约束：两面守卫互不共享，公开端点不得被管理鉴权拦截。
 */
import { createAdminRoutes } from './admin'
import { createMediaRoutes } from './media'
import { createMenuRoutes } from './menu'
import { createPostTypeRoutes } from './post-types'
import { createPublicPostRoutes } from './posts'
import { createPublicRoutes } from './public'
import { buildSiteRoutes } from './sites'
import type { ContentRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { SiteUnpublishClient } from '../lib/site-unpublish'
import type { SiteDeps } from '../lib/sites/site-service'
import type { ContentStorage } from '../lib/storage'
import type { ContentRoute } from './shared'

export function buildRoutes(
    rpc: ContentRpc,
    storage: ContentStorage,
    store: SessionAuthStore,
    mediaCdnDomain: string | null,
    siteUnpublish: SiteUnpublishClient,
    siteDeps: SiteDeps,
): readonly ContentRoute[] {
    return [
        ...createPublicRoutes(rpc),
        ...createPublicPostRoutes(rpc),
        ...createAdminRoutes(rpc, store, siteUnpublish),
        ...createMediaRoutes(rpc, storage, store, mediaCdnDomain),
        ...createMenuRoutes(rpc, store),
        ...createPostTypeRoutes(store),
        ...buildSiteRoutes(siteDeps, store),
    ]
}
