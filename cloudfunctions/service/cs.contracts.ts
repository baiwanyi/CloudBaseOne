/**
 * 智能客服契约：声明题库、会话三级路由与消息端点及 DTO。
 * 复用约定：本模块只含类型与常量，端点路径含 /service 网关前缀；由 cloudfunctions/service 与 Web 端共用。
 * 关键约束：路由级别 FAQ → AI → 人工由服务端重算，未配置 AI 时留痕并转人工。
 */

/** 智能客服端点 */
export const CsEndpoint = {
    PUBLIC_SESSION_OPEN: '/service/public/cs/session/open',
    PUBLIC_MESSAGE_APPEND: '/service/public/cs/message/append',
    ADMIN_FAQ_LIST: '/service/admin/cs/faq/list',
    ADMIN_SESSIONS: '/service/admin/cs/sessions',
    ADMIN_MESSAGES: '/service/admin/cs/messages',
    INTERNAL_FAQ_UPSERT: '/service/internal/cs/faq/upsert',
} as const

/** 三级路由级别 */
export type CsRouteLevel = 'FAQ' | 'AI' | 'HUMAN'

/** 会话状态：开放 / 已转人工 / 已关闭 */
export type CsSessionStatus = 0 | 1 | 2

/** 题库项 */
export interface CsFaqItem {
    id: number
    question: string
    answer: string
    keywords: unknown[]
    status: 0 | 1
    hitCount: number
}

/** 会话项 */
export interface CsSessionItem {
    id: number
    customerId: number | null
    channel: 'MINI_PROGRAM' | 'WEB' | 'WECHAT_CS'
    status: CsSessionStatus
    routeLevel: CsRouteLevel
    createdAt: string
}

/** 消息项 */
export interface CsMessageItem {
    id: number
    sender: 'CUSTOMER' | 'BOT' | 'AGENT'
    content: string
    routeLevel: CsRouteLevel
    createdAt: string
}
