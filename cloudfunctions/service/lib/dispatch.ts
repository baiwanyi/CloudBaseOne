/**
 * 通知派发与内部发送：按模板渠道推进记录状态（IN_APP 直达、SUBSCRIBE 调微信订阅消息）。
 * 复用约定：经 ServiceRpc 读写记录与模板，订阅消息发送委托 SubscriptionSender（由路由层按配置注入，未配置为 null）。
 * 关键约束：发送结果写回 SENT/FAILED；单条标记异常计 skipped 不阻塞同批；内部发送命中幂等键不重复发送。
 */
import { ServiceRequestError } from './response'
import { buildSubscribeMessageData, extractSubscribePage, type SubscriptionSender } from './wechat-subscribe'
import type {
    InternalNotifySendInput,
    InternalNotifySendResult,
    NotificationDispatchResult,
    NotificationRecordItem,
    NotifyTemplateItem,
} from '../../../modules/notify/notify.contracts'
import type { ServiceRpc } from './rpc'

const DISPATCH_ERRORS = {
    templateUnavailable: '模板不存在或已停用',
    subscribeUnavailable: '订阅消息通道未配置',
    providerTemplateMissing: '模板未配置服务商模板 ID',
    subscribeFailed: '订阅消息发送失败',
} as const

interface RecordOutcome {
    readonly status: 'SENT' | 'FAILED'
    readonly error: string | null
}

async function resolveOutcome(
    record: NotificationRecordItem,
    template: NotifyTemplateItem | undefined,
    sender: SubscriptionSender | null,
): Promise<RecordOutcome> {
    if (template === undefined || !template.enabled) {
        return { status: 'FAILED', error: DISPATCH_ERRORS.templateUnavailable }
    }
    if (template.channel === 'IN_APP') return { status: 'SENT', error: null }
    if (sender === null) return { status: 'FAILED', error: DISPATCH_ERRORS.subscribeUnavailable }
    const templateId = (template.providerTemplateId ?? '').trim()
    if (templateId.length === 0) return { status: 'FAILED', error: DISPATCH_ERRORS.providerTemplateMissing }
    const result = await sender.send({
        openId: record.recipient,
        templateId,
        page: extractSubscribePage(record.payload),
        data: buildSubscribeMessageData(record.payload),
    })
    if (result.ok) return { status: 'SENT', error: null }
    return { status: 'FAILED', error: result.reason ?? DISPATCH_ERRORS.subscribeFailed }
}

async function markRecord(
    rpc: ServiceRpc,
    tenantId: number,
    id: number,
    status: 'SENT' | 'FAILED',
    error: string | null,
): Promise<boolean> {
    try {
        await rpc.recordMark(tenantId, id, status, error)
        return true
    } catch {
        return false
    }
}

export async function dispatchPendingRecords(
    rpc: ServiceRpc,
    tenantId: number,
    limit: number,
    sender: SubscriptionSender | null = null,
): Promise<NotificationDispatchResult> {
    const [records, templates] = await Promise.all([
        rpc.recordList(tenantId, { page: 1, pageSize: limit, status: 'PENDING' }),
        rpc.templateList(tenantId),
    ])
    const templatesByKey = new Map(templates.items.map((item) => [item.templateKey, item]))
    let sent = 0
    let failed = 0
    let skipped = 0
    for (const record of records.items) {
        const outcome = await resolveOutcome(record, templatesByKey.get(record.templateKey), sender)
        const isMarked = await markRecord(rpc, tenantId, record.id, outcome.status, outcome.error)
        if (!isMarked) {
            skipped += 1
        } else if (outcome.status === 'SENT') {
            sent += 1
        } else {
            failed += 1
        }
    }
    return { processed: records.items.length, sent, failed, skipped }
}

/** 内部发送：先按幂等键建记录（已存在直接返回），新记录立即尝试发送一次并回写结果 */
export async function sendInternalNotification(
    rpc: ServiceRpc,
    tenantId: number,
    input: InternalNotifySendInput,
    sender: SubscriptionSender | null = null,
): Promise<InternalNotifySendResult> {
    const created = await rpc.notifySend(tenantId, {
        bizKey: input.bizKey,
        templateKey: input.templateKey,
        recipient: input.recipient,
        payload: input.payload ?? {},
    })
    if (created.isIdempotent) {
        return { recordId: created.recordId, status: created.status, isIdempotent: true }
    }
    const record = await rpc.recordGet(tenantId, created.recordId)
    if (record === null) {
        throw new ServiceRequestError(503, 'SERVICE_UNAVAILABLE', '通知记录读取失败')
    }
    const templates = await rpc.templateList(tenantId)
    const template = templates.items.find((item) => item.templateKey === record.templateKey)
    const outcome = await resolveOutcome(record, template, sender)
    const isMarked = await markRecord(rpc, tenantId, record.id, outcome.status, outcome.error)
    return {
        recordId: record.id,
        status: isMarked ? outcome.status : record.status,
        isIdempotent: false,
    }
}
