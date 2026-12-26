/**
 * 运维快照测试：覆盖加密往返、创建与失败补偿、列表详情删除、每日快照，以及 SQL/路由静态约束。
 * 复用约定：注入内存 SystemOpsRpc 与记录型 SnapshotStorage 桩，不连接数据库与云存储。
 * 关键约束：密钥缺失拒绝创建；生成失败标记 FAILED；删除先删元数据再删对象；导出 RPC 仅含白名单表并掩码。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DataSnapshotDto } from '@packages/contracts'
import type { SystemOpsRpc } from '../cloudfunctions/system/lib/ops-rpc'
import type { SnapshotStorage } from '../cloudfunctions/system/lib/snapshot-storage'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { decryptSnapshot, encryptSnapshot } from '../cloudfunctions/system/lib/snapshot-cipher'
import {
    createSnapshot,
    deleteSnapshot,
    listSnapshots,
    parseSnapshotCreateBody,
    parseSnapshotListQuery,
    readSnapshot,
    runDailySnapshot,
    type SnapshotDeps,
} from '../cloudfunctions/system/lib/snapshot.service'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const SECRET = 'snapshot-secret-key-0123456789'

const SNAPSHOT: DataSnapshotDto = {
    id: 7,
    type: 'MANUAL',
    name: '发版前备份',
    description: null,
    storageKey: 'snapshots/1/7.json.enc',
    fileSizeBytes: 120,
    status: 'READY',
    expiredAt: '2027-01-25T00:00:00Z',
    createdAt: '2026-12-26T00:00:00Z',
    createdBy: 'u1',
}

function makeRequest(query: Record<string, string>): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'GET',
        rawPath: '/snapshots',
        path: '/snapshots',
        headers: {},
        query,
        rawBody: '',
        bodyBytes: 0,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

interface RpcCalls {
    readonly creates: unknown[]
    readonly marks: unknown[]
    readonly lists: unknown[]
    readonly deletes: number[]
}

function createRpc(overrides: Partial<SystemOpsRpc> = {}): { rpc: SystemOpsRpc; calls: RpcCalls } {
    const creates: unknown[] = []
    const marks: unknown[] = []
    const lists: unknown[] = []
    const deletes: number[] = []
    const rpc: SystemOpsRpc = {
        operationLogList: async () => ({ total: 0, page: 1, pageSize: 20, items: [] }),
        operationLogGet: async () => null,
        logExportAuditCreate: async () => undefined,
        snapshotCreate: async (_tenantId, payload) => {
            creates.push(payload)
            return { ...SNAPSHOT, status: 'CREATING', storageKey: null, fileSizeBytes: 0, name: payload.name }
        },
        snapshotMark: async (_tenantId, id, status, storageKey, fileSizeBytes) => {
            marks.push({ id, status, storageKey, fileSizeBytes })
            return { ...SNAPSHOT, id, status, storageKey, fileSizeBytes }
        },
        snapshotList: async (_tenantId, query) => {
            lists.push(query)
            return { total: 1, page: query.page, pageSize: query.pageSize, items: [SNAPSHOT] }
        },
        snapshotGet: async () => SNAPSHOT,
        snapshotDelete: async (_tenantId, id) => {
            deletes.push(id)
            return { storageKey: SNAPSHOT.storageKey, alreadyDeleted: false }
        },
        snapshotExport: async (tenantId) => ({
            tenantId,
            generatedAt: '2026-12-26T00:00:00Z',
            tables: { products: [{ id: 1, title: '样例商品' }], operation_log: [] },
        }),
        ...overrides,
    }
    return { rpc, calls: { creates, marks, lists, deletes } }
}

interface TestDeps {
    readonly deps: SnapshotDeps
    readonly calls: RpcCalls
    readonly uploads: { tenantId: number; key: string; body: Uint8Array }[]
    readonly removals: { tenantId: number; key: string }[]
}

function createTestDeps(
    rpcOverrides: Partial<SystemOpsRpc> = {},
    storageOverrides: Partial<SnapshotStorage> = {},
    snapshotKey: string | null = SECRET,
): TestDeps {
    const { rpc, calls } = createRpc(rpcOverrides)
    const uploads: { tenantId: number; key: string; body: Uint8Array }[] = []
    const removals: { tenantId: number; key: string }[] = []
    const storage: SnapshotStorage = {
        upload: async (tenantId, key, body) => {
            uploads.push({ tenantId, key, body })
        },
        remove: async (tenantId, key) => {
            removals.push({ tenantId, key })
        },
        ...storageOverrides,
    }
    return { deps: { rpc, storage, snapshotKey, tenantId: 1 }, calls, uploads, removals }
}

describe('快照文件加密', () => {
    it('加密后可用同一密钥解密还原，错误密钥或密钥不匹配解密失败且密文含随机 IV', () => {
        const plain = JSON.stringify({ tenantId: 1, tables: { system_config: [{ key: 'a' }] } })
        const first = encryptSnapshot(plain, SECRET)
        const second = encryptSnapshot(plain, SECRET)
        expect(first).not.toEqual(second)
        expect(decryptSnapshot(first, SECRET)).toBe(plain)
        expect(() => decryptSnapshot(first, 'another-secret-key-0123456789')).toThrow()
        expect(() => decryptSnapshot(new Uint8Array([1, 2, 3]), SECRET)).toThrow()
    })
})

describe('快照请求解析', () => {
    it('列表查询默认分页并支持类型与状态筛选，非法值返回 400', () => {
        expect(parseSnapshotListQuery(makeRequest({}))).toEqual({ page: 1, pageSize: 20 })
        expect(parseSnapshotListQuery(makeRequest({ type: 'DAILY', status: 'READY', page: '2', pageSize: '50' }))).toEqual({
            type: 'DAILY',
            status: 'READY',
            page: 2,
            pageSize: 50,
        })
        expect(() => parseSnapshotListQuery(makeRequest({ status: 'BROKEN' }))).toThrow()
        expect(() => parseSnapshotListQuery(makeRequest({ pageSize: '101' }))).toThrow()
    })

    it('创建体要求合法 JSON 与名称，合法描述自动裁剪', () => {
        expect(() => parseSnapshotCreateBody({ rawBody: 'not-json' })).toThrow()
        expect(() => parseSnapshotCreateBody({ rawBody: JSON.stringify({ name: '   ' }) })).toThrow()
        expect(() => parseSnapshotCreateBody({ rawBody: JSON.stringify({ name: 'a'.repeat(65) }) })).toThrow()
        expect(() =>
            parseSnapshotCreateBody({ rawBody: JSON.stringify({ name: ' x ', description: 'd'.repeat(201) }) }),
        ).toThrow()
        expect(parseSnapshotCreateBody({ rawBody: JSON.stringify({ name: ' 发版前备份 ' }) })).toEqual({
            name: '发版前备份',
            description: null,
        })
        expect(parseSnapshotCreateBody({ rawBody: JSON.stringify({ name: 'n', description: ' 说明 ' }) })).toEqual({
            name: 'n',
            description: '说明',
        })
    })
})

describe('快照创建与删除流程', () => {
    it('创建成功后导出数据加密上传并按对象键标记 READY', async () => {
        const test = createTestDeps()
        const result = await createSnapshot({ name: '发版前备份', description: null }, 'u1', test.deps)
        expect(test.calls.creates).toEqual([
            { type: 'MANUAL', name: '发版前备份', description: null, createdBy: 'u1' },
        ])
        expect(test.uploads).toHaveLength(1)
        expect(test.uploads[0]?.key).toBe('snapshots/1/7.json.enc')
        const payload = JSON.parse(decryptSnapshot(test.uploads[0]?.body ?? new Uint8Array(), SECRET)) as {
            tenantId: number
            tables: Record<string, unknown>
        }
        expect(payload.tenantId).toBe(1)
        expect(payload.tables['products']).toEqual([{ id: 1, title: '样例商品' }])
        expect(test.calls.marks).toEqual([
            { id: 7, status: 'READY', storageKey: 'snapshots/1/7.json.enc', fileSizeBytes: test.uploads[0]?.body.length },
        ])
        expect(result.status).toBe('READY')
    })

    it('密钥缺失或过短返回 503 且不创建快照记录', async () => {
        for (const key of [null, 'short']) {
            const test = createTestDeps({}, {}, key)
            await expect(createSnapshot({ name: 'n', description: null }, 'u1', test.deps)).rejects.toMatchObject({
                status: 503,
                code: 'SNAPSHOT_KEY_UNAVAILABLE',
            })
            expect(test.calls.creates).toHaveLength(0)
        }
    })

    it('导出或上传失败时标记 FAILED 并返回 502', async () => {
        const test = createTestDeps({
            snapshotExport: async () => {
                throw new Error('导出超时')
            },
        })
        await expect(createSnapshot({ name: 'n', description: null }, 'u1', test.deps)).rejects.toMatchObject({
            status: 502,
            code: 'SNAPSHOT_FAILED',
        })
        expect(test.calls.marks).toEqual([{ id: 7, status: 'FAILED', storageKey: null, fileSizeBytes: 0 }])
        expect(test.uploads).toHaveLength(0)
    })

    it('列表透传查询，详情校验 ID 并在缺失时返回 404，删除对象失败返回 503', async () => {
        const test = createTestDeps()
        const listed = await listSnapshots({ type: 'DAILY', page: 2, pageSize: 10 }, test.deps)
        expect(test.calls.lists).toEqual([{ type: 'DAILY', page: 2, pageSize: 10 }])
        expect(listed.total).toBe(1)
        await expect(readSnapshot('abc', test.deps)).rejects.toMatchObject({ status: 400 })
        await expect(readSnapshot('7', test.deps)).resolves.toEqual(SNAPSHOT)
        const missing = createTestDeps({ snapshotGet: async () => null })
        await expect(readSnapshot('7', missing.deps)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })

        const deleted = await deleteSnapshot('7', test.deps)
        expect(deleted).toEqual({ deleted: true, alreadyDeleted: false })
        expect(test.removals).toEqual([{ tenantId: 1, key: 'snapshots/1/7.json.enc' }])

        const already = createTestDeps({
            snapshotDelete: async () => ({ storageKey: 'snapshots/1/7.json.enc', alreadyDeleted: true }),
        })
        await expect(deleteSnapshot('7', already.deps)).resolves.toEqual({ deleted: true, alreadyDeleted: true })
        expect(already.removals).toHaveLength(0)

        const failedRemove = createTestDeps(
            {},
            {
                remove: async () => {
                    throw new Error('存储不可用')
                },
            },
        )
        await expect(deleteSnapshot('7', failedRemove.deps)).rejects.toMatchObject({
            status: 503,
            code: 'STORAGE_UNAVAILABLE',
        })
    })

    it('每日快照：当日无 DAILY 记录时创建，已有记录则跳过，密钥缺失返回失败', async () => {
        const emptyList = async (_tenantId: number, query: { page: number; pageSize: number }) => ({
            total: 0,
            page: query.page,
            pageSize: query.pageSize,
            items: [],
        })
        const test = createTestDeps({ snapshotList: emptyList })
        await expect(runDailySnapshot(test.deps)).resolves.toEqual({ created: 1, failed: 0, skipped: false })
        expect(test.calls.creates).toHaveLength(1)
        expect(test.calls.creates[0]).toMatchObject({ type: 'DAILY', createdBy: 'system' })
        const name = (test.calls.creates[0] as { name: string }).name
        expect(name).toMatch(/^每日快照 \d{4}-\d{2}-\d{2}$/u)

        const today = new Date().toISOString().slice(0, 10)
        const existing = createTestDeps({
            snapshotList: async (_tenantId, query) => ({
                total: 1,
                page: query.page,
                pageSize: query.pageSize,
                items: [{ ...SNAPSHOT, type: 'DAILY', createdAt: `${today}T01:00:00Z` }],
            }),
        })
        await expect(runDailySnapshot(existing.deps)).resolves.toEqual({ created: 0, failed: 0, skipped: true })
        expect(existing.calls.creates).toHaveLength(0)

        const noKey = createTestDeps({ snapshotList: emptyList }, {}, null)
        await expect(runDailySnapshot(noKey.deps)).resolves.toEqual({ created: 0, failed: 1, skipped: false })
        expect(noKey.calls.creates).toHaveLength(0)
    })
})

describe('运维快照 SQL 与路由静态约束', () => {
    it('0034 与 0084 逐字同步，仅导出白名单表并按租户过滤与掩码', () => {
        const sql = read('packages/database/schema/0034_ops_snapshot_export.sql')
        expect(sql).toBe(read('packages/database/migrations/0084_ops_snapshot_export.sql'))
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.ops_snapshot_export(p_tenant_id bigint)')
        expect(sql).toContain('WHERE t.tenant_id = $1')
        expect(sql).toContain('public._ops_mask_jsonb(to_jsonb(t))')
        expect(sql).toContain('SECURITY DEFINER')
        for (const sensitive of [
            "'tenant_user'",
            "'store_user'",
            "'tenant_payment_config'",
            "'operation_log'",
            "'log_export_audit'",
            "'options'",
            "'data_snapshot'",
        ]) {
            expect(sql).not.toContain(sensitive)
        }
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.ops_snapshot_export(bigint) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.ops_snapshot_export(bigint) TO service_role;')
    })

    it('system 路由注册快照端点与内部每日快照端点，前端路由与菜单同步', () => {
        const routes = read('cloudfunctions/system/routes.ts')
        expect(routes).toContain("path: '/snapshots'")
        expect(routes).toContain("path: '/snapshots/:id'")
        expect(routes).toContain("path: '/internal/snapshots/daily'")
        expect(routes).toContain('PermissionCode.SNAPSHOT_MANAGE')
        expect(routes).toContain('createOpsInternalGuard')
        const routePath = read('cloudfunctions/system/route-path.ts')
        expect(routePath).toContain("'/snapshots'")
        expect(routePath).toContain("'/internal'")
        const router = read('apps/src/register/router.ts')
        expect(router).toContain("path: '/snapshots'")
        expect(router).toContain('PermissionCode.SNAPSHOT_MANAGE')
        const seed = read('packages/database/seeds/0002_menu_seed.sql')
        expect(seed).toContain("'/snapshots', '数据快照'")
        expect(seed).toContain("('/snapshots', 'permission', 'snapshot:manage')")
    })
})
