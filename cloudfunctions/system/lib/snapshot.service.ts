/**
 * 运维快照服务：创建、列表、详情、删除、每日快照与 P1 隔离恢复。
 * 复用约定：经 ops-rpc 调用快照 RPC，加解密委托 snapshot-cipher，对象存取委托 snapshot-storage；默认租户固定为 DEFAULT_TENANT_ID。
 * 关键约束：加密密钥或恢复令牌缺失拒绝操作；恢复需双重确认并跳过掩码字段；失败输出 info 摘要，删除先更新元数据再删云对象。
 */
import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import type {
    DataSnapshotDto,
    SnapshotDailyResult,
    SnapshotDeleteResult,
    SnapshotListResult,
    SnapshotStatus,
    SnapshotType,
} from '@packages/contracts'
import { isSecretValid } from '@packages/fn'
import { getConfig } from './config'
import { createSystemOpsRpc, type SystemOpsRpc } from './ops-rpc'
import { SystemRequestError } from './response'
import { decryptSnapshot, encryptSnapshot, SNAPSHOT_SECRET_MIN_LENGTH } from './snapshot-cipher'
import { buildSnapshotObjectKey, createSnapshotStorage, type SnapshotStorage } from './snapshot-storage'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'

export const SNAPSHOT_LIMITS = {
    maxPageSize: 100,
    defaultPageSize: 20,
    nameMaxLength: 64,
    descriptionMaxLength: 200,
} as const

export interface SnapshotListQuery {
    readonly type?: SnapshotType
    readonly status?: SnapshotStatus
    readonly page: number
    readonly pageSize: number
}

export interface SnapshotDeps {
    readonly rpc: SystemOpsRpc
    readonly storage: SnapshotStorage
    readonly snapshotKey: string | null
    readonly restoreToken: string | null
    readonly tenantId: number
}

export function createSnapshotDeps(): SnapshotDeps {
    const config = getConfig()
    return {
        rpc: createSystemOpsRpc(config),
        storage: createSnapshotStorage(config),
        snapshotKey: config.snapshotKey,
        restoreToken: config.restoreToken,
        tenantId: DEFAULT_TENANT_ID,
    }
}

const listQuerySchema = z.object({
    type: z.enum(['MANUAL', 'DAILY']).optional(),
    status: z.enum(['CREATING', 'READY', 'FAILED', 'DELETED']).optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce.number().int().min(1).max(SNAPSHOT_LIMITS.maxPageSize).default(SNAPSHOT_LIMITS.defaultPageSize),
})

const createBodySchema = z.object({
    name: z.string().trim().min(1).max(SNAPSHOT_LIMITS.nameMaxLength),
    description: z.string().trim().max(SNAPSHOT_LIMITS.descriptionMaxLength).optional(),
})

const restoreBodySchema = z.object({
    confirmation: z.literal('RESTORE'),
    confirmToken: z.string().min(SNAPSHOT_SECRET_MIN_LENGTH).max(256),
    allowedTables: z.array(z.string().trim().regex(/^[a-z][a-z0-9_]{1,63}$/u)).min(1).max(50),
})

export interface SnapshotRestoreBody {
    readonly confirmation: 'RESTORE'
    readonly confirmToken: string
    readonly allowedTables: readonly string[]
}

export interface SnapshotRestoreResult {
    readonly snapshotId: number
    readonly restoredRows: number
    readonly skippedMaskedFields: number
    readonly tables: Record<string, number>
}

const RESTORE_MAX_ROWS = 100000

export function parseSnapshotListQuery(request: CloudFunctionRequest): SnapshotListQuery {
    const parsed = listQuerySchema.safeParse(request.query)
    if (!parsed.success) throw new SystemRequestError(400, 'PARAMS_INVALID', '查询参数不合法')
    const data = parsed.data
    return {
        ...(data.type === undefined ? {} : { type: data.type }),
        ...(data.status === undefined ? {} : { status: data.status }),
        page: data.page,
        pageSize: data.pageSize,
    }
}

export interface SnapshotCreateBody {
    readonly name: string
    readonly description: string | null
}

export function parseSnapshotCreateBody(request: { readonly rawBody: string }): SnapshotCreateBody {
    let raw: unknown
    try {
        raw = JSON.parse(request.rawBody)
    } catch {
        throw new SystemRequestError(400, 'PARAMS_INVALID', '请求体不是合法 JSON')
    }
    const parsed = createBodySchema.safeParse(raw)
    if (!parsed.success) {
        const field = String(parsed.error.issues[0]?.path[0] ?? '')
        throw new SystemRequestError(
            400,
            'PARAMS_INVALID',
            field === 'description' ? '快照描述不能超过 200 字符' : '快照名称不能为空且不超过 64 字符',
        )
    }
    const description = parsed.data.description ?? ''
    return {
        name: parsed.data.name,
        description: description.length === 0 ? null : description,
    }
}

