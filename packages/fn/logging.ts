/**
 * 日志编排与脱敏：完成钩子分流、路由解析、敏感字段清洗与失败队列旁路。
 * 复用约定：复用框架 sanitizeText / runSideEffectSafely / sha256Hex，存储由调用方注入 LogSink。
 * 关键约束：只处理标量摘要与显式提供的脱敏对象，禁止读取请求体与响应体；写入异常不得影响业务响应。
 */
import {
    runSideEffectSafely,
    sanitizeText,
    sha256Hex,
} from 'cloudfunctionone/runtime/middleware'
import { LOG_LIMITS } from './logging.constants'
import type {
    CompletionLogContext,
    FailedLogEntry,
    LogRecord,
    LogSink,
    SystemLogType,
} from './logging.types'

const MUTATING_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const SENSITIVE_KEY_RE = /password|passwd|token|secret|api_?key|authorization|session_?key|encrypted_?data|openid|unionid|phone_?number|ticket|credential|cookie/iu
/** 自由文本中的 Bearer、敏感键值与 JWT 片段；敏感键复用了对象脱敏的同一口径 */
const SENSITIVE_TEXT_RE = new RegExp(
    `(Bearer\\s+)[^\\s,;"'&]+|(?:${SENSITIVE_KEY_RE.source})\\s*[:=]\\s*[^\\s,;"'&]+|eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`,
    'giu',
)

const REDACTED = '[redacted]'

/** 将异常或自由文本归一化为可日志输出的脱敏摘要：遮盖凭据片段、净化控制字符并限长 */
export function redactErrorText(error: unknown, maxLength: number = LOG_LIMITS.textMaxLength): string {
    const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    const redacted = raw.replace(SENSITIVE_TEXT_RE, (_match, bearerPrefix?: string): string =>
        bearerPrefix !== undefined ? `${bearerPrefix}${REDACTED}` : REDACTED)
    return sanitizeText(redacted, maxLength)
}

/** 按作用域生成平台允许的文档主键字符：仅 [A-Za-z0-9_-] */
export function normalizeScopeKey(raw: string): string {
    return sha256Hex(raw).slice(0, 64)
}

/** 递归清洗对象摘要：敏感键置 [redacted]，超深或超长文本截断 */
export function redactSensitive(value: unknown, depth = 0): unknown {
    if (depth > LOG_LIMITS.redactDepth) return REDACTED
    if (typeof value === 'string') {
        return sanitizeText(value, LOG_LIMITS.textMaxLength)
    }
    if (value === null || typeof value !== 'object') return value
    if (Array.isArray(value)) {
        return value.map((item) => redactSensitive(item, depth + 1))
    }
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
        if (SENSITIVE_KEY_RE.test(key)) {
            result[key] = REDACTED
            continue
        }
        if (typeof item === 'string' && item.length > LOG_LIMITS.redactStringMaxLength) {
            result[key] = sanitizeText(item, LOG_LIMITS.redactStringMaxLength)
            continue
        }
        result[key] = redactSensitive(item, depth + 1)
    }
    return result
}

/** 从归一化路径解析模块、动作与资源 ID；仅处理路径字符串，不读取请求体 */
export function parseRoutePath(method: string, path: string): {
    readonly module: string
    readonly action: string
    readonly targetId: string | null
} {
    const segments = path.split('?')[0]?.split('/').filter((part) => part.length > 0) ?? []
    const module = segments[0] ?? 'root'
    const last = segments[segments.length - 1] ?? ''
    const isResourceId = /^\d+$/u.test(last) || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/iu.test(last)
    const action = isResourceId ? (segments[segments.length - 2] ?? module) : (last || method.toLowerCase())
    return { module, action, targetId: isResourceId ? last : null }
}

/** 判断 V4 包络是否成功：成功带 result，失败带 code */
function isSuccessPayload(payload: unknown): boolean {
    if (typeof payload !== 'object' || payload === null) return false
    return !('code' in payload)
}

