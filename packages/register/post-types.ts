/**
 * 自定义内容类型注册表：集中声明本站点扩展的 post_type。
 * 复用约定：新增条目经 buildPostTypeRegistry 与内置类型合并，由内容云函数通过注册端点下发给前端。
 * 关键约束：仅在此文件追加定义并部署 content 云函数即可生效；不得占用内置键或 menu/revision 保留键。
 */
import type { PostTypeDefinition } from '@packages/contracts'
import { buildPostTypeRegistry } from './define-post-type'

export const CUSTOM_POST_TYPES: readonly PostTypeDefinition[] = []

export const POST_TYPE_REGISTRY: ReadonlyMap<string, PostTypeDefinition> = buildPostTypeRegistry(CUSTOM_POST_TYPES)
