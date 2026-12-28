/**
 * API 用量统计服务：按 apiPath 聚合操作日志，输出开放端点调用概览。
 * 复用约定：数据来自 operation_log_list 返回的 OperationLogDto 白名单，不引入新表或索引。
 * 关键约束：仅汇总已记录日志，不含敏感字段；按调用数降序并限制返回条数。
 */
import type { OperationLogDto } from '@packages/contracts'

/** 单路径用量统计 */
export interface ApiUsageItem {
    readonly path: string
    readonly count: number
    readonly errorCount: number
}

/** 按 apiPath 聚合调用次数与异常次数 */
export function summarizeApiUsage(logs: readonly OperationLogDto[], limit = 100): ApiUsageItem[] {
    const buckets = new Map<string, ApiUsageItem>()
    for (const log of logs) {
        const path = log.apiPath ?? '(unknown)'
        const current = buckets.get(path) ?? { path, count: 0, errorCount: 0 }
        const isError = log.type === 'error' || log.type === 'security'
        buckets.set(path, {
            path,
            count: current.count + 1,
            errorCount: current.errorCount + (isError ? 1 : 0),
        })
    }
    return [...buckets.values()]
        .sort((left, right) => right.count - left.count || left.path.localeCompare(right.path))
        .slice(0, limit)
}
