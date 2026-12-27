/**
 * 通知模块服务层：封装通知模板列表/保存、记录查询与失败重试调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /service 端点，响应已由 V4 包络解包。
 * 关键约束：模板保存由服务端做字段校验与版本自增，前端不传 tenantId。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    NotificationDispatchInput,
    NotificationDispatchResult,
    NotificationRecordListInput,
    NotificationRecordListResult,
    NotificationRecordRetryResult,
    NotifyTemplateListResult,
    NotifyTemplateUpsertInput,
    NotifyTemplateUpsertResult,
} from '../../../../cloudfunctions/service/notify.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/service', path, Object.fromEntries(Object.entries(body)))
}

export const notifyService = {
    listTemplates: (): Promise<NotifyTemplateListResult> => call('/notify/templates/list'),
    upsertTemplate: (input: NotifyTemplateUpsertInput): Promise<NotifyTemplateUpsertResult> =>
        call('/notify/templates/upsert', input),
    listRecords: (input: NotificationRecordListInput): Promise<NotificationRecordListResult> =>
        call('/notify/records/list', input),
    retryRecord: (id: number): Promise<NotificationRecordRetryResult> => call('/notify/records/retry', { id }),
    dispatchRecords: (input: NotificationDispatchInput = {}): Promise<NotificationDispatchResult> =>
        call('/notify/records/dispatch', input),
}
