/**
 * 静态站点 RPC 端口：把站点域的 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，与 content/product 同构；写入错误转 ContentRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；写函数返回 {ok,data|code,message} 并在此统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import type { ContentFunctionConfig } from '../config'
import { ContentRequestError } from '../response'

export interface BuildPageRow {
    readonly path: string
    readonly objectKey: string
    readonly sizeBytes: number
    readonly checksum: string
    readonly source: string
    readonly contentId: number | null
}

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    CONFLICT: 409,
    VALIDATION: 400,
    SITE_BUILD_IN_PROGRESS: 409,
}

/** 把 GATEWAY RDB 返回归一为语义值：空对象 {} 与单元素数组还原为行或 null（SQL NULL 压缩） */
function nullResult(value: unknown): unknown {
    if (value === null || value === undefined) return null
    const first = Array.isArray(value) ? value[0] : value
    if (first === null || first === undefined) return null
    if (isRecord(first) && Object.keys(first).length === 0) return null
    return first
}

/** 解包 RDB 列表结果：GATEWAY 可能返回裸数组或行数组包裹 [[...]]，空对象 {} 归一为空列表 */
export function parseRpcList(value: unknown): unknown[] {
    if (!Array.isArray(value)) return []
    if (value.length === 1 && Array.isArray(value[0])) return value[0]
    return value
}

