/**
 * 定时任务云函数入口：经 HTTP /jobs/internal/run 供外部调度触发五项任务。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；RPC 经 RdbService GATEWAY 调用。
 * 关键约束：单任务失败以 info 级输出摘要并继续执行，保证 CLS 可观测；仅接受内部密钥调用。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import { createRequestId, type DispatchResult, type HttpResponse } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { API_SECURITY_HEADERS, createLogSink, readHttpPath, runCompletionLog, withPath, withRequestIdHeader } from '@packages/fn'
import { getConfig, type JobsConfig } from './lib/config'
import { failResult, normalizeRouteError, okResult, type JobsPayload } from './lib/response'
import { createJobsScope, internalGuard, type JobsScope } from './middleware'

export type RpcCaller = (fn: string, args: Record<string, unknown>) => Promise<unknown>

export interface JobResult {
    name: string
    ok: boolean
    reason: string | null
}

export interface JobTask {
    name: string
    fn: string
    args: (tenantId: number, now: Date) => Record<string, unknown>
}

const DAY_MS = 24 * 60 * 60 * 1000

function utcDate(date: Date): string {
    return date.toISOString().slice(0, 10)
}

export const JOB_TASKS: readonly JobTask[] = [
    {
        name: 'dailyStatsSnapshot',
        fn: 'daily_stats_snapshot',
        args: (tenantId, now) => ({ p_tenant_id: tenantId, p_date: utcDate(new Date(now.getTime() - DAY_MS)) }),
    },
    {
        name: 'forecastSnapshotGenerate',
        fn: 'forecast_snapshot_generate',
        args: (tenantId, now) => ({
            p_tenant_id: tenantId,
            p_forecast_date: utcDate(new Date(now.getTime() + DAY_MS)),
            p_horizon_days: 7,
        }),
    },
    { name: 'memberPointExpire', fn: 'member_point_expire', args: (tenantId) => ({ p_tenant_id: tenantId, p_limit: 100 }) },
    { name: 'couponExpire', fn: 'coupon_expire', args: (tenantId) => ({ p_tenant_id: tenantId, p_limit: 100 }) },
    { name: 'offlineDraftList', fn: 'offline_draft_list', args: (tenantId) => ({ p_tenant_id: tenantId, p_limit: 50 }) },
]

/** 创建定时任务执行器：逐项调用 RPC 并汇总成功/失败摘要 */
export function createJobsRunner(call: RpcCaller, config: JobsConfig): () => Promise<{ results: JobResult[] }> {
    return async (): Promise<{ results: JobResult[] }> => {
        const now = new Date()
        const results: JobResult[] = []
        for (const task of JOB_TASKS) {
            try {
                await call(task.fn, task.args(config.tenantId, now))
                results.push({ name: task.name, ok: true, reason: null })
            } catch (error) {
                const reason = error instanceof Error ? error.message.slice(0, 120) : 'unknown'
                results.push({ name: task.name, ok: false, reason })
                console.info(JSON.stringify({ '[Jobs]': 'task_failed', task: task.name, reason }))
            }
        }
        console.info(JSON.stringify({ '[Jobs]': 'summary', results }))
        return { results }
    }
}

/** 按配置构造 HTTP 路由执行器，避免在模块加载阶段读取环境变量 */
function createRouter(config: JobsConfig): (event: unknown) => Promise<HttpResponse> {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.apiKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    const call: RpcCaller = async (fn, args) => {
        const response = await getRdb().rpc<unknown>(fn, args)
        if (response.error !== null) {
            throw new Error(response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`)
        }
        return response.data
    }
    return defineFunction<JobsScope, JobsPayload>({
        pathPrefix: '/jobs',
        createScope: createJobsScope,
        createRequestId,
        routes: [
            {
                method: 'POST',
                path: '/internal/run',
                guards: [internalGuard],
                handler: async (ctx): Promise<DispatchResult<JobsPayload>> => {
                    ctx.scope.action = 'jobs/internal/run'
                    const result = await createJobsRunner(call, config)()
                    return okResult(ctx.scope, result, 'jobs/internal/run')
                },
            },
        ],
        securityHeaders: API_SECURITY_HEADERS,
        resolveResponseHeaders: withRequestIdHeader,
        onMiss: (ctx, miss): DispatchResult<JobsPayload> => {
            console.info(JSON.stringify({
                '[Jobs]': 'route_miss',
                method: ctx.request.method,
                rawPath: ctx.request.rawPath,
                path: ctx.request.path,
            }))
            return failResult(
                ctx.scope,
                miss.status,
                miss.status === 404 ? 'NOT_FOUND' : 'METHOD_NOT_ALLOWED',
                '路径不存在或方法不允许',
            )
        },
        normalizeError: normalizeRouteError,
        shouldAwaitCompletion: true,
        onCompleted: async (input): Promise<void> => {
            await runCompletionLog(
                {
                    scope: input.scope,
                    result: input.result,
                    method: input.method,
                    path: input.path,
                    durationMs: performance.now() - input.scope.startMono,
                    action: input.scope.action,
                    uid: input.scope.operator,
                    tenantId: config.tenantId,
                    authMode: input.scope.authMode,
                },
                createLogSink(() => ({
                    envId: config.envId,
                    region: config.region,
                    accessKey: config.accessKey,
                })),
            )
        },
    })
}

export async function main(event: unknown): Promise<HttpResponse> {
    return createRouter(getConfig())(withPath(event, readHttpPath(event, '/jobs', ['/internal'])))
}
