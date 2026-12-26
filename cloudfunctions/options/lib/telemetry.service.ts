/**
 * 系统配置完成钩子：统一输出请求摘要日志。
 * 复用约定：请求日志经 @packages/fn 的 runCompletionLog 与 createLogSink；配置写历史由 PG RPC 事务内写入。
 * 关键约束：只记录请求摘要与动作，不记录配置值与密钥；日志写出失败降级不阻断响应。
 */
import { createLogSink, runCompletionLog, type CompletionLogContext, type LogSink } from '@packages/fn'
import { getConfig } from './config'

let sink: LogSink | null = null

function getSink(): LogSink {
    if (sink === null) sink = createLogSink(getConfig)
    return sink
}

export async function runCompletion(input: CompletionLogContext): Promise<void> {
    await runCompletionLog(input, getSink())
}
