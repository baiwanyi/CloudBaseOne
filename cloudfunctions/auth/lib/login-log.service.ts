/**
 * 登录日志与告警：把成功、失败登录及 IP 异常告警写入文档库。
 * 复用约定：复用 @packages/fn 的集合常量、作用域主键规范化与 createLazyApp，写入失败由 runSideEffectSafely 降级。
 * 关键约束：userAgent 与上报文本须清洗控制字符与换行防日志注入；告警主键仅取规范化 IP 摘要；日志写入不阻断登录流程。
 */
import { runSideEffectSafely, sanitizeText } from 'cloudfunctionone/runtime/middleware'
import { DatabaseService, isRecord } from 'cloudsdkone'
import {
    LOG_COLLECTIONS,
    LOG_LIMITS,
    createLazyApp,
    normalizeScopeKey,
    type CloudBaseAppConfig,
    type LazyApp,
    type LoginAlertRecord,
    type LoginLogRecord,
} from '@packages/fn'

export type LoginLogInput = Omit<LoginLogRecord, 'requestId' | 'timestamp'>

let lazyApp: LazyApp | null = null

function getDatabase(config: () => CloudBaseAppConfig): DatabaseService {
    if (lazyApp === null) lazyApp = createLazyApp(config)
    return lazyApp.getDatabase()
}

function isCollectionMissingError(error: unknown): boolean {
    const code = isRecord(error) ? Reflect.get(error, 'code') : undefined
    const data = isRecord(error) ? Reflect.get(error, 'data') : undefined
    const dataCode = isRecord(data) ? Reflect.get(data, 'code') : undefined
    const codeText = [code, dataCode]
        .filter((item): item is string => typeof item === 'string')
        .join(' ')
        .toUpperCase()
    const message = error instanceof Error ? error.message : ''
    return (
        codeText.includes('COLLECTION_NOT_EXIST') ||
        codeText.includes('TABLE_NOT_EXIST') ||
        /db or table not exist|collection.*not exist|table not exist/iu.test(message)
    )
}

function isTableExistsError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    return /table\s+exist|already\s+exist|已存在/iu.test(message)
}

function cleanText(value: string | null, maxLength: number): string | null {
    if (value === null) return null
    const cleaned = sanitizeText(value.split('?')[0] ?? '', maxLength)
    return cleaned.length > 0 ? cleaned : null
}

/** 写入一条登录日志，失败只降级并输出 info 级摘要 */
export async function recordLoginLog(
    config: () => CloudBaseAppConfig,
    requestId: string,
    input: LoginLogInput,
): Promise<void> {
    await runSideEffectSafely(
        'auth.login_log',
        async () => {
            const database = getDatabase(config)
            const timestamp = Date.now()
            const doc = {
                // requestId 仅 32 位随机，附加写入时间避免同日高流量下主键碰撞丢日志
                _id: `login_${requestId}_${timestamp}`,
                requestId,
                username: cleanText(input.username, 128),
                uid: cleanText(input.uid, 128),
                clientIp: cleanText(input.clientIp, 64),
                userAgent: cleanText(input.userAgent, LOG_LIMITS.userAgentMaxLength),
                deviceFingerprint: cleanText(input.deviceFingerprint, 128),
                status: input.status,
                failureReason: cleanText(input.failureReason, 64),
                provider: cleanText(input.provider, 64),
                timestamp,
                _expireAt: timestamp + LOG_LIMITS.operationRetentionMs,
            }
            const write = async (): Promise<void> => {
                await database.collection(LOG_COLLECTIONS.loginLogs).add(doc)
            }
            try {
                await write()
            } catch (error) {
                if (!isCollectionMissingError(error)) throw error
                try {
                    await database.createCollection(LOG_COLLECTIONS.loginLogs)
                } catch (createError) {
                    if (!isTableExistsError(createError)) throw createError
                }
                await write()
            }
        },
        true,
    )
}

/** 写入一条 IP 告警，1 小时后自动过期；失败只降级 */
export async function raiseLoginAlert(
    config: () => CloudBaseAppConfig,
    input: Omit<LoginAlertRecord, 'timestamp'>,
): Promise<void> {
    await runSideEffectSafely(
        'auth.login_alert',
        async () => {
            const database = getDatabase(config)
            const timestamp = Date.now()
            const key = normalizeScopeKey(input.key)
            const doc = {
                dimension: 'ip',
                key,
                reason: cleanText(input.reason, 128) ?? 'ip_blocked',
                clientIp: cleanText(input.clientIp, 64),
                username: cleanText(input.username, 128),
                timestamp,
                _expireAt: timestamp + LOG_LIMITS.loginAlertRetentionMs,
            }
            const write = async (): Promise<void> => {
                // set 为 upsert：同一 IP 再次封禁时更新告警时间与过期时间，不因固定主键冲突丢失
                await database.collection(LOG_COLLECTIONS.loginAlerts).doc(`alert_${key}`).set(doc)
            }
            try {
                await write()
            } catch (error) {
                if (!isCollectionMissingError(error)) throw error
                try {
                    await database.createCollection(LOG_COLLECTIONS.loginAlerts)
                } catch (createError) {
                    if (!isTableExistsError(createError)) throw createError
                }
                await write()
            }
        },
        true,
    )
}
