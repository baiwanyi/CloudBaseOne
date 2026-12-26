/**
 * 快照恢复（P1）测试：校验 SQL 同步、双重确认、加解密校验与白名单导入编排。
 * 复用约定：内存 RPC 与存储桩驱动，不连接数据库或云存储；加密复用 snapshot-cipher。
 * 关键约束：仅 READY 快照可恢复，确认令牌常量时间比对，掩码字段不写回，失败写审计并归一错误。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DataSnapshotDto } from '../packages/contracts'
import { encryptSnapshot } from '../cloudfunctions/system/lib/snapshot-cipher'
import {
    parseSnapshotRestoreBody,
    restoreSnapshot,
    type SnapshotDeps,
    type SnapshotRestoreBody,
} from '../cloudfunctions/system/lib/snapshot.service'
import { routes } from '../cloudfunctions/system/routes'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const KEY = '0123456789abcdef'
const TOKEN = 'restore-token-0123456789'
const PAYLOAD = {
    tenantId: 1,
    generatedAt: '2026-12-26T00:00:00Z',
    tables: { system_config: [{ id: 1, config_key: 'k1', config_value: 'v1', phone: '***' }] },
}
const SNAPSHOT: DataSnapshotDto = {
    id: 7,
    type: 'MANUAL',
    name: '恢复测试快照',
    description: null,
    storageKey: 'snapshots/1/7.json.enc',
    fileSizeBytes: 100,
    status: 'READY',
    expiredAt: null,
    createdAt: '2026-12-26T00:00:00Z',
    createdBy: 'u1',
}
const INPUT: SnapshotRestoreBody = {
    confirmation: 'RESTORE',
    confirmToken: TOKEN,
    allowedTables: ['system_config'],
}

function makeDeps(overrides: Partial<SnapshotDeps> = {}): SnapshotDeps {
    return {
        rpc: {
            snapshotGet: async () => SNAPSHOT,
            snapshotRestore: async () => ({
                restoredRows: 1,
                skippedMaskedFields: 1,
                tables: { system_config: 1 },
            }),
        },
        storage: {
            upload: async () => undefined,
            download: async () => encryptSnapshot(JSON.stringify(PAYLOAD), KEY),
            remove: async () => undefined,
        },
        snapshotKey: KEY,
        restoreToken: TOKEN,
        tenantId: 1,
        ...overrides,
    } as SnapshotDeps
}

describe('快照恢复（P1）数据与路由契约', () => {
    it('0084 与 0135 逐字同步，审计表 FORCE RLS 且 RPC 跳过掩码字段', () => {
        const sql = read('packages/database/schema/0084_snapshot_restore.sql')
        expect(sql).toBe(read('packages/database/migrations/0135_snapshot_restore.sql'))
        expect(sql).toContain('CREATE TABLE IF NOT EXISTS cbos.snapshot_restore')
        expect(sql).toContain('ALTER TABLE cbos.snapshot_restore FORCE ROW LEVEL SECURITY')
        expect(sql).toContain('CREATE POLICY tenant_isolation ON cbos.snapshot_restore')
        expect(sql).toContain('public.ops_snapshot_restore(bigint, bigint, jsonb, text[], text)')
        expect(sql).toContain('value <> \'"***"\'::jsonb')
        expect(sql).toContain('ON CONFLICT (id) DO UPDATE SET')
        expect(sql).toContain("'TABLE_NOT_ALLOWED'")
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.ops_snapshot_restore(bigint, bigint, jsonb, text[], text) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.ops_snapshot_restore(bigint, bigint, jsonb, text[], text) TO service_role;')
    })

    it('恢复端点已装配并叠加快照权限与导出限流守卫', () => {
        const route = routes.find((item) => item.path === '/snapshots/:id/restore')
        expect(route?.method).toBe('POST')
        expect(route?.guards?.length).toBe(2)
        expect(read('cloudfunctions/system/lib/constants.ts')).toContain("snapshotRestore: 'admin.snapshot.restore'")
        expect(read('cloudfunctions/system/function.config.ts')).toContain("'OPS_RESTORE_TOKEN'")
        expect(read('.env.example')).toContain('OPS_RESTORE_TOKEN=')
    })

    it('恢复请求需显式确认、至少 16 位令牌与合法表白名单', () => {
        const body = parseSnapshotRestoreBody({ rawBody: JSON.stringify(INPUT) })
        expect(body).toEqual(INPUT)
        expect(() => parseSnapshotRestoreBody({ rawBody: '{}' })).toThrow('恢复需显式确认')
        expect(() => parseSnapshotRestoreBody({
            rawBody: JSON.stringify({ ...INPUT, allowedTables: ['system_config', 'orders'] }),
        })).not.toThrow()
        expect(() => parseSnapshotRestoreBody({
            rawBody: JSON.stringify({ ...INPUT, allowedTables: [] }),
        })).toThrow('恢复需显式确认')
    })
})

describe('快照恢复编排', () => {
    it('校验令牌与快照后下载解密并调用白名单导入', async () => {
        const result = await restoreSnapshot('7', INPUT, 'u1', makeDeps())
        expect(result).toEqual({
            snapshotId: 7,
            restoredRows: 1,
            skippedMaskedFields: 1,
            tables: { system_config: 1 },
        })
    })

    it('令牌错误、未配置或快照非 READY 均被拒绝', async () => {
        await expect(
            restoreSnapshot('7', { ...INPUT, confirmToken: 'another-token-0123456789' }, 'u1', makeDeps()),
        ).rejects.toMatchObject({ status: 403, code: 'RESTORE_CONFIRM_INVALID' })
        await expect(
            restoreSnapshot('7', INPUT, 'u1', makeDeps({ restoreToken: null })),
        ).rejects.toMatchObject({ status: 503, code: 'SNAPSHOT_KEY_UNAVAILABLE' })
        await expect(
            restoreSnapshot('7', INPUT, 'u1', makeDeps({
                rpc: {
                    snapshotGet: async () => ({ ...SNAPSHOT, status: 'FAILED' }),
                    snapshotRestore: async () => ({}),
                },
            })),
        ).rejects.toMatchObject({ status: 409, code: 'SNAPSHOT_NOT_READY' })
    })

    it('解密失败或 RPC 导入失败归一为可观测业务错误', async () => {
        await expect(
            restoreSnapshot('7', INPUT, 'u1', makeDeps({
                storage: {
                    upload: async () => undefined,
                    download: async () => new Uint8Array([1, 2, 3, 4]),
                    remove: async () => undefined,
                },
            })),
        ).rejects.toMatchObject({ status: 422, code: 'SNAPSHOT_INVALID' })
        await expect(
            restoreSnapshot('7', INPUT, 'u1', makeDeps({
                rpc: {
                    snapshotGet: async () => SNAPSHOT,
                    snapshotRestore: async () => {
                        throw new Error('数据库内部错误')
                    },
                },
            })),
        ).rejects.toMatchObject({ status: 502, code: 'SNAPSHOT_RESTORE_FAILED' })
    })
})