/** 按请求结果分流落库日志类型：5xx 记错误、401/403/429 记安全、写操作成功记操作，其余只输出摘要 */
export function resolveLogTypes(
    method: string,
    status: number,
    ok: boolean,
    path: string,
    skipPaths: readonly string[],
): readonly SystemLogType[] {
    if (status >= 500) return ['error']
    if (status === 401 || status === 403 || status === 429) return ['security']
    if (MUTATING_METHODS.has(method) && status < 400 && ok && !skipPaths.includes(path)) return ['operation']
    return []
}

/** 输出单行 JSON 请求摘要：仅标量字段，供 CLS info 级采集 */
function writeSummary(input: CompletionLogContext, ok: boolean): void {
    console.info(JSON.stringify({
        requestId: input.scope.requestId,
        action: input.action === null ? null : sanitizeText(input.action, LOG_LIMITS.textMaxLength),
        method: input.method,
        path: sanitizeText(input.path, LOG_LIMITS.textMaxLength),
        status: input.result.status,
        ok,
        durationMs: input.durationMs,
        tenantId: input.tenantId === null ? null : sanitizeText(String(input.tenantId), 64),
        uid: input.uid === null ? null : sanitizeText(input.uid, 64),
        clientIp: input.scope.clientIp === null ? null : sanitizeText(input.scope.clientIp, 64),
        authMode: input.authMode === null ? null : sanitizeText(input.authMode, 32),
    }))
}

/** 构造日志失败队列条目 */
function toFailedEntry(input: CompletionLogContext, kind: string, error: unknown): FailedLogEntry {
    const rawMessage = error instanceof Error ? error.message : String(error)
    const code: unknown = typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined
    const codeText = typeof code === 'string' || typeof code === 'number' ? `${String(code)} ` : ''
    return {
        requestId: input.scope.requestId,
        kind,
        payload: {
            method: input.method,
            path: sanitizeText(input.path, LOG_LIMITS.textMaxLength),
            status: input.result.status,
        },
        reason: sanitizeText(`${codeText}${rawMessage}`, LOG_LIMITS.textMaxLength),
        failedAt: Date.now(),
    }
}

/**
 * 完成钩子统一日志编排：输出请求摘要并按类型旁路落库。
 * 日志写入异常只降级到失败队列与 info 级摘要，绝不阻断已生成的业务响应。
 */
export async function runCompletionLog(
    input: CompletionLogContext,
    sink: LogSink,
    skipPaths: readonly string[] = [],
): Promise<void> {
    const isOk = isSuccessPayload(input.result.payload)
    writeSummary(input, isOk)

    try {
        const route = parseRoutePath(input.method, input.path)
        const types = resolveLogTypes(input.method, input.result.status, isOk, input.path, skipPaths)
        const timestamp = Date.now()
        for (const type of types) {
            const record: LogRecord = {
                type,
                requestId: input.scope.requestId,
                tenantId: input.tenantId,
                uid: input.uid === null ? null : sanitizeText(input.uid, 64),
                module: route.module,
                action: input.action ?? route.action,
                targetId: route.targetId,
                route: `${input.method} ${sanitizeText(input.path, LOG_LIMITS.textMaxLength)}`,
                method: input.method,
                path: sanitizeText(input.path, LOG_LIMITS.textMaxLength),
                ip: input.scope.clientIp === null ? null : sanitizeText(input.scope.clientIp, 64),
                status: input.result.status,
                durationMs: input.durationMs,
                message: input.message ?? null,
                ...(input.before === undefined ? {} : { before: input.before }),
                ...(input.after === undefined ? {} : { after: input.after }),
                timestamp,
            }
            await sink.write(record)
        }
    } catch (error) {
        const entry = toFailedEntry(input, 'completion_log', error)
        console.info(JSON.stringify({ '[logging]': '日志落库失败', ...entry }))
        await runSideEffectSafely('logging.failed_queue', async () => {
            await sink.writeFailure(entry)
        }, true)
    }
}
