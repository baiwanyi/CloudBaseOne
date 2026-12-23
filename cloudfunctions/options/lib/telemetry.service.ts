/**
 * 系统配置完成钩子：统一请求日志与配置写操作的审计落库。
 * 复用约定：请求日志经 @cloudbaseone/fn 的 runCompletionLog，配置审计经 audit.service；失败由 runtime 降级。
 * 关键约束：只记录动作与键名，不记录配置值或密钥；审计在响应前完成，避免实例冻结丢日志。
 */
import { createLogSink, runCompletionLog, type CompletionLogContext, type LogSink } from '@cloudbaseone/fn'
import { runSideEffectSafely } from 'cloudfunctionone/runtime/middleware'
import { writeAudit } from './audit.service'
import { getConfig } from './config'
import { getStore } from './store'

const WRITE_ACTIONS: ReadonlySet<string> = new Set([
    'admin.options.create',
    'admin.options.update',
    'admin.options.delete',
    'admin.options.toggleStatus',
])

let sink: LogSink | null = null

function getSink(): LogSink {
    if (sink === null) sink = createLogSink(getConfig)
    return sink
}

export async function runCompletion(input: CompletionLogContext, auditKey: string | null): Promise<void> {
    await runCompletionLog(input, getSink())
    const { scope, result, action, tenantId } = input
    if (action !== null && WRITE_ACTIONS.has(action)) {
        await runSideEffectSafely('options.audit', async () => {
            await writeAudit(getStore(), {
                requestId: scope.requestId,
                tenantId: tenantId ?? '',
                action,
                key: auditKey,
                status: result.status,
                clientIp: scope.clientIp,
                at: Date.now(),
            })
        })
    }
}
