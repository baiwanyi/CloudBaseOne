/**
 * 定时任务云函数入口：依次执行经营日聚合、预估生成、积分过期、券过期与离线补录扫描。
 * 复用约定：经 CloudBaseApp RdbService 以 GATEWAY 模式调用 PG RPC，单任务失败以 info 级摘要输出并继续。
 * 关键约束：CLS 仅采集 info 级 stdout，异常摘要必须以 info 级输出且在执行结果中可观测。
 */
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { getConfig, type JobsConfig } from './lib/config'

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

let cachedRdb: RdbService | null = null

function getRdb(config: JobsConfig): RdbService {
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

export async function main(_event: unknown): Promise<{ results: JobResult[] }> {
    const config = getConfig()
    const call: RpcCaller = async (fn, args) => {
        const response = await getRdb(config).rpc<unknown>(fn, args)
        if (response.error !== null) {
            throw new Error(response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`)
        }
        return response.data
    }
    return createJobsRunner(call, config)()
}
