/**
 * 通知模块契约：声明通知模板、发送记录与重试的端点、权限码与 DTO。
 * 复用约定：本模块只含类型与常量，端点路径含 /service 网关前缀；由 cloudfunctions/service 与 modules/mall/notify 共用。
 * 关键约束：记录按业务幂等键去重；失败原因仅存归一文本，不返回通道密钥。
 */

/** 通知端点相对路径 */
export const NotifyEndpoint = {
    TEMPLATES_LIST: '/service/notify/templates/list',
    TEMPLATES_UPSERT: '/service/notify/templates/upsert',
    RECORDS_LIST: '/service/notify/records/list',
    RECORDS_RETRY: '/service/notify/records/retry',
    RECORDS_DISPATCH: '/service/notify/records/dispatch',
    INTERNAL_SEND: '/service/internal/notify/send',
} as const

export type NotifyEndpointValue = (typeof NotifyEndpoint)[keyof typeof NotifyEndpoint]

/** 通知模块权限码 */
export const NotifyPermission = {
    READ: 'notify:read',
    UPDATE: 'notify:update',
} as const

/** 通知渠道 */
export type NotifyChannel = 'SUBSCRIBE' | 'IN_APP'

export const NOTIFY_CHANNEL_LABELS: Readonly<Record<NotifyChannel, string>> = {
    SUBSCRIBE: '订阅消息',
    IN_APP: '站内通知',
}

/** 通知记录状态 */
export type NotificationStatus = 'PENDING' | 'SENT' | 'FAILED'

export const NOTIFICATION_STATUS_LABELS: Readonly<Record<NotificationStatus, string>> = {
    PENDING: '待发送',
    SENT: '已发送',
    FAILED: '发送失败',
}

/** 通知模板项 */
export interface NotifyTemplateItem {
    id: number
    templateKey: string
    title: string
    channel: NotifyChannel
    providerTemplateId: string | null
    content: string
    enabled: boolean
    version: number
    createdAt: string
    updatedAt: string
}

/** 模板列表结果 */
export interface NotifyTemplateListResult {
    items: NotifyTemplateItem[]
}

/** 模板保存入参：保存后版本自增 */
export interface NotifyTemplateUpsertInput {
    templateKey: string
    title: string
    channel?: NotifyChannel
    providerTemplateId?: string | null
    content?: string
    enabled?: boolean
}

/** 模板保存结果 */
export interface NotifyTemplateUpsertResult {
    id: number
    templateKey: string
    version: number
    enabled: boolean
    channel: NotifyChannel
}

/** 通知记录项 */
export interface NotificationRecordItem {
    id: number
    bizKey: string
    templateKey: string
    recipient: string
    payload: Record<string, unknown>
    status: NotificationStatus
    retryCount: number
    lastError: string | null
    sentAt: string | null
    createdAt: string
    updatedAt: string
}

/** 通知记录查询入参 */
export interface NotificationRecordListInput {
    page?: number
    pageSize?: number
    status?: NotificationStatus
    keyword?: string
}

/** 通知记录分页结果 */
export interface NotificationRecordListResult {
    items: NotificationRecordItem[]
    total: number
    page: number
    pageSize: number
}

/** 通知记录重试结果 */
export interface NotificationRecordRetryResult {
    id: number
    status: 'PENDING'
    retryCount: number
}

/** 派发待发送记录入参：服务端限定 1~100 条，默认 20 */
export interface NotificationDispatchInput {
    limit?: number
}

/** 派发结果：processed 为本次扫描的待发送记录数 */
export interface NotificationDispatchResult {
    processed: number
    sent: number
    failed: number
    skipped: number
}

/** 内部发送入参：业务幂等键 + 模板标识 + 接收人（openid）+ 模板数据 */
export interface InternalNotifySendInput {
    bizKey: string
    templateKey: string
    recipient: string
    payload?: Record<string, unknown>
}

/** 内部发送结果：幂等命中时 isIdempotent=true 且不重复发送 */
export interface InternalNotifySendResult {
    recordId: number
    status: NotificationStatus
    isIdempotent: boolean
}
