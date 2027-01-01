/**
 * 内容模块路由解析工具：把 pathname 与路由参数归一为分类法或内容类型。
 * 复用约定：TermsPage 与 ContentPage 共用路径规范化与内置类型路径映射，映射取自 POST_TYPE_LIST_PATH。
 * 关键约束：比较前统一去掉尾部斜杠，避免 /tags/、/pages/ 被误判；未匹配的内置路径按默认类型回退。
 */
import type { PostType } from '@packages/contracts'
import { POST_TYPE_LIST_PATH } from '@packages/register/post-types'
import type { TermTaxonomy } from '../Content.types'

const POST_TYPE_BY_PATH: ReadonlyMap<string, PostType> = new Map(
    Object.entries(POST_TYPE_LIST_PATH).map(([type, path]) => [path, type]),
)

function normalizePathname(pathname: string): string {
    return pathname.replace(/\/+$/u, '')
}

export function resolveTermTaxonomy(pathname: string): TermTaxonomy {
    return normalizePathname(pathname) === '/tags' ? 'tag' : 'category'
}

export function resolveContentPostType(pathname: string, routePostType: string | undefined): PostType {
    if (routePostType !== undefined && routePostType.length > 0) return routePostType
    return POST_TYPE_BY_PATH.get(normalizePathname(pathname)) ?? 'post'
}