function requireSnapshotKey(key: string | null): string {
    if (key === null || key.length < SNAPSHOT_SECRET_MIN_LENGTH) {
        throw new SystemRequestError(503, 'SNAPSHOT_KEY_UNAVAILABLE', '快照加密密钥未配置，无法创建快照')
    }
    return key
}

function parseSnapshotId(value: string): number {
    const id = /^\d+$/u.test(value) ? Number(value) : 0
    if (!Number.isSafeInteger(id) || id <= 0) throw new SystemRequestError(400, 'PARAMS_INVALID', '快照 ID 不合法')
    return id
}

function summarize(error: unknown): string {
    const message = error instanceof Error ? error.message : '未知异常'
    return message.length > 200 ? message.slice(0, 200) : message
}

export async function createSnapshot(
    input: SnapshotCreateBody,
    operator: string,
    deps: SnapshotDeps = createSnapshotDeps(),
    type: SnapshotType = 'MANUAL',
): Promise<DataSnapshotDto> {
    const key = requireSnapshotKey(deps.snapshotKey)
    const created = await deps.rpc.snapshotCreate(deps.tenantId, {
        type,
        name: input.name,
        description: input.description,
        createdBy: operator,
    })
    try {
        const exported = await deps.rpc.snapshotExport(deps.tenantId)
        const encrypted = encryptSnapshot(JSON.stringify(exported), key)
        const storageKey = buildSnapshotObjectKey(deps.tenantId, created.id)
        await deps.storage.upload(deps.tenantId, storageKey, encrypted)
        return await deps.rpc.snapshotMark(deps.tenantId, created.id, 'READY', storageKey, encrypted.byteLength)
    } catch (error) {
        console.info(
            JSON.stringify({
                '[system][快照创建]': '快照生成失败，标记 FAILED',
                snapshotId: created.id,
                reason: summarize(error),
            }),
        )
        try {
            await deps.rpc.snapshotMark(deps.tenantId, created.id, 'FAILED', null, 0)
        } catch (markError) {
            console.info(
                JSON.stringify({
                    '[system][快照创建]': '标记 FAILED 失败',
                    snapshotId: created.id,
                    reason: summarize(markError),
                }),
            )
        }
        throw new SystemRequestError(502, 'SNAPSHOT_FAILED', '快照创建失败，请稍后重试')
    }
}

export async function listSnapshots(
    query: SnapshotListQuery,
    deps: SnapshotDeps = createSnapshotDeps(),
): Promise<SnapshotListResult> {
    const result = await deps.rpc.snapshotList(deps.tenantId, query)
    return { list: result.items, total: result.total, page: result.page, pageSize: result.pageSize }
}

export async function readSnapshot(id: string, deps: SnapshotDeps = createSnapshotDeps()): Promise<DataSnapshotDto> {
    const snapshot = await deps.rpc.snapshotGet(deps.tenantId, parseSnapshotId(id))
    if (snapshot === null) throw new SystemRequestError(404, 'NOT_FOUND', '快照不存在')
    return snapshot
}

export async function deleteSnapshot(
    id: string,
    deps: SnapshotDeps = createSnapshotDeps(),
): Promise<SnapshotDeleteResult> {
    const snapshotId = parseSnapshotId(id)
    const result = await deps.rpc.snapshotDelete(deps.tenantId, snapshotId)
    if (result.storageKey !== null && !result.alreadyDeleted) {
        try {
            await deps.storage.remove(deps.tenantId, result.storageKey)
        } catch (error) {
            console.info(
                JSON.stringify({
                    '[system][快照删除]': '删除快照对象失败',
                    snapshotId,
                    reason: summarize(error),
                }),
            )
            throw new SystemRequestError(503, 'STORAGE_UNAVAILABLE', '快照对象删除失败，请稍后重试')
        }
    }
    return { deleted: true, alreadyDeleted: result.alreadyDeleted }
}

export async function runDailySnapshot(deps: SnapshotDeps = createSnapshotDeps()): Promise<SnapshotDailyResult> {
    const now = new Date()
    const month = String(now.getUTCMonth() + 1).padStart(2, '0')
    const day = String(now.getUTCDate()).padStart(2, '0')
    const dateText = `${now.getUTCFullYear()}-${month}-${day}`
    try {
        const existing = await deps.rpc.snapshotList(deps.tenantId, { type: 'DAILY', page: 1, pageSize: 1 })
        const latest = existing.items[0]
        if (latest !== undefined && latest.createdAt.startsWith(dateText)) {
            return { created: 0, failed: 0, skipped: true }
        }
    } catch (error) {
        console.info(JSON.stringify({ '[system][每日快照]': '检查当日快照失败', reason: summarize(error) }))
        return { created: 0, failed: 1, skipped: false }
    }
    try {
        await createSnapshot({ name: `每日快照 ${dateText}`, description: null }, 'system', deps, 'DAILY')
        return { created: 1, failed: 0, skipped: false }
    } catch (error) {
        console.info(JSON.stringify({ '[system][每日快照]': '每日快照创建失败', reason: summarize(error) }))
        return { created: 0, failed: 1, skipped: false }
    }
}

