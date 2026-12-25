/**
 * 自定义内容类型注册表：集中声明本站点扩展的 post_type 与列表路径映射。
 * 复用约定：新增条目经 buildPostTypeRegistry 与内置类型合并，由内容云函数通过注册端点下发给前端。
 * 关键约束：仅在此文件追加定义并部署 content 云函数即可生效；不得占用内置键或 menu/revision 保留键；键仅允许小写字母、数字与下划线。
 */
import type { PostTypeDefinition } from '@packages/contracts'
import { buildPostTypeRegistry, definePostType } from './define-post-type'

/** 售后说明模板：复用内容管理与 Markdown 编辑能力 */
const AFTERSALE_TEMPLATE_POST_TYPE = definePostType({
    key: 'aftersale_template',
    labels: { singular: '售后模板', plural: '售后模板', menuName: '售后模板' },
    isPublic: false,
    showUi: true,
    supports: ['title', 'editor', 'excerpt'],
    taxonomies: [],
    capabilities: { read: 'content:read', update: 'content:update' },
})

export const CUSTOM_POST_TYPES: readonly PostTypeDefinition[] = [
    AFTERSALE_TEMPLATE_POST_TYPE,
]

/** 内容类型到列表路径的映射，供通用内容页与编辑页回跳使用 */
export const POST_TYPE_LIST_PATH: Readonly<Record<string, string>> = {
    post: '/content/posts',
    page: '/content/pages',
    aftersale_template: '/product/aftersale-templates',
}

export const POST_TYPE_REGISTRY: ReadonlyMap<string, PostTypeDefinition> = buildPostTypeRegistry(CUSTOM_POST_TYPES)
