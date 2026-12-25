/**
 * 审计失败队列哨兵：扫描日志落库失败记录并输出 info 级告警摘要。
 * 复用约定：复用 @packages/fn 的集合常量与 createLazyApp；失败原因仅输出脱敏错误码摘要。
 * 关键约束：记录保留不删除，等待人工排查；告警走 info 级 stdout 以匹配 CLS 采集规则。
 */
import { sanitizeText } from 'cloudfunctionone/runtime/middleware'
import { LOG_COLLECTIONS, createLazyApp, readEnvString, type CloudBaseAppConfig } from '@packages/fn'
import { cleanupOrphanMedia } from './lib/media-cleaner'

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
    return { scanned, alerted: isAlerted, orphanDeleted: cleaned.deleted.length }
}
