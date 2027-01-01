/**
 * 内容 RPC 端口：把 cms 内容域的 PostgREST 函数封装为类型化 DTO。
 * 复用约定：经 CloudBaseApp.raw.rdb() 调用 public 下的 SECURITY DEFINER 函数，与 auth/options 同构。
 * 关键约束：全部调用参数化传参、不拼接 SQL；响应经 DTO 白名单逐字段装配，格式异常即抛错。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import type {
    AdminPostDetail,
    AdminPostItem,
    CarouselPostItem,
    ContentListResult,
    ContentListSort,
    ContentUpsertInput,
    MenuItem,
    PermissionCodeValue,
    PostStatus,
    PostSupport,
    PostType,
    PostTypeDefinition,
    PublicPostDetail,
    PublicPostItem,
    TermItem,
    TermListSort,
    TermUpsertInput,
} from '@packages/contracts'
import { ALL_PERMISSIONS, STORY_CATEGORY_SLUG } from '@packages/contracts'
import { CONTENT_MESSAGES, ContentRequestError } from './response'
import type { ContentFunctionConfig } from './config'

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface ContentRpc {
    publicList(tenantId: number, postType: PostType, limit: number, offset: number): Promise<PublicPostItem[]>
    publicDetail(tenantId: number, postType: PostType, publicId: string): Promise<PublicPostDetail | null>
    publicTerms(tenantId: number, taxonomy: string): Promise<TermItem[]>
    adminList(
        tenantId: number,
        postType: PostType,
        status: PostStatus | '',
        limit: number,
        offset: number,
        keyword: string,
        categoryId: number,
        sort: ContentListSort,
    ): Promise<Pick<ContentListResult, 'items' | 'total'>>
    adminGet(tenantId: number, publicId: string): Promise<AdminPostDetail | null>
    adminUpsert(tenantId: number, input: ContentUpsertInput): Promise<{ id: number; publicId: string } | null>
    adminDelete(tenantId: number, postId: number): Promise<number | null>
    adminPublish(tenantId: number, postId: number, status: PostStatus): Promise<number | null>
    adminTerms(tenantId: number, taxonomy: string, sort: TermListSort): Promise<TermItem[]>
    adminTermUpsert(tenantId: number, input: TermUpsertInput): Promise<number | null>
    adminTermDelete(tenantId: number, termId: number): Promise<number | null>
    menuPublicList(tenantId: number): Promise<MenuItem[]>
    menuAdminList(tenantId: number): Promise<MenuItem[]>
    postTypeList(tenantId: number): Promise<PostTypeDefinition[]>
    carouselPublicList(tenantId: number): Promise<CarouselPostItem[]>
}

type Row = Record<string, unknown>

/** RPC 调用失败错误：保留 PostgREST/PG 错误码，供上层识别唯一约束冲突等场景 */
class RdbRpcCallError extends Error {
    readonly code: string | null

    constructor(message: string, code: string | null) {
        super(message)
        this.name = 'RdbRpcCallError'
        this.code = code
    }
}

function readString(row: Row, key: string): string {
    const value = row[key]
    return typeof value === 'string' ? value : ''
}

