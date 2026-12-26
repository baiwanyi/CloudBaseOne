/**
 * 系统配置 RPC 存储适配测试：验证 config_* RPC 入参、DTO 收窄与 CAS/重复错误映射。
 * 复用约定：mock createTenantRpcCaller 返回内存桩，不连接数据库；注入最小 options 环境变量。
 * 关键约束：所有调用必须带 p_tenant_id；DUPLICATE_KEY 返回 false、VERSION_CONFLICT 返回 0、系统项删除抛 SYSTEM_IMMUTABLE。
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OptionDoc } from '../cloudfunctions/options/lib/types'
import { resetConfigForTest } from '../cloudfunctions/options/lib/config'
import { batchGetDocs, createStore } from '../cloudfunctions/options/lib/store'

const rpcMock = vi.hoisted(() => vi.fn())

vi.mock('@packages/fn', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@packages/fn')>()
    return { ...actual, createTenantRpcCaller: () => rpcMock }
})

beforeAll(() => {
    process.env['CLOUDBASE_ENV_ID'] = 'test-env'
    process.env['OPTIONS_ENCRYPTION_KEY'] = Buffer.alloc(32, 3).toString('base64')
    process.env['OPTIONS_ADMIN_KEY'] = 'options-admin-key-0123456789abcdef0123456789'
    delete process.env['CLOUDBASE_APIKEY']
    resetConfigForTest()
})

beforeEach(() => {
    rpcMock.mockReset()
})

const sampleDoc: OptionDoc = {
    key: 'site_appname',
    value: '示例',
    type: 'select',
    group: 'general',
    desc: '站点名',
    defaultValue: '示例',
    candidates: ['示例', 'A'],
    status: 1,
    isEncrypted: false,
    isSystem: true,
    version: 2,
    tenantId: 1,
    createdAt: 1000,
    updatedAt: 2000,
}

const rpcItem = {
    key: 'site_appname',
    value: '示例',
    valueType: 'select',
    group: 'general',
    desc: '站点名',
    defaultValue: '示例',
    candidates: ['示例', 'A'],
    status: 1,
    isEncrypted: false,
    isSystem: true,
    cacheTtlMs: null,
    version: 2,
    createdAt: 1000,
    updatedAt: 2000,
}

describe('options RPC 存储适配', () => {
    it('getDoc 经 config_get 收窄 DTO 为 OptionDoc', async () => {
        rpcMock.mockResolvedValue(rpcItem)
        const doc = await createStore().getDoc(1, 'site_appname')
        expect(rpcMock).toHaveBeenCalledWith('config_get', { p_tenant_id: 1, p_key: 'site_appname' })
        expect(doc).toEqual(sampleDoc)
    })

    it('insertDoc 透传 isSystem/encrypt 并映射 DUPLICATE_KEY 为 false', async () => {
        rpcMock.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, code: 'DUPLICATE_KEY' })
        const store = createStore()
        await expect(store.insertDoc(sampleDoc, 'seed')).resolves.toBe(true)
        expect(rpcMock).toHaveBeenNthCalledWith(1, 'config_create', {
            p_tenant_id: 1,
            p_key: 'site_appname',
            p_payload: {
                value: '示例',
                valueType: 'select',
                group: 'general',
                description: '站点名',
                defaultValue: '示例',
                candidates: ['示例', 'A'],
                status: 1,
                encrypt: false,
                isSystem: true,
            },
            p_operator: 'seed',
        })
        await expect(store.insertDoc(sampleDoc)).resolves.toBe(false)
    })

    it('updateWhere 以 version CAS 更新并映射冲突为 0', async () => {
        rpcMock.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, code: 'VERSION_CONFLICT' })
        const store = createStore()
        await expect(
            store.updateWhere(1, 'site_appname', { version: 2 }, { value: 'x', desc: null, group: 'general', updatedAt: 1 }, 'u1'),
        ).resolves.toBe(1)
        expect(rpcMock).toHaveBeenNthCalledWith(1, 'config_update', {
            p_tenant_id: 1,
            p_key: 'site_appname',
            p_expected_version: 2,
            p_payload: { value: 'x', description: '', group: 'general' },
            p_operator: 'u1',
        })
        await expect(store.updateWhere(1, 'site_appname', { version: 1 }, { value: 'x' })).resolves.toBe(0)
    })

    it('toggle 走 config_toggle，删除系统项抛 SYSTEM_IMMUTABLE，queryDocs 按状态与主键集合过滤', async () => {
        rpcMock
            .mockResolvedValueOnce({ ok: true })
            .mockResolvedValueOnce({ ok: false, code: 'SYSTEM_PROTECTED' })
            .mockResolvedValueOnce({ ok: false, code: 'NOT_FOUND' })
            .mockResolvedValueOnce({
                items: [rpcItem, { ...rpcItem, key: 'site_slogan', status: 0 }],
            })
            .mockResolvedValueOnce({ items: [rpcItem, { ...rpcItem, key: 'site_slogan', status: 0 }] })
        const store = createStore()
        await expect(store.updateWhere(1, 'site_appname', { version: 2 }, { status: 0 }, 'u1')).resolves.toBe(1)
        expect(rpcMock).toHaveBeenNthCalledWith(1, 'config_toggle', {
            p_tenant_id: 1,
            p_key: 'site_appname',
            p_expected_version: 2,
            p_operator: 'u1',
        })
        await expect(store.removeDoc(1, 'site_appname', 2, 'u1')).rejects.toThrow('SYSTEM_IMMUTABLE')
        await expect(store.removeDoc(1, 'site_appname', 2)).resolves.toBe(0)
        const enabled = await store.queryDocs(1, { status: 1 }, { limit: 10 })
        expect(enabled.map((doc) => doc.key)).toEqual(['site_appname'])
        const batch = await batchGetDocs(store, 1, ['site_slogan'])
        expect(batch.map((doc) => doc.key)).toEqual(['site_slogan'])
    })

    it('historyList 收窄历史记录，rollbackDoc 调 config_rollback 并透出失败码', async () => {
        rpcMock
            .mockResolvedValueOnce({
                total: 1,
                list: [
                    {
                        id: 9,
                        key: 'site_appname',
                        action: 'update',
                        oldValue: 'a',
                        newValue: 'b',
                        oldVersion: 1,
                        newVersion: 2,
                        operator: 'u1',
                        createdAt: 1000,
                    },
                ],
            })
            .mockResolvedValueOnce({ ok: true, item: rpcItem, changed: true })
            .mockResolvedValueOnce({ ok: false, code: 'ROLLBACK_UNAVAILABLE' })
        const store = createStore()
        const history = await store.historyList(1, 'site_appname', 20, 0)
        expect(rpcMock).toHaveBeenNthCalledWith(1, 'config_history_list', {
            p_tenant_id: 1,
            p_key: 'site_appname',
            p_limit: 20,
            p_offset: 0,
        })
        expect(history).toEqual({
            total: 1,
            list: [
                {
                    id: 9,
                    key: 'site_appname',
                    action: 'update',
                    oldValue: 'a',
                    newValue: 'b',
                    oldVersion: 1,
                    newVersion: 2,
                    operator: 'u1',
                    createdAt: 1000,
                },
            ],
        })
        const rolled = await store.rollbackDoc(1, 9, 'u1')
        expect(rpcMock).toHaveBeenNthCalledWith(2, 'config_rollback', {
            p_tenant_id: 1,
            p_history_id: 9,
            p_operator: 'u1',
        })
        expect(rolled.doc).toEqual(sampleDoc)
        expect(rolled.changed).toBe(true)
        await expect(store.rollbackDoc(1, 99)).rejects.toThrow('ROLLBACK_UNAVAILABLE')
    })

    it('importDocs 调 config_import 并返回计数或失败信息', async () => {
        const items = [
            {
                key: 'site_appname',
                value: '示例',
                valueType: 'select' as const,
                group: 'general',
                desc: null,
                defaultValue: null,
                candidates: [] as readonly string[],
                status: 1,
                encrypt: false,
            },
        ]
        rpcMock
            .mockResolvedValueOnce({ ok: true, created: 1, updated: 2, unchanged: 3 })
            .mockResolvedValueOnce({ ok: false, code: 'VALIDATION', message: '第 1 条键名不合法' })
        const store = createStore()
        await expect(store.importDocs(1, items, 'u1')).resolves.toEqual({
            ok: true,
            created: 1,
            updated: 2,
            unchanged: 3,
        })
        expect(rpcMock).toHaveBeenNthCalledWith(1, 'config_import', {
            p_tenant_id: 1,
            p_items: items,
            p_operator: 'u1',
        })
        await expect(store.importDocs(1, items)).resolves.toEqual({ ok: false, message: '第 1 条键名不合法' })
    })
})
