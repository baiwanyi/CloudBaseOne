/**
 * 系统配置审计：把写操作写入审计集合，主键取 requestId 保证幂等，带 TTL 过期。
 * 复用约定：数据库访问经 store，集合名与保留期取自 constants；只记录动作与键名，不记录配置值。
 * 关键约束：审计失败只降级不阻断业务（由入口的 runSideEffectSafely 包裹）；绝不写入密钥或配置明文。
 */
import { OPTION_LIMITS } from './constants'
import type { OptionsStore } from './store'

export interface OptionAuditEntry {
    readonly requestId: string
    readonly tenantId: string
    readonly action: string
    readonly key: string | null
    readonly status: number
    readonly clientIp: string | null
    readonly at: number
}

export interface AuditRecord {
    readonly _id: string
    readonly requestId: string
    readonly tenantId: string
    readonly action: string
    readonly key: string | null
    readonly status: number
    readonly clientIp: string | null
    readonly createdAt: number
    readonly expireAt: number
}

/** 审计落库，重复 requestId 不覆盖；返回是否新写入 */
export async function writeAudit(store: OptionsStore, entry: OptionAuditEntry): Promise<boolean> {
    const record: AuditRecord = {
        _id: `audit_${entry.requestId}`,
        requestId: entry.requestId,
        tenantId: entry.tenantId,
        action: entry.action,
        key: entry.key,
        status: entry.status,
        clientIp: entry.clientIp,
        createdAt: entry.at,
        expireAt: entry.at + OPTION_LIMITS.auditRetentionMs,
    }
    return store.insertAudit(record._id, { ...record })
}
