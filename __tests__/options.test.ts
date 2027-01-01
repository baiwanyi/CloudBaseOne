/**
 * 系统配置云函数单元测试：覆盖预设完整性、校验、加解密、租户隔离、CAS 与播种幂等。
 * 复用约定：内存 OptionsStore 与生产同构，仅替换数据源；密钥测试值在配置首次读取前注入。
 * 关键约束：负向用例必须证明租户隔离与密文不泄露；全部内存态，不连数据库、不启 HTTP 服务。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { IMAGE_GROUP_KEY, IMAGE_PROCESS_OPTION_KEYS, THUMBNAIL_SIZE_OPTION_KEYS } from '@packages/contracts'
import type { OptionDoc, OptionHistoryItem, OptionImportItem } from '../cloudfunctions/options/lib/types'
import { resetConfigForTest } from '../cloudfunctions/options/lib/config'
import { PUBLIC_OPTION_KEYS } from '../cloudfunctions/options/lib/constants'
import {
    batchPublicValues,
    createOption,
    exportOptions,
    importOptions,
    listGrouped,
    listHistory,
    readAdminOptionValue,
    removeOption,
    resolveValue,
    resetCacheForTest,
    rollbackOption,
    toggleOptionStatus,
    updateOption,
} from '../cloudfunctions/options/lib/options.service'
import { CONFIG_PRESETS, PRESET_BY_KEY } from '../cloudfunctions/options/lib/presets'
import { OptionsRequestError } from '../cloudfunctions/options/lib/response'
import { decryptOption, encryptOption } from '../cloudfunctions/options/lib/secret.service'
import { seedOptions } from '../cloudfunctions/options/lib/seed'
import { docId, type ImportDocsResult, type OptionsStore, type QueryOptions } from '../cloudfunctions/options/lib/store'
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
    readonly histories: Array<OptionHistoryItem & { tenantId: number }> = []
    private nextHistoryId = 1

    async getDoc(tenantId: number, key: string): Promise<OptionDoc | null> {
        return this.docs.get(docId(tenantId, key)) ?? null
    }

    async queryDocs(tenantId: number, condition: Record<string, unknown>, options: QueryOptions): Promise<OptionDoc[]> {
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
        this.recordHistory({
            tenantId: doc.tenantId,
            key: doc.key,
            action: 'create',
            oldValue: null,
            newValue: doc.value,
            oldVersion: null,
            newVersion: doc.version,
            operator: null,
            createdAt: doc.createdAt,
        })
        return true
    }

    async updateWhere(
        tenantId: number,
        key: string,
        condition: Record<string, unknown>,
        patch: Record<string, unknown>,
    ): Promise<number> {
        const id = docId(tenantId, key)
        const current = this.docs.get(id)
        if (current === undefined) return 0
        if (condition['version'] !== undefined && current.version !== condition['version']) return 0
        const next = { ...current, ...patch, version: current.version + 1 } as OptionDoc
        this.docs.set(id, next)
        this.recordHistory({
            tenantId,
            key,
            action: 'value' in patch && patch['value'] !== undefined ? 'update' : 'toggle',
            oldValue: current.value,
            newValue: next.value,
            oldVersion: current.version,
            newVersion: next.version,
            operator: null,
            createdAt: next.updatedAt,
        })
        return 1
    }

    async removeDoc(tenantId: number, key: string): Promise<number> {
        const id = docId(tenantId, key)
        const current = this.docs.get(id)
        if (current === undefined) return 0
        this.docs.delete(id)
        this.recordHistory({
            tenantId,
            key,
            action: 'delete',
            oldValue: current.value,
            newValue: null,
            oldVersion: current.version,
            newVersion: null,
            operator: null,
            createdAt: current.updatedAt,
        })
        return 1
    }

    async historyList(
        tenantId: number,
        key: string,
        limit: number,
        offset: number,
    ): Promise<{ total: number; list: OptionHistoryItem[] }> {
        const filtered = this.histories
            .filter((item) => item.tenantId === tenantId && (key === '' || item.key === key))
            .slice()
            .sort((left, right) => right.id - left.id)
        return {
            total: filtered.length,
            list: filtered.slice(offset, offset + limit).map((item) => ({
                id: item.id,
                key: item.key,
                action: item.action,
                oldValue: item.oldValue,
                newValue: item.newValue,
                oldVersion: item.oldVersion,
                newVersion: item.newVersion,
                operator: item.operator,
                createdAt: item.createdAt,
            })),
        }
    }

    async rollbackDoc(
        tenantId: number,
        historyId: number,
        operator: string | null = null,
    ): Promise<{ doc: OptionDoc; changed: boolean }> {
        const history = this.histories.find((item) => item.tenantId === tenantId && item.id === historyId)
        if (history === undefined) throw new Error('NOT_FOUND')
        if (history.oldValue === null) throw new Error('ROLLBACK_UNAVAILABLE')
        const id = docId(tenantId, history.key)
        const current = this.docs.get(id)
        if (current === undefined) throw new Error('NOT_FOUND')
        if (current.value === history.oldValue) return { doc: current, changed: false }
        const next: OptionDoc = {
            ...current,
            value: history.oldValue,
            version: current.version + 1,
            updatedAt: Date.now(),
        }
        this.docs.set(id, next)
        this.recordHistory({
            tenantId,
            key: history.key,
            action: 'rollback',
            oldValue: current.value,
            newValue: next.value,
            oldVersion: current.version,
            newVersion: next.version,
            operator,
            createdAt: next.updatedAt,
        })
        return { doc: next, changed: true }
    }

    private recordHistory(input: Omit<OptionHistoryItem, 'id'> & { tenantId: number }): void {
        this.histories.push({ ...input, id: this.nextHistoryId })
        this.nextHistoryId += 1
    }

    async importDocs(
        tenantId: number,
        items: readonly OptionImportItem[],
        operator: string | null = null,
    ): Promise<ImportDocsResult> {
        let created = 0
        let updated = 0
        let unchanged = 0
        for (const item of items) {
            const id = docId(tenantId, item.key)
            const current = this.docs.get(id)
            if (current === undefined) {
                const nextDoc: OptionDoc = {
                    key: item.key,
                    value: item.value,
                    type: item.valueType,
                    group: item.group,
                    desc: item.desc,
                    ...(item.defaultValue === null ? {} : { defaultValue: item.defaultValue }),
                    candidates: item.candidates,
                    status: item.status,
                    isEncrypted: item.encrypt,
                    isSystem: false,
                    version: 1,
                    tenantId,
                    createdAt: 1,
                    updatedAt: 1,
                }
                this.docs.set(id, nextDoc)
                this.recordHistory({
                    tenantId,
                    key: item.key,
                    action: 'create',
                    oldValue: null,
                    newValue: nextDoc.value,
                    oldVersion: null,
                    newVersion: 1,
                    operator,
                    createdAt: nextDoc.createdAt,
                })
                created += 1
                continue
            }
            const nextValue = item.value === '' && current.isEncrypted ? current.value : item.value
            const isSame =
                current.value === nextValue &&
                current.type === item.valueType &&
                current.group === item.group &&
                current.desc === item.desc &&
                (current.defaultValue ?? null) === item.defaultValue &&
                JSON.stringify(current.candidates ?? []) === JSON.stringify([...item.candidates]) &&
                current.status === item.status &&
                current.isEncrypted === item.encrypt
            if (isSame) {
                unchanged += 1
                continue
            }
            const nextDoc: OptionDoc = {
                ...current,
                value: nextValue,
                type: item.valueType,
                group: item.group,
                desc: item.desc,
                candidates: item.candidates,
                status: item.status,
                isEncrypted: item.encrypt,
                version: current.version + 1,
                updatedAt: current.updatedAt + 1,
            }
            if (item.defaultValue === null) delete nextDoc.defaultValue
            else nextDoc.defaultValue = item.defaultValue
            this.docs.set(id, nextDoc)
            this.recordHistory({
                tenantId,
                key: item.key,
                action: 'update',
                oldValue: current.value,
                newValue: nextDoc.value,
                oldVersion: current.version,
                newVersion: nextDoc.version,
                operator,
                createdAt: nextDoc.updatedAt,
            })
            updated += 1
        }
        return { ok: true, created, updated, unchanged }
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

function buildDoc(tenantId: number, key: string, value: string): OptionDoc {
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
            'site_copyright',
            'site_description',
            'site_keywords',
            'default_lang',
            'default_template',
            ...IMAGE_PROCESS_OPTION_KEYS,
            ...THUMBNAIL_SIZE_OPTION_KEYS,
            'log_retention_days',
            'snapshot_retention_days',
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
            'site_copyright',
            'site_description',
            'site_keywords',
            'default_lang',
            ...IMAGE_PROCESS_OPTION_KEYS,
            ...THUMBNAIL_SIZE_OPTION_KEYS,
        ])
        for (const key of PUBLIC_OPTION_KEYS) {
            expect(PRESET_BY_KEY.get(key)?.encrypt).toBe(false)
        }
    })

    it('缩略图尺寸预设归入图片设置并带默认值', () => {
        for (const key of THUMBNAIL_SIZE_OPTION_KEYS) {
            const preset = PRESET_BY_KEY.get(key)
            expect(preset?.group).toBe(IMAGE_GROUP_KEY)
            expect(preset?.defaultValue).toBeDefined()
        }
        expect(THUMBNAIL_SIZE_OPTION_KEYS.map((key) => PRESET_BY_KEY.get(key)?.defaultValue)).toEqual([
            '800x800',
            '800x800',
            '300x300',
            '300x300',
        ])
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
    it('仅返回请求键且加密键为 null，公开边界由路由层动态白名单控制', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await store.insertDoc(buildDoc('tenant-a', 'site_appname', '站点'))
        await store.insertDoc(buildDoc('tenant-a', 'custom_key', '内部值'))
        const encrypted = buildDoc('tenant-a', 'site_author', encryptOption('密钥值'))
        encrypted.isEncrypted = true
        await store.insertDoc(encrypted)
        const values = await batchPublicValues(store, 'tenant-a', ['site_appname', 'custom_key', 'site_author'])
        expect(values['site_appname']).toBe('站点')
        expect(values['custom_key']).toBe('内部值')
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

    it('播种后预设键与动态键可按传入键读取，公开范围由数据库白名单控制', async () => {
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
            'site_copyright',
            'site_description',
            'site_keywords',
            'default_lang',
            'custom_flag',
        ])
        expect(values['site_appname']).toBe('CloudbaseOne')
        expect(values['site_slogan']).toBe('又一个 CloudbaseOne 站点')
        expect(values['site_author']).toBe('Baiwanyi')
        expect(values['site_copyright']).toBe('© 2027 「appname」. All rights reserved.')
        expect(values['site_description']).toBe('基于 CloudBase 的应用底座')
        expect(values['site_keywords']).toBe('CloudBase,应用底座')
        expect(values['default_lang']).toBe('zh-CN')
        expect(values['custom_flag']).toBe('1')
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

describe('配置历史与回滚', () => {
    it('历史按租户与键过滤，加密配置的历史值统一脱敏', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await createOption(store, 1, buildDoc(1, 'site_appname', 'alpha'), 'alpha')
        await updateOption(store, 1, 'site_appname', 'beta', 1, {})
        const history = await listHistory(store, 1, 'site_appname', 10, 0)
        expect(history.total).toBe(2)
        expect(history.list[0]?.action).toBe('update')
        expect(history.list[0]?.oldValue).toBe('alpha')
        expect(history.list[0]?.newValue).toBe('beta')

        const secretDoc: OptionDoc = { ...buildDoc(1, 'custom_secret', ''), type: 'secret', isEncrypted: true }
        await createOption(store, 1, secretDoc, 'first-secret')
        await updateOption(store, 1, 'custom_secret', 'next-secret', 1, {})
        const secretHistory = await listHistory(store, 1, 'custom_secret', 10, 0)
        expect(secretHistory.list[0]?.oldValue).toBe('******')
        expect(secretHistory.list[0]?.newValue).toBe('******')
    })

    it('回滚到历史旧值递增版本、写入 rollback 历史并失效缓存；无旧值或记录不存在时报错', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await createOption(store, 1, buildDoc(1, 'rollback_key', 'alpha'), 'alpha')
        await updateOption(store, 1, 'rollback_key', 'beta', 1, {})
        expect(await resolveValue(store, 1, 'rollback_key')).toBe('beta')
        const history = await listHistory(store, 1, 'rollback_key', 10, 0)
        const updateRecord = history.list.find((item) => item.action === 'update')
        expect(updateRecord).toBeDefined()
        const rolled = await rollbackOption(store, 1, updateRecord?.id ?? 0, 'u1')
        expect(rolled.changed).toBe(true)
        expect(rolled.option.version).toBe(3)
        expect(await resolveValue(store, 1, 'rollback_key')).toBe('alpha')
        const after = await listHistory(store, 1, 'rollback_key', 10, 0)
        expect(after.list[0]?.action).toBe('rollback')
        expect(after.list[0]?.operator).toBe('u1')

        const again = await rollbackOption(store, 1, updateRecord?.id ?? 0)
        expect(again.changed).toBe(false)
        const createRecord = after.list.find((item) => item.action === 'create')
        await expect(rollbackOption(store, 1, createRecord?.id ?? 0)).rejects.toThrow('ROLLBACK_UNAVAILABLE')
        await expect(rollbackOption(store, 1, 999999)).rejects.toThrow('NOT_FOUND')
    })
})

describe('配置导出与导入', () => {
    it('导出包含停用配置并隐藏加密配置值', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await createOption(store, 1, buildDoc(1, 'plain_key', 'visible'), 'visible')
        await createOption(
            store,
            1,
            { ...buildDoc(1, 'secret_key', ''), type: 'secret', isEncrypted: true },
            'secret-plain',
        )
        await createOption(store, 1, { ...buildDoc(1, 'disabled_key', 'v'), status: 0 }, 'v')
        const exported = await exportOptions(store, 1)
        const byKey = new Map(exported.items.map((item) => [item.key, item]))
        expect(byKey.get('plain_key')?.value).toBe('visible')
        expect(byKey.get('secret_key')?.value).toBe('')
        expect(byKey.get('secret_key')?.encrypt).toBe(true)
        expect(byKey.get('disabled_key')?.status).toBe(0)
    })

    it('导入先全量校验再写入，加密存储并正确统计新增/更新/未变化', async () => {
        resetCacheForTest()
        const store = new MemoryStore()
        await createOption(store, 1, buildDoc(1, 'existing_key', 'old'), 'old')
        await expect(
            importOptions(store, 1, [
                { key: 'new_key', value: 'ok', valueType: 'string' },
                { key: 'bad_number', value: 'not-number', valueType: 'number' },
            ]),
        ).rejects.toMatchObject({ status: 400, code: 'IMPORT_INVALID' })
        expect(store.docs.has(docId(1, 'new_key'))).toBe(false)

        const first = await importOptions(
            store,
            1,
            [
                { key: 'new_key', value: 'new-value', valueType: 'string', group: 'custom', desc: '导入' },
                { key: 'existing_key', value: 'updated', valueType: 'string' },
                { key: 'secret_key', value: 'secret-plain', valueType: 'secret' },
            ],
            'u1',
        )
        expect(first).toEqual({ created: 2, updated: 1, unchanged: 0 })
        expect(await resolveValue(store, 1, 'existing_key')).toBe('updated')
        expect(await resolveValue(store, 1, 'secret_key')).toBe('secret-plain')
        expect(store.docs.get(docId(1, 'secret_key'))?.isEncrypted).toBe(true)
        expect(store.histories.filter((item) => item.operator === 'u1').length).toBe(3)

        const second = await importOptions(store, 1, [
            { key: 'new_key', value: 'new-value', valueType: 'string', group: 'custom', desc: '导入' },
            { key: 'existing_key', value: 'updated', valueType: 'string' },
            { key: 'secret_key', value: '', valueType: 'secret' },
        ])
        expect(second).toEqual({ created: 0, updated: 0, unchanged: 3 })
    })
})
