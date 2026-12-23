/**
 * OAuth 回调桥接纯逻辑：判定回调参数、读写待换票上下文与安全跳转目标。
 * 复用约定：只处理字符串与存储读写，不依赖 React 与 SDK，便于单测覆盖。
 * 关键约束：redirect_to 仅接受站内绝对路径，防开放重定向；上下文读取后即清除，防重复换票。
 */
import { ROUTES } from '@apps/utils'

/** OAuth 回调上下文中转键 */
export const OAUTH_CONTEXT_KEY = 'cloudbaseone_oauth_context'

/** 待换票上下文：provider 与登录后跳转目标 */
export interface OAuthContext {
    provider: string
    redirectTo: string
}

/** 判定 URL 是否带 OAuth 回调参数（code 与 state 同时存在） */
export function hasOAuthCallback(search: string): boolean {
    const params = new URLSearchParams(search)
    return params.has('code') && params.has('state')
}

/** 检查跳转目标是否包含反斜杠或控制字符，避免浏览器按协议规则归一为外链 */
function hasUnsafeRedirectChar(value: string): boolean {
    return Array.from(value).some((ch) => {
        const code = ch.codePointAt(0) ?? 0
        return ch === '\\' || code <= 0x1f || code === 0x7f
    })
}

/** 安全跳转目标：仅接受与当前页面同源的站内绝对路径，拒绝反斜杠与控制字符，防开放重定向 */
export function safeRedirectTarget(raw: string | null): string {
    if (raw === null || !raw.startsWith('/') || raw.startsWith('//')) return ROUTES.HOME
    if (hasUnsafeRedirectChar(raw)) return ROUTES.HOME
    const origin = typeof window === 'undefined' ? 'https://same-origin.invalid' : window.location.origin
    try {
        const resolved = new URL(raw, origin)
        return resolved.origin === origin ? `${resolved.pathname}${resolved.search}${resolved.hash}` : ROUTES.HOME
    } catch {
        return ROUTES.HOME
    }
}

/** 写入待换票上下文（跳转第三方前调用） */
export function saveOAuthContext(storage: Storage, provider: string, redirectTo: string): void {
    const context: OAuthContext = { provider, redirectTo }
    storage.setItem(OAUTH_CONTEXT_KEY, JSON.stringify(context))
}

/** 读取并清除待换票上下文；无有效上下文时返回 null */
export function takeOAuthContext(storage: Storage): OAuthContext | null {
    const raw = storage.getItem(OAUTH_CONTEXT_KEY)
    if (raw === null) return null
    storage.removeItem(OAUTH_CONTEXT_KEY)
    try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null) return null
        const record = parsed as Record<string, unknown>
        const provider = record['provider']
        const redirectTo = record['redirectTo']
        if (typeof provider !== 'string' || provider.length === 0) return null
        if (typeof redirectTo !== 'string') return null
        return { provider, redirectTo: safeRedirectTarget(redirectTo) }
    } catch {
        return null
    }
}
