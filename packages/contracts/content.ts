/**
 * 内容领域 DTO 契约：定义公开读取与后台管理的前后端共享数据结构。
 * 复用约定：前端服务与内容云函数共用本文件类型与常量，不各自内联字符串。
 * 关键约束：公开 DTO 只含非敏感白名单字段；正文与元数据只在详情端点返回。
 */

import type { PostType } from './post-type'

/** 内容状态：草稿、已发布、回收站 */
export type PostStatus = 'draft' | 'published' | 'trash'

/** 内容可见性：公开或私有 */
export type PostVisibility = 'public' | 'private'

/** 公开列表项：不含正文与元数据 */
export interface PublicPostItem {
    id: number
    publicId: string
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

/** 管理端内容分页列表结果 */
export interface ContentListResult {
    readonly items: AdminPostItem[]
    readonly total: number
    readonly page: number
    readonly pageSize: number
}

/** 后台详情：含正文、元数据键值映射与已关联分类/标签的 term_taxonomy id 列表 */
export interface AdminPostDetail extends AdminPostItem {
    content: string
    meta: Readonly<Record<string, string>>
    termIds: number[]
}

/** 分类术语项 */
export interface TermItem {
    id: number
    name: string
    slug: string
    count: number
}

/** 分类写入入参：id 存在即更新，否则新建 */
export interface TermUpsertInput {
    id?: number
    taxonomy: string
    name: string
    slug: string
}

/** 媒体库文件项：URL 为长期 CDN 公开访问链接 */
export interface MediaItem {
    id: number
    fileKey: string
    url: string
    mimeType: string
    sizeBytes: number
    width: number
    height: number
    title: string
    uploadedBy: string | null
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

/** 登录轮播使用的「客户故事」分类 slug；轮播文章复用 post 类型 */
export const STORY_CATEGORY_SLUG = 'story'

/** 轮播展示元数据白名单键，与 postmeta 写入一一对应 */
export const CAROUSEL_META_KEYS = [
    'imageUrl',
    'imageFileId',
    'linkUrl',
    'linkLabel',
    'badge',
    'emphasisText',
    'authorName',
    'authorAvatarUrl',
    'sortOrder',
] as const

/** 公开轮播项：仅含展示所需白名单字段 */
export interface CarouselStoryItem {
    id: number
    publicId: string
    title: string
    description: string
    publishedAt: string | null
    imageUrl: string
    linkUrl: string
    linkLabel: string
    badge: string
    emphasisText: string
    authorName: string
    authorAvatarUrl: string
}

/** 后台轮播项：含状态、排序值与媒体库文件 ID */
export interface AdminCarouselItem extends CarouselStoryItem {
    status: PostStatus
    imageFileId: number | null
    sortOrder: number
}

/** 轮播展示元数据写入入参 */
export interface CarouselMetaInput {
    postId: number
    imageUrl: string
    imageFileId?: number | null
    linkUrl: string
    linkLabel: string
    badge: string
    emphasisText: string
    authorName: string
    authorAvatarUrl: string
    sortOrder?: number
}

/** 轮播排序入参：提交当前分类下完整文章 ID 顺序 */
export interface CarouselReorderInput {
    ids: number[]
}

/** 内容写入入参：termIds 为分类/标签的 term_taxonomy id 列表，保存时整体替换关联 */
export interface ContentUpsertInput {
    id?: number
    postType: PostType
    slug: string
    title: string
    content: string
    excerpt: string
    status: PostStatus
    visibility: PostVisibility
    termIds: number[]
}

/** 云存储桶名默认值；实际值由环境变量 MEDIA_STORAGE_BUCKET 指定，留空回退此值 */
export const DEFAULT_MEDIA_STORAGE_BUCKET = 'cbos'

/** 静态图片、视频与文档白名单及上传策略常量：前后端共用；模块策略仅可在全局内收紧 */
export const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/gif', 'image/bmp', 'image/webp'] as const
export const ALLOWED_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'] as const
export const ALLOWED_VIDEO_MIMES = ['video/mp4', 'video/webm', 'video/ogg'] as const
export const ALLOWED_VIDEO_EXTENSIONS = ['mp4', 'webm', 'ogg'] as const
export const ALLOWED_DOCUMENT_MIMES = [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
] as const
export const ALLOWED_DOCUMENT_EXTENSIONS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'] as const
export const ALLOWED_MEDIA_MIMES = [...ALLOWED_IMAGE_MIMES, ...ALLOWED_VIDEO_MIMES] as const
export const ALLOWED_MEDIA_EXTENSIONS = [...ALLOWED_IMAGE_EXTENSIONS, ...ALLOWED_VIDEO_EXTENSIONS] as const
export const ALLOWED_UPLOAD_MIMES = [...ALLOWED_MEDIA_MIMES, ...ALLOWED_DOCUMENT_MIMES] as const
export const ALLOWED_UPLOAD_EXTENSIONS = [...ALLOWED_MEDIA_EXTENSIONS, ...ALLOWED_DOCUMENT_EXTENSIONS] as const
export const IMAGE_EXTENSION_MIME: Readonly<Record<string, string>> = Object.freeze({
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    bmp: 'image/bmp',
    webp: 'image/webp',
})
export const MEDIA_EXTENSION_MIME: Readonly<Record<string, string>> = Object.freeze({
    ...IMAGE_EXTENSION_MIME,
    mp4: 'video/mp4',
    webm: 'video/webm',
    ogg: 'video/ogg',
})
export const DOCUMENT_EXTENSION_MIME: Readonly<Record<string, string>> = Object.freeze({
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
})
export const UPLOAD_EXTENSION_MIME: Readonly<Record<string, string>> = Object.freeze({
    ...MEDIA_EXTENSION_MIME,
    ...DOCUMENT_EXTENSION_MIME,
})
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const MAX_PRESIGN_EXPIRY_SECONDS = 900
export const MAGIC_CHECK_LENGTH = 32
export const TAIL_CHECK_LENGTH = 64
export const MAX_EXTRACT_URLS = 200
export const UPLOAD_RATE_LIMIT = Object.freeze({ requests: 20, windowSeconds: 60 })

/** 内容端点相对路径 */
export const ContentEndpoint = {
    PUBLIC_LIST: '/content/public/list',
    PUBLIC_DETAIL: '/content/public/detail',
    PUBLIC_TERMS: '/content/public/terms',
    PUBLIC_QUERY: '/content/public/query',
    CLIENT_COMMENTS: '/content/client/comments',
    PUBLIC_MENUS: '/content/public/menus',
    PUBLIC_CAROUSEL: '/content/public/carousel',
    ADMIN_CAROUSEL_LIST: '/content/admin/carousel/list',
    ADMIN_CAROUSEL_META: '/content/admin/carousel/meta',
    ADMIN_CAROUSEL_REORDER: '/content/admin/carousel/reorder',
    ADMIN_LIST: '/content/admin/list',
    ADMIN_GET: '/content/admin/get',
    ADMIN_UPSERT: '/content/admin/upsert',
    ADMIN_DELETE: '/content/admin/delete',
    ADMIN_PUBLISH: '/content/admin/publish',
    ADMIN_TERMS: '/content/admin/terms',
    ADMIN_TERM_UPSERT: '/content/admin/term/upsert',
    ADMIN_TERM_DELETE: '/content/admin/term/delete',
    ADMIN_MENUS: '/content/admin/menus',
    ADMIN_MENU_UPSERT: '/content/admin/menu/upsert',
    ADMIN_MENU_DELETE: '/content/admin/menu/delete',
    ADMIN_POST_TYPES: '/content/admin/post-types',
    PUBLIC_POST_TYPES: '/content/public/post-types',
    PUBLIC_SEARCH_LOG: '/content/public/search/log',
    PUBLIC_SEARCH_HOT: '/content/public/search/hot',
    PUBLIC_ANNOUNCEMENTS: '/content/public/announcements',
    PUBLIC_MINI_PROGRAM_ITEMS: '/content/public/mini-program/items',
    ADMIN_SENSITIVE_UPSERT: '/content/admin/sensitive/upsert',
    ADMIN_SENSITIVE_CHECK: '/content/admin/sensitive/check',
    ADMIN_AUDIT_LIST: '/content/admin/audit/list',
    ADMIN_AUDIT_DECIDE: '/content/admin/audit/decide',
    ADMIN_RISK_ALERTS: '/content/admin/risk/alerts',
    ADMIN_RISK_ALERTS_HANDLE: '/content/admin/risk/alerts/handle',
} as const

export type ContentEndpointValue = (typeof ContentEndpoint)[keyof typeof ContentEndpoint]
