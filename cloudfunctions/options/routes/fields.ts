/**
 * 请求字段读取：请求体 JSON 与常见字段类型的归一入口。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，与 wechat 的 fields 同构。
 * 关键约束：仅做类型判定与缺省回落；非法 JSON 由 parseJsonObject 抛 400 输入错误。
 */
import { parseJsonObject } from 'cloudbaseone/runtime/middleware'
import { OptionsRequestError } from '../lib/response'

export function readBody(request: { readonly rawBody: string }): Record<string, unknown> {
    return parseJsonObject(request.rawBody)
}

export function readStringField(body: Record<string, unknown>, key: string): string | undefined {
    const value = body[key]
    return typeof value === 'string' ? value : undefined
}

export function requireStringField(body: Record<string, unknown>, key: string): string {
    const value = readStringField(body, key)
    if (value === undefined || value.length === 0) {
        throw new OptionsRequestError(400, 'PARAMS_INVALID', `缺少 ${key}`)
    }
    return value
}

export function readNumberField(body: Record<string, unknown>, key: string): number | undefined {
    const value = body[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function readStringArrayField(body: Record<string, unknown>, key: string): string[] | undefined {
    const value = body[key]
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return undefined
    return value
}
