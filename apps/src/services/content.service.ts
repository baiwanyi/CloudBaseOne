/**
 * 内容服务：封装公开内容读取与会话鉴权的管理端点调用。
 * 复用约定：走 @apps/utils 统一请求内核，解析 V4 包络；管理端点携带 HttpOnly Cookie 与 CSRF Token。
 * 关键约束：公开端点不下发管理凭据；管理端点不持有任何管理密钥，仅凭会话 Cookie + CSRF 调用。
 */
import { OPTIONS_TENANT_ID, request, unwrapApiResponse } from '@apps/utils'
import type {
    AdminPostDetail,
    AdminPostItem,
    ContentUpsertInput,
    MediaItem,
    MediaRegisterInput,
    MenuItem,
    MenuUpsertInput,
    PostStatus,
    PostType,
    PublicPostDetail,
    PublicPostItem,
    TermItem,
} from '@packages/contracts'

interface RequestOptions {
    signal?: AbortSignal
    timeoutMs?: number
}

/** V4 包络解包别名：保留服务层对外符号，语义统一为 result 判定 */
export const unwrapContentEnvelope = unwrapApiResponse

/** 内容端点通用请求：携带会话 Cookie 与 CSRF Token，由统一请求内核注入 */
function call<T>(path: string, body: Record<string, unknown>, options?: RequestOptions): Promise<T> {
    return request<T>(`/content${path}`, {
        method: 'POST',
        ...(options?.signal === undefined ? {} : { signal: options.signal }),
        ...(options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
        body: JSON.stringify({ tenantId: OPTIONS_TENANT_ID, ...body }),
    })
}

/** 公开内容读取：仅返回已发布公开内容 */
export const publicContentService = {
    list: (postType: PostType = 'post', limit = 20, offset = 0, options?: RequestOptions): Promise<{ items: PublicPostItem[] }> =>
        call('/public/list', { postType, limit, offset }, options),
    detail: (slug: string, postType: PostType = 'post', options?: RequestOptions): Promise<{ item: PublicPostDetail }> =>
        call('/public/detail', { postType, slug }, options),
    terms: (taxonomy = 'category', options?: RequestOptions): Promise<{ items: TermItem[] }> =>
        call('/public/terms', { taxonomy }, options),
    menus: (options?: RequestOptions): Promise<{ items: MenuItem[] }> =>
        call('/public/menus', {}, options),
}

/** 管理端内容服务：全部经会话 Cookie + CSRF 鉴权 */
export const contentAdminService = {
    list: (postType: PostType = 'post', status: PostStatus | '', options?: RequestOptions): Promise<{ items: AdminPostItem[] }> =>
        call('/admin/list', { postType, status }, options),
    get: (id: number, options?: RequestOptions): Promise<{ item: AdminPostDetail }> =>
        call('/admin/get', { id }, options),
    upsert: (input: ContentUpsertInput, options?: RequestOptions): Promise<{ id: number }> =>
        call('/admin/upsert', { ...input }, options),
    remove: (id: number, options?: RequestOptions): Promise<{ id: number }> =>
        call('/admin/delete', { id }, options),
    publish: (id: number, status: 'draft' | 'published', options?: RequestOptions): Promise<{ id: number; status: string }> =>
        call('/admin/publish', { id, status }, options),
    terms: (taxonomy = 'category', options?: RequestOptions): Promise<{ items: TermItem[] }> =>
        call('/admin/terms', { taxonomy }, options),
    mediaList: (limit = 20, offset = 0, mimeType = '', options?: RequestOptions): Promise<{ items: MediaItem[] }> =>
        call('/admin/media/list', { limit, offset, mimeType }, options),
    mediaGet: (id: number, options?: RequestOptions): Promise<{ item: MediaItem }> =>
        call('/admin/media/get', { id }, options),
    mediaRegister: (input: MediaRegisterInput, options?: RequestOptions): Promise<{ id: number }> =>
        call('/admin/media/register', { ...input }, options),
    mediaUpdate: (id: number, title: string, options?: RequestOptions): Promise<{ id: number }> =>
        call('/admin/media/update', { id, title }, options),
    mediaRemove: (id: number, options?: RequestOptions): Promise<{ id: number }> =>
        call('/admin/media/delete', { id }, options),
    menus: (options?: RequestOptions): Promise<{ items: MenuItem[] }> =>
        call('/admin/menus', {}, options),
    menuUpsert: (input: MenuUpsertInput, options?: RequestOptions): Promise<{ id: number }> =>
        call('/admin/menu/upsert', { ...input }, options),
    menuRemove: (id: number, options?: RequestOptions): Promise<{ id: number }> =>
        call('/admin/menu/delete', { id }, options),
}
