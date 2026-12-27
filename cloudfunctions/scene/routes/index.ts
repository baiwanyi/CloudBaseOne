/**
 * 路由汇总：把场景值分销与接龙收款管理端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口与会话数据源，本文件只做拼接。
 * 关键约束：公开面仅限流与租户解析且只读白名单，管理面走会话权限守卫。
 */
import { createSceneProductRoutes } from './products'
import { createPublicRoutes } from './public'
import type { SceneFunctionConfig } from '../lib/config'
import type { SceneRpc } from '../lib/rpc'
import type { SceneRoute } from './shared'

export function buildRoutes(rpc: SceneRpc, config?: SceneFunctionConfig): readonly SceneRoute[] {
    return [...createPublicRoutes(rpc, config), ...createSceneProductRoutes(rpc)]
}