export function parseSnapshotRestoreBody(request: { readonly rawBody: string }): SnapshotRestoreBody {
    let raw: unknown
    try {
        raw = JSON.parse(request.rawBody)
    } catch {
        throw new SystemRequestError(400, 'PARAMS_INVALID', '请求体不是合法 JSON')
    }
    const parsed = restoreBodySchema.safeParse(raw)
    if (!parsed.success) {
        throw new SystemRequestError(400, 'PARAMS_INVALID', '恢复需显式确认、确认令牌与表白名单')
    }
    return parsed.data
}

function requireRestoreToken(token: string | null): string {
    if (token === null || token.length < SNAPSHOT_SECRET_MIN_LENGTH) {
        throw new SystemRequestError(503, 'SNAPSHOT_KEY_UNAVAILABLE', '快照恢复令牌未配置，无法执行恢复')
    }
    return token
}

/** 下载并解密 READY 快照，校验租户与表白名单后按白名单导入并写审计 */
export async function restoreSnapshot(
    id: string,
    input: SnapshotRestoreBody,
    operator: string,
    deps: SnapshotDeps = createSnapshotDeps(),
): Promise<SnapshotRestoreResult> {
    const token = requireRestoreToken(deps.restoreToken)
    if (!isSecretValid(input.confirmToken, token, timingSafeEqual)) {
        throw new SystemRequestError(403, 'RESTORE_CONFIRM_INVALID', '恢复确认令牌校验失败')
    }
    const snapshot = await readSnapshot(id, deps)
    if (snapshot.status !== 'READY' || snapshot.storageKey === null) {
        throw new SystemRequestError(409, 'SNAPSHOT_NOT_READY', '仅 READY 状态快照可恢复')
    }
    const key = deps.snapshotKey
    if (key === null || key.length < SNAPSHOT_SECRET_MIN_LENGTH) {
        throw new SystemRequestError(503, 'SNAPSHOT_KEY_UNAVAILABLE', '快照加密密钥未配置，无法恢复快照')
    }
    let cipher: Uint8Array
    try {
        cipher = await deps.storage.download(deps.tenantId, snapshot.storageKey)
    } catch (error) {
        console.info(JSON.stringify({ '[system][快照恢复]': '下载快照对象失败', snapshotId: snapshot.id, reason: summarize(error) }))
        throw new SystemRequestError(503, 'STORAGE_UNAVAILABLE', '快照对象下载失败，请稍后重试')
    }
    let payload: unknown
    try {
        payload = JSON.parse(decryptSnapshot(cipher, key))
    } catch (error) {
        console.info(JSON.stringify({ '[system][快照恢复]': '快照解密或解析失败', snapshotId: snapshot.id, reason: summarize(error) }))
        throw new SystemRequestError(422, 'SNAPSHOT_INVALID', '快照内容校验失败或加密密钥不匹配')
    }
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
        throw new SystemRequestError(422, 'SNAPSHOT_INVALID', '快照内容结构异常')
    }
    const record = payload as Record<string, unknown>
    const tables = record['tables']
    if (
        record['tenantId'] !== deps.tenantId
        || typeof record['generatedAt'] !== 'string'
        || typeof tables !== 'object'
        || tables === null
        || Array.isArray(tables)
    ) {
        throw new SystemRequestError(422, 'SNAPSHOT_INVALID', '快照结构与租户不匹配')
    }
    const tableMap = tables as Record<string, unknown>
    let rowCount = 0
    for (const table of input.allowedTables) {
        const rows = tableMap[table]
        if (!Array.isArray(rows)) throw new SystemRequestError(400, 'PARAMS_INVALID', `快照缺少表 ${table}`)
        rowCount += rows.length
    }
    if (rowCount > RESTORE_MAX_ROWS) {
        throw new SystemRequestError(422, 'SNAPSHOT_TOO_LARGE', '恢复行数超过上限')
    }
    try {
        const result = await deps.rpc.snapshotRestore(
            deps.tenantId,
            snapshot.id,
            record,
            input.allowedTables,
            operator,
        )
        const tableCounts = result['tables']
        return {
            snapshotId: snapshot.id,
            restoredRows: typeof result['restoredRows'] === 'number' ? result['restoredRows'] : 0,
            skippedMaskedFields: typeof result['skippedMaskedFields'] === 'number' ? result['skippedMaskedFields'] : 0,
            tables: typeof tableCounts === 'object' && tableCounts !== null && !Array.isArray(tableCounts)
                ? tableCounts as Record<string, number>
                : {},
        }
    } catch (error) {
        console.info(JSON.stringify({ '[system][快照恢复]': '恢复导入失败', snapshotId: snapshot.id, reason: summarize(error) }))
        throw new SystemRequestError(502, 'SNAPSHOT_RESTORE_FAILED', '快照恢复失败，请查看恢复审计记录')
    }
}
