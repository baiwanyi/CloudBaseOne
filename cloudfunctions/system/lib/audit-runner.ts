/**
 * 审计哨兵触发服务：后台页面加载时触发 auditor，按 24 小时节流并记录运行日志。
 * 复用约定：集合名、保留期与节流窗口取自 @packages/fn，会话权限由路由守卫提供。
 * 关键约束：节流以文档库最近一次运行时间为准；运行日志写入文档数据库；失败原因脱敏且不回显密钥。
 */
import { isRecord, sanitizeText } from 'cloudfunctionone/runtime/middleware'
import type { AuditRunResult } from '@packages/contracts'
import { LOG_COLLECTIONS, LOG_LIMITS, createLazyApp, type LazyApp } from '@packages/fn'
import { getConfig } from './config'
import { SystemRequestError } from './response'

/** 判断是否已到达下一次允许执行的时间窗口 */
export function shouldRunAudit(lastRunAt: number | null, now: number): boolean {
    return lastRunAt === null || now - lastRunAt >= LOG_LIMITS.auditIntervalMs
}

/** 查询最近一次运行日志的开始时间 */
async function readLastRunAt(database: ReturnType<LazyApp['getDatabase']>): Promise<number | null> {
    const page = await database
        .collection(LOG_COLLECTIONS.auditRunLogs)
        .where({})
        .orderBy('startedAt', 'desc')
        .limit(1)
        .get()
    const startedAt = page.data[0]?.['startedAt']
    return typeof startedAt === 'number' && Number.isFinite(startedAt) ? startedAt : null
}

/** 触发 auditor 并写入运行日志；未到 24 小时窗口时跳过 */
export async function runAuditorOnce(requestId: string): Promise<AuditRunResult> {
    const config = getConfig()
    if (config.accessKey === null) throw new SystemRequestError(500, 'CONFIG_INVALID', 'CLOUDBASE_APIKEY 未配置')
    const database = createLazyApp(() => config).getDatabase()
    const startedAt = Date.now()
    const lastRunAt = await readLastRunAt(database)
    if (!shouldRunAudit(lastRunAt, startedAt)) {
        return { status: 'skipped', scanned: 0, alerted: false, lastRunAt: lastRunAt ?? startedAt }
    }

    let scanned = 0
    let isAlerted = false
    let reason: string | null = null
    try {
        const response = await fetch(`https://${config.envId}.api.tcloudbasegateway.com/v1/functions/auditor`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${config.accessKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ requestId }),
        })
        if (!response.ok) throw new Error(`auditor 返回 ${String(response.status)}`)
        const payload: unknown = await response.json()
        if (isRecord(payload)) {
            if (typeof payload['scanned'] === 'number' && Number.isFinite(payload['scanned'])) {
                scanned = payload['scanned']
            }
            isAlerted = payload['alerted'] === true
        }
    } catch (error) {
        reason = sanitizeText(error instanceof Error ? error.message : '未知错误', LOG_LIMITS.textMaxLength)
    }

    const finishedAt = Date.now()
    await database.collection(LOG_COLLECTIONS.auditRunLogs).add({
        _id: `audit_run_${requestId}`,
        requestId,
        startedAt,
        finishedAt,
        status: reason === null ? 'executed' : 'failed',
        scanned,
        alerted: isAlerted,
        ...(reason === null ? {} : { reason }),
        _expireAt: finishedAt + LOG_LIMITS.auditRunRetentionMs,
    })

    if (reason !== null) throw new SystemRequestError(502, 'AUDIT_RUN_FAILED', '审计哨兵执行失败')
    return { status: 'executed', scanned, alerted: isAlerted, lastRunAt: startedAt }
}
