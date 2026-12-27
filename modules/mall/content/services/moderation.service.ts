/**
 * 内容审核服务端点：封装敏感词检测、内容审核队列与风控告警处理。
 * 复用约定：经 @apps/utils 的 requestWithTenant 访问 /content 管理端点，响应已由 V4 包络解包。
 * 关键约束：审核与处理身份由服务端会话推导，本服务不维护认证状态。
 */
import { requestWithTenant } from '@apps/utils'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/content', path, Object.fromEntries(Object.entries(body)))
}

export interface ModerationCheckResult {
    level: 'PASS' | 'REVIEW' | 'BLOCK'
    hits: Array<{ word: string; level: 'BLOCK' | 'REVIEW' }>
}

export interface ModerationAuditItem {
    id: number
    refType: string
    refId: number
    status: 0 | 1 | 2
    submitBy: string | null
    auditBy: string | null
    reason: string | null
    createdAt: string
}

export interface ModerationRiskAlert {
    id: number
    ruleId: number
    subjectType: string
    subjectId: number
    detailJson: Record<string, unknown>
    status: 0 | 1
    handledBy: string | null
    createdAt: string
}

export const moderationService = {
    upsertSensitiveWord: (input: { word: string; level: 'BLOCK' | 'REVIEW' }) =>
        call<{ id: number; word: string; level: string }>('/admin/sensitive/upsert', input),
    checkSensitiveText: (text: string) => call<ModerationCheckResult>('/admin/sensitive/check', { text }),
    listAudits: (input: { status?: 0 | 1 | 2 } = {}) =>
        call<{ items: ModerationAuditItem[]; total: number }>('/admin/audit/list', input),
    decideAudit: (input: { id: number; status: 1 | 2; reason?: string | null }) =>
        call<{ id: number; status: number }>('/admin/audit/decide', input),
    listRiskAlerts: (input: { status?: 0 | 1 } = {}) =>
        call<{ items: ModerationRiskAlert[]; total: number }>('/admin/risk/alerts', input),
    handleRiskAlert: (id: number) => call<{ id: number; status: number }>('/admin/risk/alerts/handle', { id }),
}
