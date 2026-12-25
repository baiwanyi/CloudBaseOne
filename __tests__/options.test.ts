/**
 * 系统配置云函数单元测试：覆盖预设完整性、校验、加解密、租户隔离、CAS 与播种幂等。
 * 复用约定：内存 OptionsStore 与生产同构，仅替换数据源；密钥测试值在配置首次读取前注入。
 * 关键约束：负向用例必须证明租户隔离与密文不泄露；全部内存态，不连数据库、不启 HTTP 服务。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { IMAGE_GROUP_KEY, IMAGE_PROCESS_OPTION_KEYS } from '@packages/contracts'
import type { OptionDoc } from '../cloudfunctions/options/lib/types'
import { resetConfigForTest } from '../cloudfunctions/options/lib/config'
import { PUBLIC_OPTION_KEYS } from '../cloudfunctions/options/lib/constants'
import {
    batchPublicValues,
    createOption,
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
import { batchSchema, createSchema, keySchema, parseBody } from '../cloudfunctions/options/routes/fields'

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
        let docs = [...this.docs.entries()].filter(([id]) => id.startsWith(prefix)).map(([, doc]) => doc)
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
        expect(() => parseBody(batchSchema, { rawBody: '{"keys":["site_name","site_name"]}' })).toThrow(
            OptionsRequestError,
        )
    })

    it('新增配置支持分组、六类值类型、默认值、候选值与加密标记', () => {
        expect(
            parseBody(createSchema, {
                rawBody:
                    '{"key":"custom_mode","value":"a,b","group":"feature","valueType":"multi_select","defaultValue":"a","candidates":["a","b"],"encrypt":false}',
            }),
        ).toEqual({
            key: 'custom_mode',
            value: 'a,b',
            group: 'feature',
            valueType: 'multi_select',
            defaultValue: 'a',
            candidates: ['a', 'b'],
            encrypt: false,
        })
        expect(() => parseBody(createSchema, { rawBody: '{"key":"custom","value":"1","group":"Bad-Group"}' })).toThrow(
            OptionsRequestError,
        )
        expect(() =>
            parseBody(createSchema, { rawBody: '{"key":"custom","value":"1","valueType":"boolean"}' }),
        ).toThrow(OptionsRequestError)
    })
})

describe('预设与校验', () => {
    it('初始化预设覆盖基本设置与图片设置且键名唯一', () => {
        const keys = CONFIG_PRESETS.map((preset) => preset.key)
        expect(keys).toEqual([
            'site_appname',
            'site_slogan',
            'site_author',
            'site_description',
            'site_keywords',
            'default_lang',
            ...IMAGE_PROCESS_OPTION_KEYS,
        ])
        expect(new Set(keys).size).toBe(keys.length)
        expect(
            CONFIG_PRESETS.filter((preset) => IMAGE_PROCESS_OPTION_KEYS.includes(preset.key)).every(
                (preset) => preset.group === IMAGE_GROUP_KEY,
            ),
        ).toBe(true)
    })

    it('公开白名单键均在预设内且非加密', () => {
        expect(PUBLIC_OPTION_KEYS).toEqual([
            'site_appname',
            'site_slogan',
            'site_author',
            'site_description',
            'site_keywords',
            'default_lang',
            ...IMAGE_PROCESS_OPTION_KEYS,
        ])
        for (const key of PUBLIC_OPTION_KEYS) {
            expect(PRESET_BY_KEY.get(key)?.encrypt).toBe(false)
        }
    })

    it('键名校验仅约束格式，允许动态配置键', () => {
        expect(validateOptionKey('site_appname')).toBeNull()
        expect(validateOptionKey('custom_feature_flag')).toBeNull()
        expect(validateOptionKey('Bad-Key')).not.toBeNull()
        expect(validateOptionKey('')).not.toBeNull()
    })

    it('值校验覆盖单选、多选、数值与文本格式', () => {
        expect(validateOptionValue('fr', 'select', ['zh-CN', 'en'])).not.toBeNull()
        expect(validateOptionValue('en', 'select', ['zh-CN', 'en'])).toBeNull()
        expect(validateOptionValue('zh-CN,fr', 'multi_select', ['zh-CN', 'en'])).not.toBeNull()
        expect(validateOptionValue('zh-CN,en', 'multi_select', ['zh-CN', 'en'])).toBeNull()
        expect(validateOptionValue('en,,zh-CN', 'multi_select')).not.toBeNull()
        expect(validateOptionValue('abc', 'number')).not.toBeNull()
        expect(validateOptionValue('12', 'number')).toBeNull()
        expect(validateOptionValue('secret-value', 'secret')).toBeNull()
        expect(validateOptionValue('多行\n文本', 'text')).toBeNull()
        expect(validateOptionValue('', 'string')).not.toBeNull()
        expect(validateOptionValue('任意文本')).toBeNull()
    })

    it('批量校验拒绝重复键', () => {
        expect(validateBatchKeys(['custom_key', 'custom_key'])).not.toBeNull()
        expect(validateBatchKeys(['custom_key'])).toBeNull()
    })

    it('默认语言预设限定候选值', () => {
        const preset = PRESET_BY_KEY.get('default_lang')
        expect(preset?.defaultValue).toBe('zh-CN')
        expect(preset?.candidates).toEqual(['zh-CN', 'en'])
        expect(preset?.scope).toBe('public')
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
    it('仅返回白名单非加密键，动态键与加密键不泄露', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await store.insertDoc(buildDoc('tenant-a', 'site_appname', '站点'))
        await store.insertDoc(buildDoc('tenant-a', 'custom_key', '内部值'))
        const encrypted = buildDoc('tenant-a', 'site_author', encryptOption('密钥值'))
        encrypted.isEncrypted = true
        await store.insertDoc(encrypted)
        const values = await batchPublicValues(store, 'tenant-a', ['site_appname', 'custom_key', 'site_author'])
        expect(values['site_appname']).toBe('站点')
        expect(values['custom_key']).toBeUndefined()
        expect(values['site_author']).toBeNull()
    })
})

describe('播种幂等', () => {
    it('首次创建带默认值项，重复执行不覆盖', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        const first = await seedOptions(store, 'tenant-a', 1000)
        expect(first).toEqual({ created: CONFIG_PRESETS.length, skipped: 0 })
        const langOption = (await listGrouped(store, 'tenant-a'))['general']?.find(
            (item) => item.key === 'default_lang',
        )
        expect(langOption?.defaultValue).toBe('zh-CN')
        expect(langOption?.candidates).toEqual(['zh-CN', 'en'])
        await updateOption(store, 'tenant-a', 'site_appname', '自定义名称', 1, {})
        const second = await seedOptions(store, 'tenant-a', 2000)
        expect(second.created).toBe(0)
        expect(await resolveValue(store, 'tenant-a', 'site_appname')).toBe('自定义名称')
    })

    it('不同租户独立播种', async () => {
        const store = new MemoryStore()
        await seedOptions(store, 'tenant-a', 1000)
        await seedOptions(store, 'tenant-b', 1000)
        expect((await listGrouped(store, 'tenant-a'))['general']?.length).toBeGreaterThan(0)
        expect((await listGrouped(store, 'tenant-b'))['general']?.length).toBeGreaterThan(0)
    })

    it('播种后仅白名单键可公开读取，动态键不公开', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await seedOptions(store, 'tenant-a', 1000)
        const dynamic = buildDoc('tenant-a', 'custom_flag', '1')
        dynamic.group = 'custom'
        await store.insertDoc(dynamic)
        const values = await batchPublicValues(store, 'tenant-a', [
            'site_appname',
            'site_slogan',
            'site_author',
            'site_description',
            'site_keywords',
            'default_lang',
            'custom_flag',
        ])
        expect(values['site_appname']).toBe('CloudbaseOne')
        expect(values['site_slogan']).toBe('又一个 CloudbaseOne 站点')
        expect(values['site_author']).toBe('Baiwanyi')
        expect(values['site_description']).toBe('基于 CloudBase 的应用底座')
        expect(values['site_keywords']).toBe('CloudBase,应用底座')
        expect(values['default_lang']).toBe('zh-CN')
        expect(values['custom_flag']).toBeUndefined()
    })
})

describe('动态配置 CRUD', () => {
    it('任意键可创建、读取、更新与删除，并保留自定义分组与加密标记', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        const now = 1000
        const doc: OptionDoc = {
            key: 'custom_api_token',
            value: '',
            type: 'secret',
            group: 'integration',
            desc: '集成令牌',
            status: 1,
            isEncrypted: true,
            isSystem: false,
            version: 1,
            tenantId: 'tenant-a',
            createdAt: now,
            updatedAt: now,
        }
        const created = await createOption(store, 'tenant-a', doc, 'plain-token')
        expect(created.key).toBe('custom_api_token')
        expect(created.value).toBe('******')
        expect(created.group).toBe('integration')
        expect(await readAdminOptionValue(store, 'tenant-a', 'custom_api_token')).toBe('******')
        expect(await resolveValue(store, 'tenant-a', 'custom_api_token')).toBe('plain-token')
        expect((await listGrouped(store, 'tenant-a'))['integration']?.[0]?.key).toBe('custom_api_token')
        const updated = await updateOption(store, 'tenant-a', 'custom_api_token', 'new-token', 1, {})
        expect(updated.version).toBe(2)
        expect(await resolveValue(store, 'tenant-a', 'custom_api_token')).toBe('new-token')
        await removeOption(store, 'tenant-a', 'custom_api_token')
        expect(await resolveValue(store, 'tenant-a', 'custom_api_token')).toBeNull()
    })
})
