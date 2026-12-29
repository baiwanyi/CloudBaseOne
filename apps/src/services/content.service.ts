/**
 * 内容服务：封装公开内容读取与会话鉴权的管理端点调用。
 * 复用约定：走 @apps/utils 统一请求内核，解析 V4 包络；管理端点携带 HttpOnly Cookie 与 CSRF Token。
 * 关键约束：公开端点不下发管理凭据；管理端点不持有任何管理密钥，仅凭会话 Cookie + CSRF 调用。
 */
import { requestWithTenant, type ServiceRequestOptions } from '@apps/utils'
import type {
    AdminCarouselItem,
    AdminPostDetail,
    CarouselMetaInput,
    CarouselStoryItem,
    ContentListResult,
    ContentUpsertInput,
    MenuItem,
    PostStatus,
    PostType,
    PostTypeDefinition,
    PublicPostDetail,
    PublicPostItem,
    TermItem,
    TermUpsertInput,
} from '@packages/contracts'

/** 内容端点通用请求：携带会话 Cookie 与 CSRF Token，由统一请求内核注入 */
function call<T>(path: string, body: Record<string, unknown>, options?: ServiceRequestOptions): Promise<T> {
    return requestWithTenant<T>('/content', path, body, options)
}

/** 公开内容读取：仅返回已发布公开内容 */
export const publicContentService = {
    list: (postType: PostType = 'post', limit = 20, offset = 0, options?: ServiceRequestOptions): Promise<{ items: PublicPostItem[] }> =>
        call('/public/list', { postType, limit, offset }, options),
    detail: (publicId: string, postType: PostType = 'post', options?: ServiceRequestOptions): Promise<{ item: PublicPostDetail }> =>
        call('/public/detail', { postType, publicId }, options),
    terms: (taxonomy = 'category', options?: ServiceRequestOptions): Promise<{ items: TermItem[] }> =>
        call('/public/terms', { taxonomy }, options),
    menus: (options?: ServiceRequestOptions): Promise<{ items: MenuItem[] }> =>
        call('/public/menus', {}, options),
    carousel: (options?: ServiceRequestOptions): Promise<{ items: CarouselStoryItem[] }> =>
        call('/public/carousel', {}, options),
    postTypes: (options?: ServiceRequestOptions): Promise<{ items: PostTypeDefinition[] }> =>
        call('/public/post-types', {}, options),
}

/** 管理端内容服务：全部经会话 Cookie + CSRF 鉴权 */
export const contentAdminService = {
    list: (postType: PostType = 'post', status: PostStatus | '', options?: ServiceRequestOptions): Promise<ContentListResult> =>
        call('/admin/list', { postType, ...(status === '' ? {} : { status }) }, options),
    count: (postType: PostType, status: PostStatus | '', options?: ServiceRequestOptions): Promise<Pick<ContentListResult, 'total'>> =>
        call('/admin/list', { postType, ...(status === '' ? {} : { status }), page: 1, pageSize: 1 }, options),
    listPaged: (postType: PostType, page: number, pageSize: number, options?: ServiceRequestOptions): Promise<ContentListResult> =>
        call('/admin/list', { postType, page, pageSize }, options),
    get: (publicId: string, options?: ServiceRequestOptions): Promise<{ item: AdminPostDetail }> =>
        call('/admin/get', { publicId }, options),
    upsert: (input: ContentUpsertInput, options?: ServiceRequestOptions): Promise<{ id: number; publicId: string }> =>
        call('/admin/upsert', { ...input }, options),
    remove: (id: number, options?: ServiceRequestOptions): Promise<{ id: number }> =>
        call('/admin/delete', { id }, options),
    publish: (id: number, status: 'draft' | 'published', options?: ServiceRequestOptions): Promise<{ id: number; status: string }> =>
        call('/admin/publish', { id, status }, options),
    terms: (taxonomy = 'category', options?: ServiceRequestOptions): Promise<{ items: TermItem[] }> =>
        call('/admin/terms', { taxonomy }, options),
    termUpsert: (input: TermUpsertInput, options?: ServiceRequestOptions): Promise<{ id: number }> =>
        call('/admin/term/upsert', { ...input }, options),
    termRemove: (id: number, options?: ServiceRequestOptions): Promise<{ id: number }> =>
        call('/admin/term/delete', { id }, options),

    menus: (options?: ServiceRequestOptions): Promise<{ items: MenuItem[] }> =>
        call('/admin/menus', {}, options),
    postTypes: (options?: ServiceRequestOptions): Promise<{ items: PostTypeDefinition[] }> =>
        call('/admin/post-types', {}, options),
    carouselList: (options?: ServiceRequestOptions): Promise<{ items: AdminCarouselItem[] }> =>
        call('/admin/carousel/list', {}, options),
    carouselMeta: (input: CarouselMetaInput, options?: ServiceRequestOptions): Promise<{ id: number }> =>
        call('/admin/carousel/meta', { ...input }, options),
    carouselReorder: (ids: number[], options?: ServiceRequestOptions): Promise<{ ids: number[] }> =>
        call('/admin/carousel/reorder', { ids }, options),
}
