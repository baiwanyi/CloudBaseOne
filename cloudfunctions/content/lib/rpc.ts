/**
 * 内容 RPC 端口：把 cms 内容域的 PostgREST 函数封装为类型化 DTO。
 * 复用约定：经 CloudBaseApp.raw.rdb() 调用 public 下的 SECURITY DEFINER 函数，与 auth/options 同构。
 * 关键约束：全部调用参数化传参、不拼接 SQL；响应经 DTO 白名单逐字段装配，格式异常即抛错。
 */
import { CloudBaseApp } from 'cloudfunctionone/sdk'
import type {
    AdminPostDetail,
    AdminPostItem,
    ContentUpsertInput,
    PostStatus,
    PostType,
    PublicPostDetail,
    PublicPostItem,
    TermItem,
} from '@packages/contracts'
import type { ContentFunctionConfig } from './config'

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface ContentRpc {
    publicList(tenantId: string, postType: PostType, limit: number, offset: number): Promise<PublicPostItem[]>
    publicDetail(tenantId: string, postType: PostType, slug: string): Promise<PublicPostDetail | null>
    publicTerms(tenantId: string, taxonomy: string): Promise<TermItem[]>
    adminList(tenantId: string, postType: PostType, status: PostStatus | '', limit: number, offset: number): Promise<AdminPostItem[]>
    adminGet(tenantId: string, postId: number): Promise<AdminPostDetail | null>
    adminUpsert(tenantId: string, input: ContentUpsertInput): Promise<number | null>
    adminDelete(tenantId: string, postId: number): Promise<number | null>
    adminPublish(tenantId: string, postId: number, status: PostStatus): Promise<number | null>
    adminTerms(tenantId: string, taxonomy: string): Promise<TermItem[]>
}

type Row = Record<string, unknown>

function isRecord(value: unknown): value is Row {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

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
    const app = CloudBaseApp.getInstance({
        env: config.envId,
        ...(config.region === null ? {} : { region: config.region }),
        accessKey: config.apiKey,
    })
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const result: unknown = await app.raw.rdb().rpc(fn, args)
        if (!isRecord(result)) throw new Error(`RPC ${fn} 响应格式错误`)
        const error: unknown = result['error']
        if (error !== undefined && error !== null) {
            const message = isRecord(error) && typeof error['message'] === 'string' ? error['message'] : ''
            throw new Error(message.length > 0 ? message : `RPC ${fn} 调用失败`)
        }
        return result['data']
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

    return {
        publicList: async (tenantId, postType, limit, offset) =>
            (await rows('content_public_list', {
                p_tenant_id: tenantId, p_post_type: postType, p_limit: limit, p_offset: offset,
            })).map(toPublicItem),
        publicDetail: async (tenantId, postType, slug) => {
            const row = await rowOrNull('content_public_detail', {
                p_tenant_id: tenantId, p_post_type: postType, p_slug: slug,
            })
            return row === null ? null : toPublicDetail(row)
        },
        publicTerms: async (tenantId, taxonomy) =>
            (await rows('content_term_public_list', {
                p_tenant_id: tenantId, p_taxonomy: taxonomy,
            })).map(toTermItem),
        adminList: async (tenantId, postType, status, limit, offset) =>
            (await rows('content_admin_list', {
                p_tenant_id: tenantId, p_post_type: postType, p_status: status, p_limit: limit, p_offset: offset,
            })).map(toAdminItem),
        adminGet: async (tenantId, postId) => {
            const row = await rowOrNull('content_admin_get', { p_tenant_id: tenantId, p_post_id: postId })
            return row === null ? null : toAdminDetail(row)
        },
        adminUpsert: async (tenantId, input) => readIdOrNull('content_admin_upsert', {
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
        adminDelete: async (tenantId, postId) => readIdOrNull('content_admin_delete', {
            p_tenant_id: tenantId, p_post_id: postId,
        }),
        adminPublish: async (tenantId, postId, status) => readIdOrNull('content_admin_publish', {
            p_tenant_id: tenantId, p_post_id: postId, p_status: status,
        }),
        adminTerms: async (tenantId, taxonomy) =>
            (await rows('content_term_list', {
                p_tenant_id: tenantId, p_taxonomy: taxonomy,
            })).map(toTermItem),
    }
}