/** 解包 RPC 写结果：ok 为真返回 data，否则抛业务错误 */
function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') {
        throw new Error('RPC 写入返回结构异常')
    }
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new ContentRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value.data as TData
}

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现；租户与站点一一对应，接口不再携带 siteId */
export interface SiteRpc {
    siteGet(tenantId: number): Promise<unknown | null>
    siteUpsert(tenantId: number, payload: Record<string, unknown>, operator: string): Promise<{ id: number }>
    templateList(tenantId: number): Promise<unknown[]>
    templateGet(tenantId: number, templateId: number): Promise<unknown | null>
    templateUpsert(
        tenantId: number,
        payload: Record<string, unknown>,
        operator: string,
    ): Promise<{ id: number; publishedPrefix?: string }>
    templateDelete(
        tenantId: number,
        templateId: number,
    ): Promise<{ id: number; publishedPrefix: string | null; publishedFiles: string[] }>
    contentList(tenantId: number): Promise<unknown[]>
    contentGet(tenantId: number, publicId: string): Promise<unknown | null>
    contentCandidates(tenantId: number): Promise<unknown[]>
    contentUpsert(tenantId: number, payload: Record<string, unknown>, operator: string): Promise<{ id: number }>
    contentDelete(
        tenantId: number,
        publicId: string,
    ): Promise<{ id: number; path: string | null; objectKey: string | null; renderedFiles: string[] }>
    publishedPosts(tenantId: number, postType: string | null, limit: number): Promise<unknown[]>
    buildCreate(
        tenantId: number,
        templateId: number | null,
        settingsSnapshot: Record<string, unknown>,
        snapshotPrefix: string,
        previewPrefix: string | null,
        source: string,
        sourceBuildId: number | null,
        operator: string,
    ): Promise<{ id: number; snapshotPrefix: string; previewPrefix: string | null }>
    buildGet(tenantId: number, buildId: number): Promise<unknown | null>
    buildList(tenantId: number, limit: number): Promise<unknown[]>
    buildUpdate(tenantId: number, buildId: number, payload: Record<string, unknown>): Promise<{ id: number }>
    buildPagesReplace(tenantId: number, buildId: number, pages: readonly BuildPageRow[]): Promise<{ count: number }>
    buildPagesList(tenantId: number, buildId: number): Promise<unknown[]>
    protectedTemplateFiles(tenantId: number): Promise<string[]>
    pendingUnpublishCount(tenantId: number): Promise<number>
    configGet(tenantId: number, key: string): Promise<unknown | null>
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: ContentFunctionConfig): SiteRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.apiKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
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
    const readList = async <T>(fn: string, args: Record<string, unknown>): Promise<T[]> => {
        return parseRpcList(await call(fn, args)) as T[]
    }
    const readNullable = async <T>(fn: string, args: Record<string, unknown>): Promise<T | null> => {
        return nullResult(await call(fn, args)) as T | null
    }
    const write = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> =>
        expectWrite<TData>(await call(fn, args))

    return {
        siteGet: (tenantId) => readNullable('site_get', { p_tenant_id: tenantId }),
        siteUpsert: (tenantId, payload, operator) =>
            write('site_upsert', { p_tenant_id: tenantId, p_payload: payload, p_operator: operator }),
        templateList: (tenantId) => readList('site_template_list', { p_tenant_id: tenantId }),
        templateGet: (tenantId, templateId) =>
            readNullable('site_template_get', { p_tenant_id: tenantId, p_template_id: templateId }),
        templateUpsert: (tenantId, payload, operator) =>
            write('site_template_upsert', { p_tenant_id: tenantId, p_payload: payload, p_operator: operator }),
        templateDelete: (tenantId, templateId) =>
            write('site_template_delete', { p_tenant_id: tenantId, p_template_id: templateId }),
        contentList: (tenantId) => readList('site_content_list', { p_tenant_id: tenantId }),
        contentGet: (tenantId, publicId) =>
            readNullable('site_content_get', { p_tenant_id: tenantId, p_public_id: publicId }),
        contentCandidates: (tenantId) => readList('site_content_candidates', { p_tenant_id: tenantId }),
        contentUpsert: (tenantId, payload, operator) =>
            write('site_content_upsert', { p_tenant_id: tenantId, p_payload: payload, p_operator: operator }),
        contentDelete: (tenantId, publicId) =>
            write('site_content_delete', { p_tenant_id: tenantId, p_public_id: publicId }),
        publishedPosts: (tenantId, postType, limit) =>
            readList('site_published_posts', {
                p_tenant_id: tenantId,
                p_post_type: postType,
                p_limit: limit,
            }),
        buildCreate: (
            tenantId,
            templateId,
            settingsSnapshot,
            snapshotPrefix,
            previewPrefix,
            source,
            sourceBuildId,
            operator,
        ) =>
            write('site_build_create', {
                p_tenant_id: tenantId,
                p_template_id: templateId,
                p_settings_snapshot: settingsSnapshot,
                p_snapshot_prefix: snapshotPrefix,
                p_preview_prefix: previewPrefix,
                p_source: source,
                p_source_build_id: sourceBuildId,
                p_operator: operator,
            }),
        buildGet: (tenantId, buildId) => readNullable('site_build_get', { p_tenant_id: tenantId, p_build_id: buildId }),
        buildList: (tenantId, limit) =>
            readList('site_build_list', { p_tenant_id: tenantId, p_limit: limit }),
        buildUpdate: (tenantId, buildId, payload) =>
            write('site_build_update', { p_tenant_id: tenantId, p_build_id: buildId, p_payload: payload }),
        buildPagesReplace: (tenantId, buildId, pages) =>
            write('site_build_pages_replace', { p_tenant_id: tenantId, p_build_id: buildId, p_pages: pages }),
        buildPagesList: (tenantId, buildId) =>
            readList('site_build_pages_list', { p_tenant_id: tenantId, p_build_id: buildId }),
        protectedTemplateFiles: (tenantId) =>
            readList('site_protected_template_files', { p_tenant_id: tenantId }),
        pendingUnpublishCount: async (tenantId) => {
            // GATEWAY 可能把标量 0 压缩为空对象、把计数序列化为数字字符串；空结果按 0 处理
            const value = nullResult(await call('site_pending_unpublish_count', { p_tenant_id: tenantId }))
            if (typeof value === 'number' && Number.isFinite(value)) return value
            if (typeof value === 'string' && value.trim() !== '') {
                const parsed = Number(value)
                if (Number.isFinite(parsed)) return parsed
            }
            return 0
        },
        configGet: (tenantId, key) => readNullable('config_get', { p_tenant_id: tenantId, p_key: key }),
    }
}
