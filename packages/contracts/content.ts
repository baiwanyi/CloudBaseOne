/**
 * 内容领域 DTO 契约：定义公开读取与后台管理的前后端共享数据结构。
 * 复用约定：前端服务与内容云函数共用本文件类型与常量，不各自内联字符串。
 * 关键约束：公开 DTO 只含非敏感白名单字段；正文与元数据只在详情端点返回。
 */

/** 内容类型：文章、页面、菜单与修订统一存于 posts */
export type PostType = 'post' | 'page' | 'menu' | 'revision'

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

/** 媒体库文件项：URL 为服务端签发的短期访问链接 */
export interface MediaItem {
    id: number
    fileKey: string
    url: string
    mimeType: string
    sizeBytes: number
    width: number
    height: number
    title: string
    createdAt: string
}

/** 数据库菜单项：路径存 slug，展示与排序字段存 postmeta */
export interface MenuItem {
    id: number
    title: string
    path: string
    permission: string
    icon: string
    groupKey: string
    groupTitle: string
    groupOrder: number
    order: number
    parentId: number | null
}

/** 菜单写入入参：管理端一次写入 posts 与 postmeta */
export interface MenuUpsertInput {
    id?: number
    title: string
    path: string
    permission?: string
    icon?: string
    groupKey: string
    groupTitle: string
    groupOrder: number
    order: number
    parentId?: number | null
}

/** 媒体登记入参：浏览器上传成功后把云存储路径登记到内容域 */
export interface MediaRegisterInput {
    fileKey: string
    url: string
    mimeType: string
    sizeBytes: number
    width: number
    height: number
    title: string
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

/** PG 媒体库统一使用的云存储桶名 */
export const MEDIA_STORAGE_BUCKET = 'cms'

/** 内容端点相对路径 */
export const ContentEndpoint = {
    PUBLIC_LIST: '/content/public/list',
    PUBLIC_DETAIL: '/content/public/detail',
    PUBLIC_TERMS: '/content/public/terms',
    PUBLIC_MENUS: '/content/public/menus',
    ADMIN_LIST: '/content/admin/list',
    ADMIN_GET: '/content/admin/get',
    ADMIN_UPSERT: '/content/admin/upsert',
    ADMIN_DELETE: '/content/admin/delete',
    ADMIN_PUBLISH: '/content/admin/publish',
    ADMIN_TERMS: '/content/admin/terms',
    ADMIN_MENUS: '/content/admin/menus',
    ADMIN_MENU_UPSERT: '/content/admin/menu/upsert',
    ADMIN_MENU_DELETE: '/content/admin/menu/delete',
    ADMIN_MEDIA_LIST: '/content/admin/media/list',
    ADMIN_MEDIA_GET: '/content/admin/media/get',
    ADMIN_MEDIA_REGISTER: '/content/admin/media/register',
    ADMIN_MEDIA_UPDATE: '/content/admin/media/update',
    ADMIN_MEDIA_DELETE: '/content/admin/media/delete',
} as const

export type ContentEndpointValue = (typeof ContentEndpoint)[keyof typeof ContentEndpoint]
