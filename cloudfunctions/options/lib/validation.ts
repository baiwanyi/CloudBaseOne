/**
 * 系统配置校验：键名、值类型与批量入参的纯函数校验。
 * 复用约定：从 webianone-react 的 P0 校验迁移，改为返回错误文案字符串，便于 response 层构造错误类。
 * 关键约束：只做判定不抛异常、不读取运行时环境；值大小按 UTF-8 字节计。
 */
import { OPTION_LIMITS } from './constants'
import { PRESET_BY_KEY } from './presets'
import type { OptionPreset, OptionValueType } from './types'

const KEY_PATTERN = /^[a-z][a-z0-9_]*$/u

/** 校验键名，返回错误文案；合法返回 null */
export function validateOptionKey(key: string): string | null {
    const trimmed = key.trim()
    if (trimmed.length < OPTION_LIMITS.keyMinLength || trimmed.length > OPTION_LIMITS.keyMaxLength) {
        return '配置键名长度不合法'
    }
    if (!KEY_PATTERN.test(trimmed)) {
        return '配置键名只能包含小写字母、数字与下划线，且以字母开头'
    }
    if (!PRESET_BY_KEY.has(trimmed)) {
        return '配置键名不在预设列表中'
    }
    return null
}

/** 按预设校验配置值，返回错误文案；合法返回 null */
export function validateOptionValue(value: string, preset: OptionPreset): string | null {
    const trimmed = value.trim()
    if (trimmed.length === 0) return '配置值不能为空'
    if (Buffer.byteLength(value, 'utf8') > OPTION_LIMITS.valueMaxBytes) return '配置值超过大小上限'
    if (preset.candidates && !preset.candidates.includes(trimmed)) return '配置值不在可选参数中'
    const numberTypes: readonly OptionValueType[] = ['number']
    const booleanTypes: readonly OptionValueType[] = ['boolean']
    if (numberTypes.includes(preset.valueType) && !Number.isFinite(Number(trimmed))) return '配置值须为有效数字'
    if (booleanTypes.includes(preset.valueType) && trimmed !== 'true' && trimmed !== 'false') {
        return '配置值须为 true 或 false'
    }
    return null
}

/** 校验批量键集合：数量上限且无重复 */
export function validateBatchKeys(keys: readonly string[]): string | null {
    if (keys.length === 0 || keys.length > OPTION_LIMITS.batchKeysMax) return '批量键名数量不合法'
    if (new Set(keys).size !== keys.length) return '批量键名存在重复'
    return null
}
