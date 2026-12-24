/**
 * OAuth 回调桥接与会话换票：判定回调参数、维护待换票上下文，并在 SDK 登录后建立业务会话并安全跳转。
 * 复用约定：换票复用 authService.cloudbaseLogin 与 session.ts 的会话缓存；纯判定与存储函数同置本模块供单测覆盖。
 * 关键约束：redirect_to 仅接受站内绝对路径；callback state 须与发起时一致；仅在带回调参数且存在上下文时换票，失败清理并回登录页。
 */
'use client'

import { useEffect, useRef, type ReactElement } from 'react'
import { toast } from 'sonner'
import { authService } from '@apps/services'
import { ROUTES, setCsrfToken } from '@apps/utils'
import { useAuth } from './context'
import { setUserInfo } from './session'

/** OAuth 回调上下文中转键 */
export const OAUTH_CONTEXT_KEY = 'cloudbaseone_oauth_context'

/** 待换票上下文：provider、登录后跳转目标与发起时保存的 state */
export interface OAuthContext {
    provider: string
    redirectTo: string
    state: string | null
}

/** 判定 URL 是否带 OAuth 回调参数（code 与 state 同时存在） */
export function hasOAuthCallback(search: string): boolean {
    const params = new URLSearchParams(search)
    return params.has('code') && params.has('state')
}

/** 从完整 OAuth 跳转 URL 中提取 state；非法 URL 或缺失返回 null */
export function extractOAuthState(url: string): string | null {
    try {
        const state = new URL(url).searchParams.get('state')
        return state !== null && state.length > 0 ? state : null
    } catch {
        return null
    }
}

/** 校验回调 state 是否与发起时保存的一致；未保存 state（SDK 未返回）时交由 SDK 校验 */
export function isOAuthStateConsistent(expected: string | null, actual: string | null): boolean {
    if (expected === null) return true
    return actual !== null && actual === expected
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
export function saveOAuthContext(storage: Storage, provider: string, redirectTo: string, state: string | null = null): void {
    const context: OAuthContext = { provider, redirectTo, state }
    storage.setItem(OAUTH_CONTEXT_KEY, JSON.stringify(context))
}

/** 读取待换票上下文而不删除，供回调重试；无有效上下文返回 null */
export function readOAuthContext(storage: Storage): OAuthContext | null {
    const raw = storage.getItem(OAUTH_CONTEXT_KEY)
    if (raw === null) return null
    try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null) return null
        const record = parsed as Record<string, unknown>
        const provider = record['provider']
        const redirectTo = record['redirectTo']
        const stateValue = record['state']
        if (typeof provider !== 'string' || provider.length === 0) return null
        if (typeof redirectTo !== 'string') return null
        const state = typeof stateValue === 'string' && stateValue.length > 0 ? stateValue : null
        return { provider, redirectTo: safeRedirectTarget(redirectTo), state }
    } catch {
        return null
    }
}

/** 清除待换票上下文（换票成功或失败后调用） */
export function clearOAuthContext(storage: Storage): void {
    storage.removeItem(OAUTH_CONTEXT_KEY)
}

/** 清理回调 URL 上的 code/state 参数 */
function clearCallbackSearch(): void {
    window.history.replaceState(null, '', window.location.pathname)
}

/** 失败收尾：清上下文与回调参数，提示并回到登录页供用户重新发起 */
function failOAuthBridge(message: string): void {
    clearOAuthContext(window.sessionStorage)
    clearCallbackSearch()
    toast.error(message)
    window.location.assign(ROUTES.LOGIN)
}

/** 挂载一次即可：OAuth 回调后建立业务会话，普通访问无操作 */
export function OAuthSessionBridge(): ReactElement | null {
    const auth = useAuth()
    const bridgedRef = useRef(false)

    useEffect(() => {
        if (!hasOAuthCallback(window.location.search)) return
        if (bridgedRef.current) return

        const context = readOAuthContext(window.sessionStorage)
        if (context === null) return

        const callbackState = new URLSearchParams(window.location.search).get('state')
        if (!isOAuthStateConsistent(context.state, callbackState)) {
            failOAuthBridge('第三方登录校验失败，请重试')
            return
        }

        const { data } = auth.onAuthStateChange((event, session, info) => {
            if (event !== 'SIGNED_IN' || session === null || info?.error || bridgedRef.current) return
            bridgedRef.current = true
            const uid = typeof session.user?.id === 'string' ? session.user.id : ''
            const redirectTo = context.redirectTo
            void (async (): Promise<void> => {
                try {
                    if (uid.length === 0) throw new Error('CloudBase 未返回有效的用户标识')
                    const result = await authService.cloudbaseLogin(
                        { uid, provider: context.provider },
                        session.access_token,
                    )
                    if (result.csrfToken.length > 0) setCsrfToken(result.csrfToken)
                    setUserInfo({ ...result.user })
                    clearOAuthContext(window.sessionStorage)
                    clearCallbackSearch()
                    window.location.assign(redirectTo)
                } catch {
                    bridgedRef.current = false
                    failOAuthBridge('登录会话建立失败，请重试')
                }
            })()
        })
        return () => data.subscription.unsubscribe()
    }, [auth])

    return null
}