function readId(row: Row, key: string): number {
    const value = row[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function readNumberArray(row: Row, key: string): number[] {
    const value = row[key]
    if (!Array.isArray(value)) return []
    return value.filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
}

function readStringArray(row: Row, key: string): string[] {
    const value = row[key]
    if (!Array.isArray(value)) return []
    return value.filter((item): item is string => typeof item === 'string')
}

function toPublicItem(row: Row): PublicPostItem {
    return {
        id: readId(row, 'id'),
        publicId: readString(row, 'publicId'),
        slug: readString(row, 'slug'),
        title: readString(row, 'title'),
        excerpt: readString(row, 'excerpt'),
        publishedAt: readString(row, 'publishedAt') || null,
    }
}

function toPublicDetail(row: Row): PublicPostDetail {
    return { ...toPublicItem(row), content: readString(row, 'content') }
}

function toCarouselItem(row: Row): CarouselPostItem {
    return { ...toPublicItem(row), thumbnail: readString(row, 'thumbnail') }
}

function toAdminItem(row: Row): AdminPostItem {
    return {
        ...toPublicItem(row),
        status: readString(row, 'status') as PostStatus,
        visibility: readString(row, 'visibility') as 'public' | 'private',
        thumbnail: readString(row, 'thumbnail'),
        categories: readStringArray(row, 'categories'),
        updatedAt: readString(row, 'updatedAt'),
    }
}

function toAdminDetail(row: Row): AdminPostDetail {
    const metaValue = row['meta']
    const meta: Record<string, string> = {}
    if (isRecord(metaValue)) {
        for (const [key, value] of Object.entries(metaValue)) {
            if (typeof value === 'string') meta[key] = value
        }
    }
    return { ...toAdminItem(row), content: readString(row, 'content'), meta, termIds: readNumberArray(row, 'termIds') }
}

const POST_SUPPORTS: readonly PostSupport[] = [
    'title',
    'editor',
    'excerpt',
    'thumbnail',
    'custom-fields',
    'page-attributes',
]

function isPostSupport(value: string): value is PostSupport {
    return POST_SUPPORTS.some((item) => item === value)
}

function readPermission(value: unknown): PermissionCodeValue | null {
    if (typeof value !== 'string') return null
    return ALL_PERMISSIONS.find((code) => code === value) ?? null
}

/** 把 post_type 表定义 JSON 裁剪为合法 PostTypeDefinition；结构不合法返回 null 由调用方记录并跳过 */
function toPostTypeDefinition(row: Row): PostTypeDefinition | null {
    const key = row['key']
    const labels = row['labels']
    const capabilities = row['capabilities']
    const supportsRaw = row['supports']
    const taxonomiesRaw = row['taxonomies']
    if (
        typeof key !== 'string' ||
        !isRecord(labels) ||
        !isRecord(capabilities) ||
        !Array.isArray(supportsRaw) ||
        !Array.isArray(taxonomiesRaw)
    )
        return null
    const singular = labels['singular']
    const plural = labels['plural']
    const menuName = labels['menuName']
    if (typeof singular !== 'string' || typeof plural !== 'string' || typeof menuName !== 'string') return null
    const read = readPermission(capabilities['read'])
    const update = readPermission(capabilities['update'])
    if (read === null || update === null) return null
    const supports: PostSupport[] = []
    for (const item of supportsRaw) {
        if (typeof item !== 'string' || !isPostSupport(item)) return null
        supports.push(item)
    }
    const taxonomies: string[] = []
    for (const item of taxonomiesRaw) {
        if (typeof item !== 'string') return null
        taxonomies.push(item)
    }
    const rewriteSlug = row['rewriteSlug']
    const metaKeysRaw = row['metaKeys']
    const metaKeys =
        Array.isArray(metaKeysRaw) && metaKeysRaw.every((item): item is string => typeof item === 'string')
            ? metaKeysRaw
            : undefined
    return {
        key,
        labels: { singular, plural, menuName },
        isPublic: row['isPublic'] === true,
        showUi: row['showUi'] === true,
        supports,
        taxonomies,
        capabilities: { read, update },
        ...(typeof rewriteSlug === 'string' ? { rewriteSlug } : {}),
        ...(metaKeys === undefined ? {} : { metaKeys }),
    }
}

function toMenuItem(row: Row): MenuItem {
    const parent = row['parentId']
    return {
        id: readId(row, 'id'),
        title: readString(row, 'title'),
        path: readString(row, 'path'),
        permission: readString(row, 'permission'),
        icon: readString(row, 'icon'),
        groupKey: readString(row, 'groupKey'),
        groupTitle: readString(row, 'groupTitle'),
        groupOrder: readId(row, 'groupOrder'),
        order: readId(row, 'order'),
        parentId: typeof parent === 'number' && Number.isFinite(parent) ? parent : null,
    }
}

function toTermItem(row: Row): TermItem {
    return {
        id: readId(row, 'id'),
        name: readString(row, 'name'),
        slug: readString(row, 'slug'),
        description: readString(row, 'description'),
        thumbnail: readString(row, 'thumbnail'),
        count: readId(row, 'count'),
        createdAt: readString(row, 'createdAt'),
    }
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: ContentFunctionConfig): ContentRpc {
    let cachedApp: ReturnType<typeof CloudBaseApp.getInstance> | null = null
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            if (cachedApp === null) {
                cachedApp = CloudBaseApp.getInstance({
                    env: config.envId,
                    ...(config.region === null ? {} : { region: config.region }),
                    accessKey: config.apiKey,
                })
            }
            cachedRdb = new RdbService(cachedApp)
        }
        return cachedRdb
    }
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const response = await getRdb().rpc<unknown>(fn, args)
        if (response.error !== null) {
            const message = response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`
            throw new RdbRpcCallError(message, response.error.code ?? null)
        }
        return response.data
    }
    const rows = async (fn: string, args: Record<string, unknown>): Promise<Row[]> => {
        const value = await call(fn, args)
        return Array.isArray(value) ? value.filter(isRecord) : []
    }
    const rowOrNull = async (fn: string, args: Record<string, unknown>): Promise<Row | null> => {
        const value = await call(fn, args)
        if (!isRecord(value)) return null
        const isEmpty = Object.keys(value).length === 0
        return isEmpty ? null : value
    }
    const readIdOrNull = async (fn: string, args: Record<string, unknown>): Promise<number | null> => {
        const value = await call(fn, args)
        if (!isRecord(value) || typeof value['id'] !== 'number') return null
        return value['id']
    }
    const readUpsertResultOrNull = async (
        fn: string,
        args: Record<string, unknown>,
    ): Promise<{ id: number; publicId: string } | null> => {
        const value = await call(fn, args)
        if (!isRecord(value) || typeof value['id'] !== 'number' || typeof value['publicId'] !== 'string') return null
        return { id: value['id'], publicId: value['publicId'] }
    }

    return {
        publicList: async (tenantId, postType, limit, offset) =>
            (
                await rows('content_public_list', {
                    p_tenant_id: tenantId,
                    p_post_type: postType,
                    p_limit: limit,
                    p_offset: offset,
                })
            ).map(toPublicItem),
        publicDetail: async (tenantId, postType, publicId) => {
            const row = await rowOrNull('content_public_detail', {
                p_tenant_id: tenantId,
                p_post_type: postType,
                p_slug: publicId,
            })
            return row === null ? null : toPublicDetail(row)
        },
        publicTerms: async (tenantId, taxonomy) =>
            (
                await rows('content_term_public_list', {
                    p_tenant_id: tenantId,
                    p_taxonomy: taxonomy,
                })
            ).map(toTermItem),
        adminList: async (tenantId, postType, status, limit, offset, keyword, categoryId, sort) => {
            const row = await rowOrNull('content_admin_list', {
                p_tenant_id: tenantId,
                p_post_type: postType,
                p_status: status,
                p_limit: limit,
                p_offset: offset,
                p_keyword: keyword,
                p_category_id: categoryId,
                p_sort: sort,
            })
            const rawItems = row?.['items']
            const rawTotal = row?.['total']
            return {
                items: Array.isArray(rawItems) ? rawItems.filter(isRecord).map(toAdminItem) : [],
                total: typeof rawTotal === 'number' && Number.isFinite(rawTotal) ? rawTotal : 0,
            }
        },
        adminGet: async (tenantId, publicId) => {
            const row = await rowOrNull('content_admin_get', { p_tenant_id: tenantId, p_public_id: publicId })
            return row === null ? null : toAdminDetail(row)
        },
        adminUpsert: async (tenantId, input) => {
            try {
                return await readUpsertResultOrNull('content_admin_upsert', {
                    p_tenant_id: tenantId,
                    p_post_id: input.id ?? 0,
                    p_post_type: input.postType,
                    p_slug: input.slug,
                    p_title: input.title,
                    p_content: input.content,
                    p_excerpt: input.excerpt,
                    p_status: input.status,
                    p_visibility: input.visibility,
                    p_term_ids: input.termIds,
                    p_thumbnail: input.thumbnail ?? '',
                })
            } catch (error) {
                if (error instanceof RdbRpcCallError && error.code === '23505') {
                    throw new ContentRequestError(409, 'SLUG_CONFLICT', CONTENT_MESSAGES.slugConflict)
                }
                throw error
            }
        },
        adminDelete: async (tenantId, postId) =>
            readIdOrNull('content_admin_delete', {
                p_tenant_id: tenantId,
                p_post_id: postId,
            }),
        adminPublish: async (tenantId, postId, status) =>
            readIdOrNull('content_admin_publish', {
                p_tenant_id: tenantId,
                p_post_id: postId,
                p_status: status,
            }),
        adminTerms: async (tenantId, taxonomy, sort) =>
            (
                await rows('content_term_list', {
                    p_tenant_id: tenantId,
                    p_taxonomy: taxonomy,
                    p_sort: sort,
                })
            ).map(toTermItem),
        adminTermUpsert: async (tenantId, input) =>
            readIdOrNull('content_term_upsert', {
                p_tenant_id: tenantId,
                p_term_id: input.id ?? 0,
                p_taxonomy: input.taxonomy,
                p_name: input.name,
                p_slug: input.slug,
                p_description: input.description ?? '',
                p_thumbnail: input.thumbnail ?? '',
            }),
        adminTermDelete: async (tenantId, termId) =>
            readIdOrNull('content_term_delete', {
                p_tenant_id: tenantId,
                p_term_id: termId,
            }),
        menuPublicList: async (tenantId) =>
            (await rows('content_menu_public_list', { p_tenant_id: tenantId })).map(toMenuItem),
        menuAdminList: async (tenantId) =>
            (await rows('content_menu_admin_list', { p_tenant_id: tenantId })).map(toMenuItem),
        postTypeList: async (tenantId) => {
            const list = await rows('post_type_list', { p_tenant_id: tenantId })
            const definitions: PostTypeDefinition[] = []
            for (const row of list) {
                const definition = toPostTypeDefinition(row)
                if (definition === null) {
                    console.info(
                        JSON.stringify({
                            '[content][post_type]': '忽略非法内容类型定义',
                            key: typeof row['key'] === 'string' ? row['key'] : '',
                        }),
                    )
                    continue
                }
                definitions.push(definition)
            }
            return definitions
        },
        carouselPublicList: async (tenantId) =>
            (
                await rows('carousel_public_list', {
                    p_tenant_id: tenantId,
                    p_category_slug: STORY_CATEGORY_SLUG,
                })
            ).map(toCarouselItem),
    }
}
