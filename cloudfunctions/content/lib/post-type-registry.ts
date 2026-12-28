/**
 * 内容类型注册表加载：合并内置类型与 cbos.post_type 运行时注册的自定义类型。
 * 复用约定：路由先经本模块加载注册表并校验 postType，再调用 RPC，避免未注册类型写入或读取。
 * 关键约束：自定义类型定义由业务模块 SQL 写入，加载期经 definePostType 再次校验；未知类型返回 400。
 */
import type { PostTypeDefinition } from '@packages/contracts'
import { buildPostTypeRegistry } from '@packages/register/define-post-type'
import { ContentRequestError } from './response'
import type { ContentRpc } from './rpc'

/** 加载当前租户可用内容类型：内置类型 + 数据库注册的自定义类型 */
export async function loadPostTypeRegistry(
    rpc: ContentRpc,
    tenantId: number,
): Promise<ReadonlyMap<string, PostTypeDefinition>> {
    const custom = await rpc.postTypeList(tenantId)
    return buildPostTypeRegistry(custom)
}

/** 校验内容类型已注册；未注册抛 400 */
export function assertPostTypeRegistered(registry: ReadonlyMap<string, PostTypeDefinition>, postType: string): void {
    if (!registry.has(postType)) {
        throw new ContentRequestError(400, 'PARAMS_INVALID', '内容类型未注册')
    }
}
