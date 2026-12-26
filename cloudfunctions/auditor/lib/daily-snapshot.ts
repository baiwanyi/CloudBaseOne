/**
 * 每日快照触发：按配置调用系统函数内部每日快照端点（系统侧检查当日是否已存在 DAILY 快照）。
 * 复用约定：经 SYSTEM_SERVICE_URL 与 SYSTEM_OPS_KEY 组装 Bearer 请求，全局 fetch 5 秒超时中止。
 * 关键约束：未配置地址或密钥时跳过并注明原因；HTTP 失败、超时与网络异常均归一为失败结果，不抛出以免中断清理任务。
 */
export interface DailySnapshotTriggerOptions {
    readonly baseUrl: string | null
    readonly opsKey: string | null
}

export interface DailySnapshotTriggerResult {
    readonly requested: boolean
    readonly created: number
    readonly failed: number
    readonly skipped: boolean
    readonly reason: string | null
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

const TRIGGER_TIMEOUT_MS = 5000

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readCount(raw: Record<string, unknown>, key: string): number {
    const value = raw[key]
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

export async function triggerDailySnapshot(
    options: DailySnapshotTriggerOptions,
    fetcher: Fetcher = globalThis.fetch,
): Promise<DailySnapshotTriggerResult> {
    const baseUrl = options.baseUrl === null ? null : options.baseUrl.replace(/\/+$/u, '')
    if (baseUrl === null || baseUrl.length === 0 || options.opsKey === null || options.opsKey.length === 0) {
        return {
            requested: false,
            created: 0,
            failed: 0,
            skipped: false,
            reason: '未配置 SYSTEM_SERVICE_URL 或 SYSTEM_OPS_KEY',
        }
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TRIGGER_TIMEOUT_MS)
    let response: Response
    try {
        response = await fetcher(`${baseUrl}/system/internal/snapshots/daily`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options.opsKey}` },
            body: '{}',
            signal: controller.signal,
        })
    } catch (error) {
        const reason =
            error instanceof Error && error.name === 'AbortError' ? '每日快照请求超时' : '每日快照请求失败'
        console.info(JSON.stringify({ '[auditor][每日快照]': '触发失败', reason }))
        return { requested: true, created: 0, failed: 1, skipped: false, reason }
    } finally {
        clearTimeout(timer)
    }
    let payload: unknown
    try {
        payload = await response.json()
    } catch {
        payload = null
    }
    if (!response.ok || !isRecord(payload) || !isRecord(payload['result'])) {
        const reason = `每日快照端点返回 HTTP ${response.status}`
        console.info(JSON.stringify({ '[auditor][每日快照]': '触发失败', reason }))
        return { requested: true, created: 0, failed: 1, skipped: false, reason }
    }
    const result = payload['result']
    return {
        requested: true,
        created: readCount(result, 'created'),
        failed: readCount(result, 'failed'),
        skipped: result['skipped'] === true,
        reason: null,
    }
}
