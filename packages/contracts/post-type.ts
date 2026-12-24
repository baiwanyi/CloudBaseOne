/**
 * 内容类型契约：定义 post_type 注册表条目、保留键、键格式与端点常量。
 * 复用约定：前后端共用本文件的类型与常量，注册表由 packages/register 统一聚合与校验。
 * 关键约束：类型键限定小写字母、数字与下划线；menu/revision 为系统保留键，不得被自定义注册覆盖。
 */

import type { PermissionCodeValue } from './permission'

export const POST_TYPE_KEY_PATTERN = '^[a-z][a-z0-9_]{0,63}$'
export const BUILTIN_POST_TYPES = ['post', 'page', 'menu', 'revision'] as const
export const RESERVED_POST_TYPES = ['menu', 'revision'] as const

export type BuiltinPostType = (typeof BUILTIN_POST_TYPES)[number]
export type PostType = BuiltinPostType | (string & Record<never, never>)

export type PostSupport = 'title' | 'editor' | 'excerpt' | 'thumbnail' | 'custom-fields' | 'page-attributes'

export interface PostTypeLabels {
    readonly singular: string
    readonly plural: string
    readonly menuName: string
}

export interface PostTypeCapabilities {
    readonly read: PermissionCodeValue
    readonly update: PermissionCodeValue
}

export interface PostTypeDefinition {
    readonly key: string
    readonly labels: PostTypeLabels
    readonly isPublic: boolean
    readonly showUi: boolean
    readonly supports: readonly PostSupport[]
    readonly taxonomies: readonly string[]
    readonly capabilities: PostTypeCapabilities
    readonly rewriteSlug?: string
    readonly metaKeys?: readonly string[]
}

export const PostTypeEndpoint = {
    ADMIN_POST_TYPES: '/content/admin/post-types',
    PUBLIC_POST_TYPES: '/content/public/post-types',
} as const
