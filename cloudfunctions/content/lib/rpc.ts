/**
 * 内容 RPC 端口：把 cms 内容域的 PostgREST 函数封装为类型化 DTO。
 * 复用约定：经 CloudBaseApp.raw.rdb() 调用 public 下的 SECURITY DEFINER 函数，与 auth/options 同构。
 * 关键约束：全部调用参数化传参、不拼接 SQL；响应经 DTO 白名单逐字段装配，格式异常即抛错。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { POST_TYPE_KEY_PATTERN } from '@packages/contracts'
import type {
    AdminPostDetail,
    AdminPostItem,
    ContentListResult,
    ContentUpsertInput,
    MediaItem,
    MediaListResult,
    MediaRegisterInput,
    MenuItem,
    MenuUpsertInput,
    PostStatus,
    PostType,
    PublicPostDetail,
    PublicPostItem,
    TermItem,
    TermUpsertInput,
    UploadRelationRef,
} from '@packages/contracts'
import type { ContentFunctionConfig } from './config'

/** 媒体删除结果：数据库记录清理后返回云端文件路径 */
export interface MediaDeleteResult {
    id: number
    fileKey: string
}

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface ContentRpc {
    publicList(tenantId: string, postType: PostType, limit: number, offset: number): Promise<PublicPostItem[]>
    publicDetail(tenantId: string, postType: PostType, publicId: string): Promise<PublicPostDetail | null>
    publicTerms(tenantId: string, taxonomy: string): Promise<TermItem[]>
    adminList(
        tenantId: string,
        postType: PostType,
        status: PostStatus | '',
        limit: number,
        offset: number,
    ): Promise<Pick<ContentListResult, 'items' | 'total'>>
    adminGet(tenantId: string, publicId: string): Promise<AdminPostDetail | null>
    adminUpsert(tenantId: string, input: ContentUpsertInput): Promise<{ id: number; publicId: string } | null>
    adminDelete(tenantId: string, postId: number): Promise<number | null>
    adminPublish(tenantId: string, postId: number, status: PostStatus): Promise<number | null>
    adminTerms(tenantId: string, taxonomy: string): Promise<TermItem[]>
    adminTermUpsert(tenantId: string, input: TermUpsertInput): Promise<number | null>
    adminTermDelete(tenantId: string, termId: number): Promise<number | null>
    mediaList(
        tenantId: string,
        limit: number,
        offset: number,
        mimeType: string,
        uploadedBy?: string,
    ): Promise<MediaListResult>
    mediaGet(tenantId: string, id: number): Promise<MediaItem | null>
    mediaRegister(tenantId: string, input: MediaRegisterInput, uploadedBy: string): Promise<number | null>
    mediaUpdate(tenantId: string, id: number, title: string): Promise<number | null>
    mediaDelete(tenantId: string, id: number): Promise<MediaDeleteResult | null>
    listUploadRelations(tenantId: string, uploadId: number): Promise<UploadRelationRef[]>
    menuPublicList(tenantId: string): Promise<MenuItem[]>
    menuAdminList(tenantId: string): Promise<MenuItem[]>
    menuUpsert(tenantId: string, input: MenuUpsertInput): Promise<number | null>
    menuDelete(tenantId: string, id: number): Promise<number | null>
}

const POST_TYPE_REGEX = new RegExp(POST_TYPE_KEY_PATTERN)

type Row = Record<string, unknown>

function readString(row: Row, key: string): string {
    const value = row[key]
    return typeof value === 'string' ? value : ''
}

