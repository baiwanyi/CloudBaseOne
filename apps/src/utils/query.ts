/**
 * 查询串辅助：按显式白名单条目序列化 GET 查询参数。
 * 复用约定：登录日志与系统日志服务共享本模块，空字符串与未定义值自动跳过。
 * 关键约束：只接受调用方传入的白名单条目，禁止遍历任意对象，避免额外字段泄漏到 URL。
 */

/** 单条查询参数：值为空字符串、非有限数字或 undefined 时跳过 */
export type QueryEntry = readonly [key: string, value: string | number | undefined]

/** 序列化查询串；无有效条目时返回空串，否则返回以 ? 开头的查询串 */
export function buildQuery(entries: readonly QueryEntry[]): string {
    const search = new URLSearchParams()
    for (const [key, value] of entries) {
        if ((typeof value === 'string' && value !== '') || (typeof value === 'number' && Number.isFinite(value))) {
            search.set(key, String(value))
        }
    }
    const text = search.toString()
    return text.length > 0 ? `?${text}` : ''
}
