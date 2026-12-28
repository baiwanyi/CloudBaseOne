/**
 * 自定义内容类型注册表：内置类型由 packages/register/define-post-type 提供，业务自定义类型由内容云函数从
 * cbos.post_type 注册表动态加载；本文件仅保留内置列表路径映射。
 * 复用约定：POST_TYPE_REGISTRY 仅含内置类型用于前端内置路由；动态类型经 /content/admin/post-types 与
 * /content/public/post-types 下发，前端以通用路由 /content/type/:postType 承载。
 * 关键约束：不得在此文件写死业务内容类型；业务类型由业务模块 SQL 幂等写入 cbos.post_type。
 */
import type { PostTypeDefinition } from '@packages/contracts'
import { buildPostTypeRegistry } from './define-post-type'

export const CUSTOM_POST_TYPES: readonly PostTypeDefinition[] = []

/** 内置内容类型到列表路径的映射，供通用内容页与编辑页回跳使用 */
export const POST_TYPE_LIST_PATH: Readonly<Record<string, string>> = {
    post: '/content/posts',
    page: '/content/pages',
}

export const POST_TYPE_REGISTRY: ReadonlyMap<string, PostTypeDefinition> = buildPostTypeRegistry(CUSTOM_POST_TYPES)
