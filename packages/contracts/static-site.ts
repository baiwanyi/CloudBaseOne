/**
 * 静态站点域契约：声明内容函数下的站点端点路径、权限码与前后端共享 DTO。
 * 复用约定：由 @packages/contracts 统一出口导出，供 apps 页面与 cloudfunctions/content 共用。
 * 关键约束：仅含类型与常量，不引入运行时依赖；权限码由 packages/database/seeds/0003_static_sites_permissions.sql 幂等写入。
 */
import { PermissionCode } from './permission'

export const SitePermission = {
    READ: PermissionCode.SITE_READ,
    UPDATE: PermissionCode.SITE_UPDATE,
} as const

export const SiteEndpoint = {
    LIST: '/content/sites/list',
    CREATE: '/content/sites/create',
    GET: '/content/sites/get',
    UPDATE: '/content/sites/update',
    DELETE: '/content/sites/delete',
    TEMPLATES_LIST: '/content/sites/templates/list',
    TEMPLATES_CREATE: '/content/sites/templates/create',
    TEMPLATES_ACTIVATE: '/content/sites/templates/activate',
    TEMPLATES_DELETE: '/content/sites/templates/delete',
    CONTENTS_LIST: '/content/sites/contents/list',
    CONTENTS_LINK: '/content/sites/contents/link',
    CONTENTS_UNLINK: '/content/sites/contents/unlink',
    CONTENTS_RENDER: '/content/sites/contents/render',
    CONTENTS_PREVIEW: '/content/sites/contents/preview',
    CONTENTS_SYNC_UNPUBLISHED: '/content/sites/contents/sync-unpublished',
    BUILDS_LIST: '/content/sites/builds/list',
    BUILDS_PAGES: '/content/sites/builds/pages',
    BUILDS_PREVIEW: '/content/sites/builds/preview',
    BUILDS_PUBLISH: '/content/sites/builds/publish',
    BUILDS_ROLLBACK: '/content/sites/builds/rollback',
    PAGES_CREATE_UPLOAD: '/content/sites/pages/create-upload',
    PAGES_PUBLISH: '/content/sites/pages/publish',
    INTERNAL_UNPUBLISH: '/content/sites/internal/unpublish',
    PUBLIC_RESOLVE: '/content/sites/public/resolve',
    PUBLIC_MANIFEST: '/content/sites/public/manifest',
    WEBHOOK_PUBLISH: '/content/sites/webhook/publish',
} as const

export type SiteEndpointValue = (typeof SiteEndpoint)[keyof typeof SiteEndpoint]

export interface SiteSettings {
    title?: string
    description?: string
    logo?: string
    menu?: Array<{ title: string; url: string }>
    footer?: string
    ogImage?: string
    robotsDisallow?: string[]
    postPath?: '/posts/{slug}' | '/article/{publicId}'
    allowRawHtml?: boolean
}

export interface SiteItem {
    id: number
    slug: string
    name: string
    description: string | null
    status: string
    bucket: string
    privateBucket: string
    domain: string | null
    domainStatus: string
    cdnDomain: string | null
    settings: SiteSettings
    activeTemplateId: number | null
    currentBuildId: number | null
    createdAt: string
    updatedAt: string
}

export interface SiteDetail extends SiteItem {
    pendingUnpublishCount: number
    activeTemplate: SiteTemplateItem | null
    currentBuild: SiteBuildItem | null
}

export interface SiteCreateInput {
    slug: string
    name: string
    description?: string
    domain?: string
    cdnDomain?: string
    settings?: SiteSettings
}

export interface SiteUpdateInput {
    id: number
    name?: string
    description?: string
    domain?: string
    cdnDomain?: string
    domainStatus?: string
    settings?: SiteSettings
}

export interface SiteTemplateItem {
    id: number
    siteId: number
    name: string
    version: string
    packageKey: string
    checksum: string
    manifest: SiteTemplateManifest
    publishedPrefix: string | null
    publishedFiles: readonly string[]
    status: string
    createdAt: string
    activatedAt: string | null
}

export interface SiteTemplateManifest {
    schemaVersion: number
    name: string
    version: string
    pages: Record<string, string>
    requiredVars?: string[]
    assets?: string
    defaults?: Record<string, string>
}

export interface SiteTemplateUploadResult {
    templateId: number
    signedUrl: string
    token: string
    packageKey: string
}

export interface SitePrecheckReport {
    passed: boolean
    checks: Array<{ name: string; passed: boolean; message: string }>
}

export interface SiteContentItem {
    id: number
    siteId: number
    postId: number
    publicId: string
    contentType: 'post' | 'page'
    title: string
    slug: string
    mode: 'template' | 'upload'
    status: string
    path: string | null
    objectKey: string | null
    renderedFiles: readonly string[]
    errorCode: string | null
    errorMessage: string | null
    renderedAt: string | null
    updatedAt: string
}

export interface SiteContentCandidate {
    postId: number
    publicId: string
    contentType: 'post' | 'page'
    title: string
    slug: string
    status: string
    visibility: string
    linked: boolean
}

export interface SiteDiffSummary {
    added: string[]
    modified: string[]
    removed: string[]
}

export interface SiteBuildItem {
    id: number
    siteId: number
    status: string
    source: string
    sourceBuildId: number | null
    templateId: number | null
    snapshotPrefix: string
    previewPrefix: string | null
    pageCount: number
    totalBytes: number
    diffSummary: SiteDiffSummary | null
    errorCode: string | null
    errorMessage: string | null
    createdAt: string
    publishedAt: string | null
}

export interface SiteBuildPageItem {
    id: number
    path: string
    objectKey: string
    sizeBytes: number
    checksum: string
    source: 'generated' | 'uploaded'
    contentId: number | null
}

export interface SitePreviewLink {
    path: string
    signedUrl: string
}

export interface SitePreviewResult {
    buildId: number
    indexUrl: string
    links: SitePreviewLink[]
    diffSummary: SiteDiffSummary
    expiresInSeconds: number
}

/** 内容预览入参：以编辑器当前标题与 Markdown 正文按激活模板渲染，不持久化 */
export interface ContentPreviewInput {
    /** 指定站点；省略时使用第一个已激活模板的站点 */
    siteId?: number
    postType: string
    title: string
    slug: string
    excerpt: string
    content: string
}

/** 内容预览结果：含渲染后的完整 HTML 与使用的站点/模板信息 */
export interface ContentPreviewResult {
    html: string
    siteId: number
    siteName: string
    templateId: number
    templateName: string
}
