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

/** 媒体登记入参：confirm 核验通过后由服务端把云存储路径登记到内容域 */
export interface MediaRegisterInput {
    fileKey: string
    url: string
    mimeType: string
    sizeBytes: number
    width: number
    height: number
    title: string
}

/** 媒体列表结果：items 为当前页记录，total 为匹配筛选条件的记录总数 */
export interface MediaListResult {
    items: MediaItem[]
    total: number
}

/** 预签名入参：md5 用于内容寻址，mimeType 与 sizeBytes 由服务端策略校验 */
export interface MediaPresignInput {
    fileName: string
    md5: string
    mimeType: string
    sizeBytes: number
}

/** 预签名结果：客户端凭 token 直传绑定路径与 Content-Type 的云对象 */
export interface MediaPresignResult {
    fileKey: string
    signedUrl: string
    token: string
    ext: string
}

/** 上传确认入参：服务端核验对象特征后登记，不接受上传者字段 */
export interface MediaConfirmInput {
    fileKey: string
    originalName: string
    sizeBytes: number
    mimeType: string
    width: number
    height: number
}

/** 媒体引用明细：由 cms.upload_relations 关联 cms.posts 返回 */
export interface UploadRelationRef {
    refType: PostType
    refId: number
    postTitle: string
    postSlug: string
}

/** 媒体上传可选项：仅允许在服务端策略内收窄，存储桶与租户归属不可由调用方更改 */
export interface MediaUploadOptions {
    /** 单文件字节上限，默认 10MB；大于默认上限时按默认上限钳制 */
    maxSizeBytes?: number
    /** 允许的 MIME 白名单，默认是 5 类图片；传入值须为白名单子集 */
    allowedMimeTypes?: readonly string[]
    /** 覆盖对象 Content-Type，默认取 file.type；须命中 allowedMimeTypes */
    contentType?: string
    /** 覆盖登记到媒体库的展示标题，默认取 file.name；受服务端 1~200 字符约束 */
    title?: string
    /** 覆盖对象目录前缀，默认 ${OPTIONS_TENANT_ID}/YYYYMM；必须位于 ${OPTIONS_TENANT_ID}/ 之内 */
    objectPrefix?: string
    /** 是否允许覆盖同名云存储对象，对应 SDK upsert，默认 false */
    upsert?: boolean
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

/** 静态图片白名单与上传策略常量：前后端共用，不做运行时配置页 */
export const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/gif', 'image/bmp', 'image/webp'] as const
export const ALLOWED_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'] as const
export const IMAGE_EXTENSION_MIME: Readonly<Record<string, string>> = Object.freeze({
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    bmp: 'image/bmp',
    webp: 'image/webp',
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
    PUBLIC_MENUS: '/content/public/menus',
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
    ADMIN_MEDIA_LIST: '/content/admin/media/list',
    ADMIN_MEDIA_GET: '/content/admin/media/get',
    ADMIN_MEDIA_PRESIGN: '/content/admin/media/presign',
    ADMIN_MEDIA_CONFIRM: '/content/admin/media/confirm',
    ADMIN_MEDIA_SIGN: '/content/admin/media/sign',
    ADMIN_MEDIA_RELATIONS: '/content/admin/media/relations',
    ADMIN_MEDIA_UPDATE: '/content/admin/media/update',
    ADMIN_MEDIA_DELETE: '/content/admin/media/delete',
    ADMIN_POST_TYPES: '/content/admin/post-types',
    PUBLIC_POST_TYPES: '/content/public/post-types',
} as const

export type ContentEndpointValue = (typeof ContentEndpoint)[keyof typeof ContentEndpoint]