function readId(row: Row, key: string): number {
    const value = row[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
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

function toAdminItem(row: Row): AdminPostItem {
    return {
        ...toPublicItem(row),
        status: readString(row, 'status') as PostStatus,
        visibility: readString(row, 'visibility') as 'public' | 'private',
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
    return { ...toAdminItem(row), content: readString(row, 'content'), meta }
}

function toMediaItem(row: Row): MediaItem {
    const uploadedBy = row['uploadedBy']
    return {
        id: readId(row, 'id'),
        fileKey: readString(row, 'fileKey'),
        url: readString(row, 'url'),
        mimeType: readString(row, 'mimeType'),
        sizeBytes: readId(row, 'sizeBytes'),
        width: readId(row, 'width'),
        height: readId(row, 'height'),
        title: readString(row, 'title'),
        uploadedBy: typeof uploadedBy === 'string' && uploadedBy.length > 0 ? uploadedBy : null,
        createdAt: readString(row, 'createdAt'),
    }
}

function toUploadRelationRef(row: Row): UploadRelationRef {
    const refType = row['refType']
    if (typeof refType !== 'string' || !POST_TYPE_REGEX.test(refType)) {
        throw new Error('媒体引用类型格式异常')
    }
    return {
        refType,
        refId: readId(row, 'refId'),
        postTitle: readString(row, 'postTitle'),
        postSlug: readString(row, 'postSlug'),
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
        count: readId(row, 'count'),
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
            throw new Error(message)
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
        adminList: async (tenantId, postType, status, limit, offset) => {
            const row = await rowOrNull('content_admin_list', {
                p_tenant_id: tenantId,
                p_post_type: postType,
                p_status: status,
                p_limit: limit,
                p_offset: offset,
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
        adminUpsert: async (tenantId, input) =>
            readUpsertResultOrNull('content_admin_upsert', {
                p_tenant_id: tenantId,
                p_post_id: input.id ?? 0,
                p_post_type: input.postType,
                p_slug: input.slug,
                p_title: input.title,
                p_content: input.content,
                p_excerpt: input.excerpt,
                p_status: input.status,
                p_visibility: input.visibility,
            }),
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
        adminTerms: async (tenantId, taxonomy) =>
            (
                await rows('content_term_list', {
                    p_tenant_id: tenantId,
                    p_taxonomy: taxonomy,
                })
            ).map(toTermItem),
        adminTermUpsert: async (tenantId, input) =>
            readIdOrNull('content_term_upsert', {
                p_tenant_id: tenantId,
                p_term_id: input.id ?? 0,
                p_taxonomy: input.taxonomy,
                p_name: input.name,
                p_slug: input.slug,
            }),
        adminTermDelete: async (tenantId, termId) =>
            readIdOrNull('content_term_delete', {
                p_tenant_id: tenantId,
                p_term_id: termId,
            }),
        mediaList: async (tenantId, limit, offset, mimeType, uploadedBy) => {
            const row = await rowOrNull('content_media_list', {
                p_tenant_id: tenantId,
                p_limit: limit,
                p_offset: offset,
                p_mime_type: mimeType,
                p_uploaded_by: uploadedBy ?? '',
            })
            const rawItems = row?.['items']
            const rawTotal = row?.['total']
            return {
                items: Array.isArray(rawItems) ? rawItems.filter(isRecord).map(toMediaItem) : [],
                total: typeof rawTotal === 'number' && Number.isFinite(rawTotal) ? rawTotal : 0,
            }
        },
        mediaGet: async (tenantId, id) => {
            const row = await rowOrNull('content_media_get', { p_tenant_id: tenantId, p_upload_id: id })
            return row === null ? null : toMediaItem(row)
        },
        mediaRegister: async (tenantId, input, uploadedBy) =>
            readIdOrNull('content_media_register', {
                p_tenant_id: tenantId,
                p_file_key: input.fileKey,
                p_url: input.url,
                p_mime_type: input.mimeType,
                p_size_bytes: input.sizeBytes,
                p_width: input.width,
                p_height: input.height,
                p_title: input.title,
                p_uploaded_by: uploadedBy,
            }),
        mediaUpdate: async (tenantId, id, title) =>
            readIdOrNull('content_media_update', {
                p_tenant_id: tenantId,
                p_upload_id: id,
                p_title: title,
            }),
        mediaDelete: async (tenantId, id) => {
            const value = await call('content_media_delete', { p_tenant_id: tenantId, p_upload_id: id })
            if (!isRecord(value) || typeof value['id'] !== 'number' || typeof value['fileKey'] !== 'string') return null
            return { id: value['id'], fileKey: value['fileKey'] }
        },
        listUploadRelations: async (tenantId, uploadId) =>
            (
                await rows('content_upload_relation_list', {
                    p_tenant_id: tenantId,
                    p_upload_id: uploadId,
                })
            ).map(toUploadRelationRef),
        menuPublicList: async (tenantId) =>
            (await rows('content_menu_public_list', { p_tenant_id: tenantId })).map(toMenuItem),
        menuAdminList: async (tenantId) =>
            (await rows('content_menu_admin_list', { p_tenant_id: tenantId })).map(toMenuItem),
        menuUpsert: async (tenantId, input) =>
            readIdOrNull('content_menu_upsert', {
                p_tenant_id: tenantId,
                p_menu_id: input.id ?? 0,
                p_path: input.path,
                p_title: input.title,
                p_permission: input.permission ?? '',
                p_icon: input.icon ?? '',
                p_group_key: input.groupKey,
                p_group_title: input.groupTitle,
                p_group_order: input.groupOrder,
                p_menu_order: input.order,
                p_parent_id: input.parentId ?? null,
            }),
        menuDelete: async (tenantId, id) =>
            readIdOrNull('content_menu_delete', {
                p_tenant_id: tenantId,
                p_menu_id: id,
            }),
    }
}
