/**
 * PostgreSQL schema 名称规则：基座与业务模块共用默认值与格式约束。
 * 复用约定：scripts/pg-schema 与 @packages/register 的模块声明校验统一复用本模块，不重复定义格式规则。
 * 关键约束：schema 名仅允许 A-Za-z0-9 且最长 8 位；空值或纯空白视为未配置返回 null，非法非空值立即抛错。
 */

export const DEFAULT_PG_SCHEMA = 'cbos'
export const PG_SCHEMA_PATTERN = /^[A-Za-z0-9]{1,8}$/u

/** 规范化并校验 schema 名：空白输入返回 null，非法值抛出带来源标签的错误 */
export function normalizePgSchema(value: string | null | undefined, label: string): string | null {
    const raw = (value ?? '').trim()
    if (raw === '') return null
    if (!PG_SCHEMA_PATTERN.test(raw)) {
        throw new Error(`${label} 仅允许 A-Za-z0-9，且长度不超过 8 位`)
    }
    return raw
}
