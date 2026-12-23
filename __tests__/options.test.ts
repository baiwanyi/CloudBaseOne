/**
 * 系统配置云函数单元测试：覆盖预设完整性、校验、加解密、租户隔离、CAS 与播种幂等。
 * 复用约定：内存 OptionsStore 与生产同构，仅替换数据源；密钥测试值在配置首次读取前注入。
 * 关键约束：负向用例必须证明租户隔离与密文不泄露；全部内存态，不连数据库、不启 HTTP 服务。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import type { OptionDoc } from '../cloudfunctions/options/lib/types'
import { resetConfigForTest } from '../cloudfunctions/options/lib/config'
import { PUBLIC_OPTION_KEYS } from '../cloudfunctions/options/lib/constants'
import {
    batchPublicValues,
    listGrouped,
    readAdminOptionValue,
    removeOption,
    resolveValue,
    resetCacheForTest,
    toggleOptionStatus,
    updateOption,
} from '../cloudfunctions/options/lib/options.service'
import { CONFIG_PRESETS, PRESET_BY_KEY } from '../cloudfunctions/options/lib/presets'
import { OptionsRequestError } from '../cloudfunctions/options/lib/response'
import { decryptOption, encryptOption } from '../cloudfunctions/options/lib/secret.service'
import { seedOptions } from '../cloudfunctions/options/lib/seed'
import { docId, type OptionsStore, type QueryOptions } from '../cloudfunctions/options/lib/store'
import { validateBatchKeys, validateOptionKey, validateOptionValue } from '../cloudfunctions/options/lib/validation'
import { batchSchema, keySchema, parseBody } from '../cloudfunctions/options/routes/fields'

beforeAll(() => {
    process.env['CLOUDBASE_ENV_ID'] = 'test-env'
    process.env['OPTIONS_ENCRYPTION_KEY'] = Buffer.alloc(32, 3).toString('base64')
    process.env['OPTIONS_ADMIN_KEY'] = 'options-admin-key-0123456789abcdef0123456789'
    resetConfigForTest()
})

class MemoryStore implements OptionsStore {
    readonly docs = new Map<string, OptionDoc>()
    readonly audits = new Map<string, Record<string, unknown>>()

    async getDoc(tenantId: string, key: string): Promise<OptionDoc | null> {
        return this.docs.get(docId(tenantId, key)) ?? null
    }

    async queryDocs(tenantId: string, condition: Record<string, unknown>, options: QueryOptions): Promise<OptionDoc[]> {
        const prefix = `${tenantId}::`
        let docs = [...this.docs.entries()]
            .filter(([id]) => id.startsWith(prefix))
            .map(([, doc]) => doc)
        const inIds = condition['_id']
        if (typeof inIds === 'object' && inIds !== null && '$in' in inIds) {
            const ids = (inIds as { $in: string[] }).$in
            docs = docs.filter((doc) => ids.includes(docId(doc.tenantId, doc.key)))
        }
        if (condition['status'] !== undefined) {
            docs = docs.filter((doc) => doc.status === condition['status'])
        }
        return docs.slice(0, options.limit)
    }

    async insertDoc(doc: OptionDoc): Promise<boolean> {
        const id = docId(doc.tenantId, doc.key)
        if (this.docs.has(id)) return false
        this.docs.set(id, { ...doc })
        return true
    }

    async updateWhere(
        tenantId: string,
        key: string,
        condition: Record<string, unknown>,
        patch: Record<string, unknown>,
    ): Promise<number> {
        const id = docId(tenantId, key)
        const current = this.docs.get(id)
        if (current === undefined) return 0
        if (condition['version'] !== undefined && current.version !== condition['version']) return 0
        this.docs.set(id, { ...current, ...patch, version: current.version + 1 } as OptionDoc)
        return 1
    }

    async removeDoc(tenantId: string, key: string): Promise<number> {
        return this.docs.delete(docId(tenantId, key)) ? 1 : 0
    }

    async insertAudit(id: string, data: Record<string, unknown>): Promise<boolean> {
        if (this.audits.has(id)) return false
        this.audits.set(id, data)
        return true
    }

    async ensureCollections(): Promise<void> {
        return undefined
    }
}

function buildDoc(tenantId: string, key: string, value: string): OptionDoc {
    return {
        key,
        value,
        type: 'string',
        group: 'general',
        desc: null,
        status: 1,
        isEncrypted: false,
        isSystem: false,
        version: 1,
        tenantId,
        createdAt: 1,
        updatedAt: 1,
    }
}

describe('请求字段校验（缺字段返回 400）', () => {
    it('缺失必填字段抛出 400 业务错误', () => {
        expect(() => parseBody(keySchema, { rawBody: '{}' })).toThrow(OptionsRequestError)
        try {
            parseBody(keySchema, { rawBody: '{}' })
        } catch (error) {
            expect(error).toBeInstanceOf(OptionsRequestError)
            expect((error as OptionsRequestError).status).toBe(400)
            expect((error as OptionsRequestError).code).toBe('PARAMS_INVALID')
        }
    })

    it('空字符串同样视为缺失', () => {
        expect(() => parseBody(keySchema, { rawBody: '{"key":""}' })).toThrow(OptionsRequestError)
    })

    it('有值字段正常返回', () => {
        expect(parseBody(keySchema, { rawBody: '{"key":"page_size"}' }).key).toBe('page_size')
    })

    it('批量键重复抛出 400 业务错误', () => {
        expect(() => parseBody(batchSchema, { rawBody: '{"keys":["site_name","site_name"]}' })).toThrow(OptionsRequestError)
    })
})

describe('预设与校验', () => {
    it('预设键名唯一', () => {
        const keys = CONFIG_PRESETS.map((preset) => preset.key)
        expect(new Set(keys).size).toBe(keys.length)
    })

    it('公开白名单键均在预设内且非加密', () => {
        for (const key of PUBLIC_OPTION_KEYS) {
            expect(PRESET_BY_KEY.get(key)?.encrypt).toBe(false)
        }
    })

    it('键名校验拒绝非法与未知键', () => {
        expect(validateOptionKey('site_name')).toBeNull()
        expect(validateOptionKey('Bad-Key')).not.toBeNull()
        expect(validateOptionKey('unknown_key')).not.toBeNull()
    })

    it('值校验覆盖候选值与布尔', () => {
        const payment = PRESET_BY_KEY.get('payment_methods')
        const password = PRESET_BY_KEY.get('password_require_upper')
        expect(payment).toBeDefined()
        expect(password).toBeDefined()
        if (payment) expect(validateOptionValue('bitcoin', payment)).not.toBeNull()
        if (payment) expect(validateOptionValue('wechat', payment)).toBeNull()
        if (password) expect(validateOptionValue('yes', password)).not.toBeNull()
    })

    it('批量校验拒绝重复键', () => {
        expect(validateBatchKeys(['site_name', 'site_name'])).not.toBeNull()
        expect(validateBatchKeys(['site_name'])).toBeNull()
    })
})

describe('加解密', () => {
    it('密文往返一致且不含明文', () => {
        const cipher = encryptOption('super-secret-value')
        expect(cipher).not.toContain('super-secret-value')
        expect(cipher.startsWith('v1:')).toBe(true)
        expect(decryptOption(cipher)).toBe('super-secret-value')
    })
})

describe('租户隔离与 CRUD', () => {
    it('租户 A 写入后租户 B 读不到', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await store.insertDoc(buildDoc('tenant-a', 'site_name', '甲'))
        expect(await resolveValue(store, 'tenant-a', 'site_name')).toBe('甲')
        expect(await resolveValue(store, 'tenant-b', 'site_name')).toBeNull()
    })

    it('CAS 版本冲突时不改动数据', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await store.insertDoc(buildDoc('tenant-a', 'site_name', '原值'))
        await expect(updateOption(store, 'tenant-a', 'site_name', '新值', 99, {})).rejects.toThrow('VERSION_CONFLICT')
        expect(await resolveValue(store, 'tenant-a', 'site_name')).toBe('原值')
    })

    it('secret 留空编辑保持原密文', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        const doc = buildDoc('tenant-a', 'wxpay_api_v3_key', encryptOption('key-value'))
        doc.isEncrypted = true
        doc.type = 'secret'
        await store.insertDoc(doc)
        await updateOption(store, 'tenant-a', 'wxpay_api_v3_key', '', 1, {})
        expect(await resolveValue(store, 'tenant-a', 'wxpay_api_v3_key')).toBe('key-value')
    })

    it('系统内置项禁删，普通项可删', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        const systemDoc = buildDoc('tenant-a', 'page_size', '20')
        systemDoc.isSystem = true
        await store.insertDoc(systemDoc)
        await expect(removeOption(store, 'tenant-a', 'page_size')).rejects.toThrow('SYSTEM_IMMUTABLE')
        await store.insertDoc(buildDoc('tenant-a', 'site_logo', 'url'))
        await expect(removeOption(store, 'tenant-a', 'site_logo')).resolves.toBeUndefined()
    })

    it('启停切换翻转状态并递增版本', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await store.insertDoc(buildDoc('tenant-a', 'site_logo', 'url'))
        const dto = await toggleOptionStatus(store, 'tenant-a', 'site_logo', 1)
        expect(dto.status).toBe(0)
        expect(dto.version).toBe(2)
    })
})

describe('管理端单条读取', () => {
    it('加密配置只返回固定掩码，不泄露明文', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        const doc = buildDoc('tenant-a', 'wxpay_api_v3_key', encryptOption('super-secret'))
        doc.isEncrypted = true
        doc.type = 'secret'
        await store.insertDoc(doc)
        const value = await readAdminOptionValue(store, 'tenant-a', 'wxpay_api_v3_key')
        expect(value).toBe('******')
        expect(value).not.toContain('super-secret')
    })

    it('普通配置返回原始值，不存在的配置返回 null', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await store.insertDoc(buildDoc('tenant-a', 'site_name', '站点'))
        expect(await readAdminOptionValue(store, 'tenant-a', 'site_name')).toBe('站点')
        expect(await readAdminOptionValue(store, 'tenant-a', 'site_logo')).toBeNull()
    })
})

describe('公开批量读取', () => {
    it('仅返回白名单非加密键，其他键静默忽略', async () => {
        const store = new MemoryStore()
        await store.insertDoc(buildDoc('tenant-a', 'site_name', '站点'))
        await store.insertDoc(buildDoc('tenant-a', 'wxpay_api_v3_key', 'secret'))
        const values = await batchPublicValues(store, 'tenant-a', ['site_name', 'wxpay_api_v3_key', 'unknown'])
        expect(values['site_name']).toBe('站点')
        expect(values['wxpay_api_v3_key']).toBeUndefined()
        expect(values['unknown']).toBeUndefined()
    })
})

describe('播种幂等', () => {
    it('首次创建带默认值项，重复执行不覆盖', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        const first = await seedOptions(store, 'tenant-a', 1000)
        expect(first.created).toBeGreaterThan(0)
        await updateOption(store, 'tenant-a', 'page_size', '50', 1, {})
        const second = await seedOptions(store, 'tenant-a', 2000)
        expect(second.created).toBe(0)
        expect(await resolveValue(store, 'tenant-a', 'page_size')).toBe('50')
    })

    it('不同租户独立播种', async () => {
        const store = new MemoryStore()
        await seedOptions(store, 'tenant-a', 1000)
        await seedOptions(store, 'tenant-b', 1000)
        expect((await listGrouped(store, 'tenant-a'))['general']?.length).toBeGreaterThan(0)
        expect((await listGrouped(store, 'tenant-b'))['general']?.length).toBeGreaterThan(0)
    })
})
