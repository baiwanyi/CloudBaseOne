/**
 * 完成钩子编排：请求日志与配置写操作的审计落库。
 * 复用约定：审计经 audit.service，失败由 runtime 的 runSideEffectSafely 降级，不阻断响应。
 * 关键约束：只记录动作与键名，不记录配置值或密钥；审计在响应前完成，避免实例冻结丢日志。
 */
import { runSideEffectSafely, sanitizeText } from 'cloudfunctionone/runtime/middleware'
import { writeAudit } from './audit.service'
import { getStore } from './store'
import type { OptionsScope } from '../middleware'

const WRITE_ACTIONS: ReadonlySet<string> = new Set([
    'admin.options.create',
    'admin.options.update',
    'admin.options.delete',
    'admin.options.toggleStatus',
])

export interface CompletionInput {
    readonly scope: OptionsScope
    readonly status: number
    readonly ok: boolean
    readonly durationMs: number
    readonly method: string
    readonly path: string
}

export async function runCompletion(input: CompletionInput): Promise<void> {
    const { scope, status, ok: isOk, durationMs, method, path } = input
    // 控制台请求日志：结构化单行，不落库、不含配置值
    console.info(JSON.stringify({
        requestId: scope.requestId,
        action: scope.action,
        method,
        path: sanitizeText(path, 200),
        status,
        ok: isOk,
        durationMs,
        tenantId: scope.tenantId,
        authMode: scope.authMode,
    }))
    if (WRITE_ACTIONS.has(scope.action)) {
        await runSideEffectSafely('options.audit', async () => {
            await writeAudit(getStore(), {
                requestId: scope.requestId,
                tenantId: scope.tenantId ?? '',
                action: scope.action,
                key: scope.auditKey,
                status,
                clientIp: scope.clientIp,
                at: Date.now(),
            })
        })
    }
}
