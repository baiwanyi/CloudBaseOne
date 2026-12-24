/**
 * 系统配置校验：键名、值类型与批量入参的纯函数校验。
 * 复用约定：键名与值按运行时规则校验，不依赖初始化预设列表；错误以中文文案返回，由 response 层构造错误类。
 * 关键约束：只做判定不抛异常、不读取运行时环境；值大小按 UTF-8 字节计。
 */
import { OPTION_LIMITS } from './constants'
import type { OptionValueType } from './types'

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
    return null
}

/** 校验配置值，返回错误文案；合法返回 null */
export function validateOptionValue(
    value: string,
    valueType: OptionValueType = 'string',
    candidates?: readonly string[],
): string | null {
    const trimmed = value.trim()
    if (trimmed.length === 0) return '配置值不能为空'
    if (Buffer.byteLength(value, 'utf8') > OPTION_LIMITS.valueMaxBytes) return '配置值超过大小上限'
    if (valueType === 'number') {
        return Number.isFinite(Number(trimmed)) ? null : '配置值须为有效数字'
    }
    if (valueType === 'select') {
        return candidates === undefined || candidates.includes(trimmed) ? null : '配置值不在可选参数中'
    }
    if (valueType === 'multi_select') {
        const items = trimmed.split(',').map((item) => item.trim())
        if (items.some((item) => item.length === 0)) return '多选项不能包含空值'
        if (candidates !== undefined && items.some((item) => !candidates.includes(item))) {
            return '配置值不在可选参数中'
        }
        return null
    }
    return null
}

/** 校验批量键集合：数量上限且无重复 */
export function validateBatchKeys(keys: readonly string[]): string | null {
    if (keys.length === 0 || keys.length > OPTION_LIMITS.batchKeysMax) return '批量键名数量不合法'
    if (new Set(keys).size !== keys.length) return '批量键名存在重复'
    return null
}
