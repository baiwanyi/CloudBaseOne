/**
 * 路由汇总：把通知与文件端点组装为一张路由表。
 * 复用约定：路由通过工厂注入 RPC、存储端口与通知发送器依赖，本文件只做拼接。
 * 关键约束：通知读端点 notify:read、写端点 notify:update、内部发送端点内部密钥守卫，文件管理端点 file:manage，公开签名端点匿名只读。
 */
import { createFileRoutes, type FileRouteDeps } from './file'
import { createNotifyRoutes, type NotifyRouteDeps } from './notify'
import type { ServiceRpc } from '../lib/rpc'
import type { ServiceRoute } from './shared'

export function buildRoutes(
    rpc: ServiceRpc,
    fileDeps: FileRouteDeps,
    notifyDeps: NotifyRouteDeps = {},
): readonly ServiceRoute[] {
    return [...createNotifyRoutes(rpc, notifyDeps), ...createFileRoutes(rpc, fileDeps)]
}
