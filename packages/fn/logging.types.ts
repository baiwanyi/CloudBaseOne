/**
 * 日志与审计共享类型：系统日志分类、记录结构、失败队列条目与完成钩子入参。
 * 复用约定：完成钩子入参直接复用框架 CompletionInput，由各云函数注入作用域取值器。
 * 关键约束：所有记录不得含请求体、响应体、令牌或密钥原文；before/after 仅承载业务显式提供的脱敏摘要。
 */
import type { DispatchResult, RequestScopeBase } from 'cloudfunctionone/runtime/middleware'

export type SystemLogType = 'operation' | 'error' | 'security'

export interface LogRecord {
    readonly type: SystemLogType
    readonly requestId: string
    readonly tenantId: number | null
    readonly uid: string | null
    readonly module: string
    readonly action: string
    readonly targetId: string | null
    readonly route: string
    readonly method: string
    readonly path: string
    readonly ip: string | null
    readonly status: number
    readonly durationMs: number
    readonly message: string | null
    readonly before?: unknown
    readonly after?: unknown
    readonly timestamp: number
}

export interface FailedLogEntry {
    readonly requestId: string
    readonly kind: string
    readonly payload: Record<string, unknown>
    readonly reason: string
    readonly failedAt: number
}

export interface LogSink {
    readonly write: (record: LogRecord) => Promise<void>
    readonly writeFailure: (entry: FailedLogEntry) => Promise<void>
}

export interface CompletionLogContext {
    readonly scope: RequestScopeBase
    readonly result: DispatchResult<unknown>
    readonly method: string
    readonly path: string
    readonly durationMs: number
    readonly action: string | null
    readonly uid: string | null
    readonly tenantId: number | null
    readonly authMode: string | null
    /** 业务显式提供的日志摘要；省略时由中间件按类型生成 */
    readonly message?: string | null
    /** 业务显式提供的变更前对象；仅接受普通对象，写入前脱敏并掩码 */
    readonly before?: unknown
    /** 业务显式提供的变更后对象；仅接受普通对象，写入前脱敏并掩码 */
    readonly after?: unknown
}
