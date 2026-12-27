/**
 * 智能客服管理服务端点：封装题库、会话与消息查询。
 * 复用约定：经 @apps/utils 的 requestWithTenant 访问 /service 管理端点，响应已由 V4 包络解包。
 * 关键约束：仅提供管理只读查询，顾客会话与消息由公开端点处理。
 */
import { requestWithTenant } from '@apps/utils'
import type { CsFaqItem, CsMessageItem, CsSessionItem } from '../../../../cloudfunctions/service/cs.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/service', path, Object.fromEntries(Object.entries(body)))
}

export const csService = {
    faqList: (): Promise<{ items: CsFaqItem[] }> => call('/admin/cs/faq/list'),
    sessions: (): Promise<{ items: CsSessionItem[] }> => call('/admin/cs/sessions'),
    messages: (sessionId: number): Promise<{ items: CsMessageItem[] }> => call('/admin/cs/messages', { sessionId }),
}
