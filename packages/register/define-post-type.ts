/**
 * 内容类型声明构造器与注册表：统一装配内置与自定义 post_type 定义。
 * 复用约定：条目经 definePostType 校验，再经 buildPostTypeRegistry 合并，前后端共用同一注册表。
 * 关键约束：键须匹配契约正则；menu/revision 为系统保留键；内置键与重复键冲突显式抛错，不静默去重。
 */
import { POST_TYPE_KEY_PATTERN, RESERVED_POST_TYPES } from '@packages/contracts'
import type { PostTypeDefinition } from '@packages/contracts'

const KEY_REGEX = new RegExp(POST_TYPE_KEY_PATTERN)
const RESERVED_KEYS: readonly string[] = RESERVED_POST_TYPES

/** 内置内容类型定义：文章、页面、菜单与修订 */
export const BUILTIN_POST_TYPE_DEFINITIONS: readonly PostTypeDefinition[] = [
    {
        key: 'post',
        labels: { singular: '文章', plural: '文章列表', menuName: '文章' },
        isPublic: true,
        showUi: true,
        supports: ['title', 'editor', 'excerpt'],
        taxonomies: ['category'],
        capabilities: { read: 'content:read', update: 'content:update' },
    },
    {
        key: 'page',
        labels: { singular: '页面', plural: '页面列表', menuName: '页面' },
        isPublic: true,
        showUi: true,
        supports: ['title', 'editor'],
        taxonomies: [],
        capabilities: { read: 'content:read', update: 'content:update' },
    },
    {
        key: 'menu',
        labels: { singular: '菜单', plural: '菜单', menuName: '菜单' },
        isPublic: true,
        showUi: false,
        supports: ['title'],
        taxonomies: [],
        capabilities: { read: 'content:read', update: 'content:update' },
    },
    {
        key: 'revision',
        labels: { singular: '修订', plural: '修订', menuName: '修订' },
        isPublic: false,
        showUi: false,
        supports: ['title', 'editor'],
        taxonomies: [],
        capabilities: { read: 'content:read', update: 'content:update' },
    },
]

/** 声明单个自定义内容类型并校验键与标签 */
export function definePostType(definition: PostTypeDefinition): PostTypeDefinition {
    if (!KEY_REGEX.test(definition.key)) {
        throw new Error(`[post-type] 内容类型键不合法：${definition.key}`)
    }
    if (RESERVED_KEYS.includes(definition.key)) {
        throw new Error(`[post-type] 系统保留类型不可自定义注册：${definition.key}`)
    }
    if (
        definition.labels.singular.trim() === '' ||
        definition.labels.plural.trim() === '' ||
        definition.labels.menuName.trim() === ''
    ) {
        throw new Error(`[post-type] 内容类型展示名称不能为空：${definition.key}`)
    }
    return definition
}

/** 合并内置与自定义定义并构造权威注册表 */
export function buildPostTypeRegistry(
    customDefinitions: readonly PostTypeDefinition[] = [],
): ReadonlyMap<string, PostTypeDefinition> {
    const registry = new Map<string, PostTypeDefinition>()
    for (const definition of BUILTIN_POST_TYPE_DEFINITIONS) {
        registry.set(definition.key, definition)
    }
    for (const definition of customDefinitions) {
        const checked = definePostType(definition)
        if (BUILTIN_POST_TYPE_DEFINITIONS.some((item) => item.key === checked.key)) {
            throw new Error(`[post-type] 内容类型键与内置类型冲突：${checked.key}`)
        }
        if (registry.has(checked.key)) {
            throw new Error(`[post-type] 内容类型键重复：${checked.key}`)
        }
        registry.set(checked.key, checked)
    }
    return registry
}
