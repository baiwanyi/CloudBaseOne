/**
 * 内容领域 DTO 契约：定义公开读取与后台管理的前后端共享数据结构。
 * 复用约定：前端服务与内容云函数共用本文件类型与常量，不各自内联字符串。
 * 关键约束：公开 DTO 只含非敏感白名单字段；正文与元数据只在详情端点返回。
 */

/** 内容类型：文章、页面与修订统一存于 posts */
export type PostType = 'post' | 'page' | 'revision'

/** 内容状态：草稿、已发布、回收站 */
export type PostStatus = 'draft' | 'published' | 'trash'

/** 内容可见性：公开或私有 */
export type PostVisibility = 'public' | 'private'

/** 公开列表项：不含正文与元数据 */
export interface PublicPostItem {
    id: number
    slug: string
    title: string
    excerpt: string
    publishedAt: string | null
}

/** 公开详情：含正文，字段经服务端白名单装配 */
export interface PublicPostDetail extends PublicPostItem {
    content: string
}

/** 后台列表项：含状态与更新时间 */
export interface AdminPostItem extends PublicPostItem {
    status: PostStatus
    visibility: PostVisibility
    updatedAt: string
}

/** 后台详情：含正文与元数据键值映射 */
export interface AdminPostDetail extends AdminPostItem {
    content: string
    meta: Readonly<Record<string, string>>
}

/** 分类术语项 */
export interface TermItem {
    id: number
    name: string
    slug: string
    count: number
}

/** 内容写入入参 */
export interface ContentUpsertInput {
    id?: number
    postType: PostType
    slug: string
    title: string
    content: string
    excerpt: string
    status: PostStatus
    visibility: PostVisibility
}

/** 内容端点相对路径 */
export const ContentEndpoint = {
    PUBLIC_LIST: '/content/public/list',
    PUBLIC_DETAIL: '/content/public/detail',
    PUBLIC_TERMS: '/content/public/terms',
    ADMIN_LIST: '/content/admin/list',
    ADMIN_GET: '/content/admin/get',
    ADMIN_UPSERT: '/content/admin/upsert',
    ADMIN_DELETE: '/content/admin/delete',
    ADMIN_PUBLISH: '/content/admin/publish',
    ADMIN_TERMS: '/content/admin/terms',
} as const

export type ContentEndpointValue = (typeof ContentEndpoint)[keyof typeof ContentEndpoint]
