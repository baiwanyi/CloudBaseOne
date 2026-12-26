/**
 * 运维事件任务：扫描日志落库失败队列、清理孤儿媒体与过期运维数据，并按配置触发每日数据快照。
 * 复用约定：复用 @packages/fn 的集合常量与 createLazyApp；每日快照经系统函数内部端点触发，失败不阻断其他任务。
 * 关键约束：失败记录保留不删除等待人工排查；摘要输出走 info 级 stdout 以匹配 CLS 采集规则。
 */
import { sanitizeText } from 'cloudfunctionone/runtime/middleware'
import { LOG_COLLECTIONS, createLazyApp, readEnvString, type CloudBaseAppConfig } from '@packages/fn'
import { triggerDailySnapshot } from './lib/daily-snapshot'
import { cleanupOrphanMedia } from './lib/media-cleaner'
import { cleanupExpiredOperationData } from './lib/ops-cleaner'

const BATCH_SIZE = 100
const ALERT_THRESHOLD = 10

function readConfig(): CloudBaseAppConfig {
    const envId = readEnvString('CLOUDBASE_ENV_ID')
    if (envId === null) throw new Error('缺少 CLOUDBASE_ENV_ID')
    return {
        envId,
        region: readEnvString('CLOUDBASE_REGION'),
        accessKey: readEnvString('CLOUDBASE_APIKEY'),
    }
}

export async function main(): Promise<{
    readonly scanned: number
    readonly alerted: boolean
    readonly orphanDeleted: number
    readonly expiredLogs: number
    readonly expiredSnapshots: number
    readonly dailySnapshot: {
        readonly requested: boolean
        readonly created: number
        readonly failed: number
        readonly skipped: boolean
    }
}> {
    const config = readConfig()
    const database = createLazyApp(readConfig).getDatabase()
    let cursor: string | undefined
    let scanned = 0
    let isAlerted = false

    while (true) {
        const condition = cursor === undefined ? {} : { _id: { $gt: cursor } }
        const page = await database
            .collection(LOG_COLLECTIONS.failedQueue)
            .where(condition)
            .orderBy('failedAt', 'asc')
            .limit(BATCH_SIZE)
            .get()
        if (page.data.length === 0) break
        scanned += page.data.length
        if (scanned >= ALERT_THRESHOLD && !isAlerted) {
            console.info(
                JSON.stringify({
                    '[auditor][告警]': '日志落库失败记录达到阈值',
                    scanned,
                    latestReason: sanitizeText(String(page.data[page.data.length - 1]?.['reason'] ?? ''), 200),
                }),
            )
            isAlerted = true
        }
        if (page.data.length < BATCH_SIZE) break
        const lastId = page.data[page.data.length - 1]?.['_id']
        if (typeof lastId !== 'string' || lastId === cursor) break
        cursor = lastId
    }

    const cleaned = await cleanupOrphanMedia(config)
    const opsCleanup = await cleanupExpiredOperationData(config)
    const daily = await triggerDailySnapshot({
        baseUrl: readEnvString('SYSTEM_SERVICE_URL'),
        opsKey: readEnvString('SYSTEM_OPS_KEY'),
    })
    return {
        scanned,
        alerted: isAlerted,
        orphanDeleted: cleaned.deleted.length,
        expiredLogs: opsCleanup.expiredLogs,
        expiredSnapshots: opsCleanup.expiredSnapshots,
        dailySnapshot: {
            requested: daily.requested,
            created: daily.created,
            failed: daily.failed,
            skipped: daily.skipped,
        },
    }
}
