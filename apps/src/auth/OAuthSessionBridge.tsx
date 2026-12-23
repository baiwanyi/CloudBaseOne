/**
 * OAuth 会话桥接：第三方回调后把 SDK 会话换成业务会话并安全跳转。
 * 复用约定：监听 onAuthStateChange 的 SIGNED_IN，换票复用 authService.cloudbaseLogin 与统一会话缓存。
 * 关键约束：仅在 URL 带回调参数且存在待换票上下文时换票；callback state 必须与发起时保存的一致；
 * 上下文与 URL 参数在换票成功后清理，失败时清理并回到登录页提示重试，避免停留在无入口的回调态。
 */
'use client'

import { useEffect, useRef, type ReactElement } from 'react'
import { toast } from 'sonner'
import { setUserInfo } from '@apps/auth/session'
import { useAuth } from '@apps/cloudbase'
import { authService } from '@apps/services'
import { ROUTES, setCsrfToken } from '@apps/utils'
import { clearOAuthContext, hasOAuthCallback, isOAuthStateConsistent, readOAuthContext } from './oauth-bridge.logic'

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
