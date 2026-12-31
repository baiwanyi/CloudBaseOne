/**
 * 静态站点服务层：封装站点、模板、内容关联、生成发布与页面独立上传端点调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 调用 /content/sites，预签名直传由本层封装。
 * 关键约束：组件内禁止直接 fetch/axios；所有写操作经会话 Cookie + CSRF，密钥不下发前端。
 */
import { requestWithTenant, type ServiceRequestOptions } from '@apps/utils'
import type {
    SiteBuildItem,
    SiteContentCandidate,
    SiteContentItem,
    SiteCreateInput,
    SiteDetail,
    SiteItem,
    SitePreviewResult,
    SiteTemplateItem,
    SiteTemplateUploadResult,
    SiteUpdateInput,
    ContentPreviewInput,
    ContentPreviewResult,
} from '@packages/contracts'

function call<TData>(
    path: string,
    body: Record<string, unknown> = {},
    options?: ServiceRequestOptions,
): Promise<TData> {
    return requestWithTenant<TData>('/content', path, body, options)
}

/** 预签名直传超时上限：防止私有桶网关挂起时长期占用上传状态 */
const UPLOAD_TIMEOUT_MS = 120 * 1000

/** 将 zip 文件直传至私有桶预签名地址 */
export async function uploadPackageToSignedUrl(signedUrl: string, file: File): Promise<void> {
    let parsedUrl: URL
    try {
        parsedUrl = new URL(signedUrl)
    } catch {
        throw new Error('模板或页面包上传地址无效')
    }
    if (parsedUrl.protocol !== 'https:') throw new Error('模板或页面包上传地址必须使用 HTTPS')
    const response = await fetch(signedUrl, {
        method: 'PUT',
        headers: { 'content-type': 'application/zip' },
        body: file,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`模板或页面包上传失败：HTTP ${response.status}`)
}

export const staticSitesService = {
    listSites: async (): Promise<SiteItem[]> => {
        const result = await call<{ items: SiteItem[] }>('/sites/list')
        return result.items
    },
    getSite: async (id: number): Promise<SiteDetail> => {
        const result = await call<{ item: SiteDetail }>('/sites/get', { id })
        return result.item
    },
    createSite: (input: SiteCreateInput): Promise<{ id: number }> => call('/sites/create', { ...input }),
    updateSite: (input: SiteUpdateInput): Promise<{ id: number }> => call('/sites/update', { ...input }),
    deleteSite: (id: number, slug: string): Promise<{ id: number }> => call('/sites/delete', { id, slug }),

    listTemplates: async (siteId: number): Promise<SiteTemplateItem[]> => {
        const result = await call<{ items: SiteTemplateItem[] }>('/sites/templates/list', { siteId })
        return result.items
    },
    createTemplateUpload: (input: {
        siteId: number
        name: string
        version: string
        sizeBytes: number
    }): Promise<SiteTemplateUploadResult> => call('/sites/templates/create', { ...input }),
    activateTemplate: (templateId: number): Promise<{ templateId: number; precheck: unknown }> =>
        call('/sites/templates/activate', { templateId }),
    deleteTemplate: (templateId: number): Promise<{ id: number }> => call('/sites/templates/delete', { templateId }),

    listContents: async (siteId: number): Promise<{ items: SiteContentItem[]; candidates: SiteContentCandidate[] }> =>
        call('/sites/contents/list', { siteId }),
    linkContent: (input: { siteId: number; publicId?: string; postId?: number }): Promise<{ id: number }> =>
        call('/sites/contents/link', { ...input }),
    unlinkContent: (siteId: number, publicId: string): Promise<{ id: number }> =>
        call('/sites/contents/unlink', { siteId, publicId }),
    renderContent: (siteId: number, publicId: string): Promise<{ requiresIndexRefresh: boolean }> =>
        call('/sites/contents/render', { siteId, publicId }),
    previewContent: (input: ContentPreviewInput): Promise<ContentPreviewResult> =>
        call('/sites/contents/preview', { ...input }),
    syncUnpublished: (siteId: number): Promise<{ synced: number }> =>
        call('/sites/contents/sync-unpublished', { siteId }),

    listBuilds: async (siteId: number): Promise<SiteBuildItem[]> => {
        const result = await call<{ items: SiteBuildItem[] }>('/sites/builds/list', { siteId })
        return result.items
    },
    previewBuild: (siteId: number): Promise<{ buildId: number; preview: SitePreviewResult }> =>
        call('/sites/builds/preview', { siteId }),
    publishBuild: (siteId: number, buildId?: number): Promise<{ build: SiteBuildItem }> =>
        call('/sites/builds/publish', { siteId, ...(buildId === undefined ? {} : { buildId }) }),
    rollbackBuild: (siteId: number, buildId: number): Promise<{ build: SiteBuildItem }> =>
        call('/sites/builds/rollback', { siteId, buildId }),

    createPageUpload: (input: {
        siteId: number
        publicId: string
        sizeBytes: number
    }): Promise<{
        publicId: string
        packageKey: string
        signedUrl: string
        token: string
    }> => call('/sites/pages/create-upload', { ...input }),
    publishPage: (input: {
        siteId: number
        publicId: string
        packageKey: string
        injectBase: boolean
    }): Promise<{
        path: string
        files: string[]
    }> => call('/sites/pages/publish', { ...input }),
}
