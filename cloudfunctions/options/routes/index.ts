/**
 * 路由汇总：把管理面、公开面与内部面端点组装为一张路由表。
 * 复用约定：各分组文件只导出 RouteDefinition 数组，本文件只做拼接。
 * 关键约束：三面守卫互不共享，鉴权层级由各自路由声明，避免公开端点被管理守卫拦截。
 */
import { adminRoutes } from './admin'
import { internalRoutes } from './internal'
import { publicRoutes } from './public'
import type { OptionRoute } from './shared'

export const routes: readonly OptionRoute[] = [
    ...publicRoutes,
    ...internalRoutes,
    ...adminRoutes,
]
