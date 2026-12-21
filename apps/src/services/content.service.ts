/**
 * 内容服务：封装公开内容读取与会话鉴权的管理端点调用。
 * 复用约定：走统一网关地址与 fetch，解析云函数六字段包络；管理端点携带 HttpOnly Cookie 与 CSRF Token。
 * 关键约束：公开端点不下发管理凭据；管理端点不持有任何管理密钥，仅凭会话 Cookie + CSRF 调用。
 */
import { API_BASE_URL } from '@apps/cloudbase'
import { OPTIONS_TENANT_ID, getCsrfToken } from '@apps/utils'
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

interface ContentEnvelope<T> {
    ok: boolean
    data: T
    error: { code: string; message: string } | null
}

const DEFAULT_TIMEOUT_MS = 10_000

interface RequestOptions {
    signal?: AbortSignal
    timeoutMs?: number
}

/** 解析六字段包络：仅接受 ok=true，失败抛出带错误码的可识别异常 */
export function unwrapContentEnvelope<T>(body: unknown): T {
    if (!body || typeof body !== 'object') throw new Error('内容响应格式错误：期望对象类型')
    const envelope = body as ContentEnvelope<T>
    if (envelope.ok !== true) {
        const code = envelope.error?.code ?? 'UNKNOWN'
        const message = envelope.error?.message ?? '内容请求失败'
        throw new Error(`内容请求失败[${code}]：${message}`)
    }
    return envelope.data
}

async function request<T>(path: string, body: Record<string, unknown>, isAdmin: boolean, options?: RequestOptions): Promise<T> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), options?.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    const external = options?.signal
    const signal = external && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([external, controller.signal])
        : (external ?? controller.signal)
    const csrf = isAdmin ? getCsrfToken() : ''
    try {
        const response = await fetch(`${API_BASE_URL}/content${path}`, {
            method: 'POST',
            credentials: 'include',
            signal,
            headers: {
                'Content-Type': 'application/json',
                ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
            },
            body: JSON.stringify({ tenantId: OPTIONS_TENANT_ID, ...body }),
        })
        if (!response.ok) throw new Error(`内容请求失败，状态码 ${response.status}`)
        if (!response.headers.get('content-type')?.includes('application/json')) {
            throw new Error('内容响应格式错误：返回非 JSON 内容')
        }
        return unwrapContentEnvelope<T>(await response.json())
    } finally {
        clearTimeout(timeout)
    }
}

/** 公开内容读取：仅返回已发布公开内容 */
export const publicContentService = {
    list: (postType: PostType = 'post', limit = 20, offset = 0, options?: RequestOptions): Promise<{ items: PublicPostItem[] }> =>
        request('/public/list', { postType, limit, offset }, false, options),
    detail: (slug: string, postType: PostType = 'post', options?: RequestOptions): Promise<{ item: PublicPostDetail }> =>
        request('/public/detail', { postType, slug }, false, options),
    terms: (taxonomy = 'category', options?: RequestOptions): Promise<{ items: TermItem[] }> =>
        request('/public/terms', { taxonomy }, false, options),
    menus: (options?: RequestOptions): Promise<{ items: MenuItem[] }> =>
        request('/public/menus', {}, false, options),
}

/** 管理端内容服务：全部经会话 Cookie + CSRF 鉴权 */
export const contentAdminService = {
    list: (postType: PostType = 'post', status: PostStatus | '', options?: RequestOptions): Promise<{ items: AdminPostItem[] }> =>
        request('/admin/list', { postType, status }, true, options),
    get: (id: number, options?: RequestOptions): Promise<{ item: AdminPostDetail }> =>
        request('/admin/get', { id }, true, options),
    upsert: (input: ContentUpsertInput, options?: RequestOptions): Promise<{ id: number }> =>
        request('/admin/upsert', { ...input }, true, options),
    remove: (id: number, options?: RequestOptions): Promise<{ id: number }> =>
        request('/admin/delete', { id }, true, options),
    publish: (id: number, status: 'draft' | 'published', options?: RequestOptions): Promise<{ id: number; status: string }> =>
        request('/admin/publish', { id, status }, true, options),
    terms: (taxonomy = 'category', options?: RequestOptions): Promise<{ items: TermItem[] }> =>
        request('/admin/terms', { taxonomy }, true, options),
    mediaList: (limit = 20, offset = 0, mimeType = '', options?: RequestOptions): Promise<{ items: MediaItem[] }> =>
        request('/admin/media/list', { limit, offset, mimeType }, true, options),
    mediaGet: (id: number, options?: RequestOptions): Promise<{ item: MediaItem }> =>
        request('/admin/media/get', { id }, true, options),
    mediaRegister: (input: MediaRegisterInput, options?: RequestOptions): Promise<{ id: number }> =>
        request('/admin/media/register', { ...input }, true, options),
    mediaUpdate: (id: number, title: string, options?: RequestOptions): Promise<{ id: number }> =>
        request('/admin/media/update', { id, title }, true, options),
    mediaRemove: (id: number, options?: RequestOptions): Promise<{ id: number }> =>
        request('/admin/media/delete', { id }, true, options),
    menus: (options?: RequestOptions): Promise<{ items: MenuItem[] }> =>
        request('/admin/menus', {}, true, options),
    menuUpsert: (input: MenuUpsertInput, options?: RequestOptions): Promise<{ id: number }> =>
        request('/admin/menu/upsert', { ...input }, true, options),
    menuRemove: (id: number, options?: RequestOptions): Promise<{ id: number }> =>
        request('/admin/menu/delete', { id }, true, options),
}
