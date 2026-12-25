/**
 * 路由汇总：把场景值分销与接龙收款管理端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口与会话数据源，本文件只做拼接。
 * 关键约束：全部端点共享同一套会话权限守卫，无公开面端点。
 */
import { createSceneProductRoutes } from './products'
import type { SceneRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { SceneRoute } from './shared'

export function buildRoutes(rpc: SceneRpc, store: SessionAuthStore): readonly SceneRoute[] {
    return [...createSceneProductRoutes(rpc, store)]
}
