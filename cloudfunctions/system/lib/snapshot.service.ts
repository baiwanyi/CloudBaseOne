/**
 * 运维快照服务：创建（导出→加密→上传→标记 READY）、列表、详情、删除与每日快照任务。
 * 复用约定：经 ops-rpc 调用快照 RPC，加密委托 snapshot-cipher，对象存取委托 snapshot-storage；默认租户固定为 DEFAULT_TENANT_ID。
 * 关键约束：加密密钥缺失或过短拒绝创建（503）；生成失败标记 FAILED 并输出 info 摘要；删除先更新元数据再删云对象。
 */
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
import { getConfig } from './config'
import { createSystemOpsRpc, type SystemOpsRpc } from './ops-rpc'
import { SystemRequestError } from './response'
import { encryptSnapshot, SNAPSHOT_SECRET_MIN_LENGTH } from './snapshot-cipher'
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
    readonly tenantId: number
}

export function createSnapshotDeps(): SnapshotDeps {
    const config = getConfig()
    return {
        rpc: createSystemOpsRpc(config),
        storage: createSnapshotStorage(config),
        snapshotKey: config.snapshotKey,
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
