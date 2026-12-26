/**
 * 系统配置默认值播种：把预设中带默认值的项写入指定租户。
 * 复用约定：读取本函数预设的 defaultValue 与元数据，经存储层写入，与运行时同一数据模型。
 * 关键约束：幂等写入，已存在键不覆盖；encrypt 项无默认值不参与播种，避免明文落库。
 */
import { CONFIG_PRESETS } from './presets'
import type { OptionsStore } from './store'
import type { OptionDoc } from './types'

export interface SeedResult {
    created: number
    skipped: number
}

export async function seedOptions(
    store: OptionsStore,
    tenantId: number,
    now: number = Date.now(),
): Promise<SeedResult> {
    let created = 0
    let skipped = 0
    for (const preset of CONFIG_PRESETS) {
        if (preset.defaultValue === undefined || preset.encrypt) continue
        const existing = await store.getDoc(tenantId, preset.key)
        if (existing !== null) {
            skipped += 1
            continue
        }
        const doc: OptionDoc = {
            key: preset.key,
            value: preset.defaultValue,
            type: preset.valueType,
            group: preset.group,
            desc: preset.desc,
            ...(preset.defaultValue === undefined ? {} : { defaultValue: preset.defaultValue }),
            ...(preset.candidates === undefined ? {} : { candidates: preset.candidates }),
            status: 1,
            isEncrypted: false,
            isSystem: true,
            version: 1,
            tenantId,
            createdAt: now,
            updatedAt: now,
        }
        const didInsert = await store.insertDoc(doc, 'seed')
        if (didInsert) created += 1
        else skipped += 1
    }
    return { created, skipped }
}
