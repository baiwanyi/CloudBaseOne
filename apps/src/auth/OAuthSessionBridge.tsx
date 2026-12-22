/**
 * OAuth 会话桥接：第三方回调后把 SDK 会话换成业务会话并安全跳转。
 * 复用约定：监听 onAuthStateChange 的 SIGNED_IN，换票复用 authService.cloudbaseLogin 与统一会话缓存。
 * 关键约束：仅在 URL 带回调参数且存在待换票上下文时换票；按官方回调约定检查 info.error；
 * 上下文取后即清除防重复；映射失败保留登录页由用户重试。
 */
'use client'

import { useEffect, useRef, type ReactElement } from 'react'
import { setUserInfo } from '@apps/auth/session'
import { useAuth } from '@apps/cloudbase'
import { authService } from '@apps/services'
import { setCsrfToken } from '@apps/utils'
import { hasOAuthCallback, takeOAuthContext } from './oauth-bridge.logic'

/** 挂载一次即可：OAuth 回调后建立业务会话，普通访问无操作数 */
export function OAuthSessionBridge(): ReactElement | null {
    const auth = useAuth()
    const bridgedRef = useRef(false)

    useEffect(() => {
        if (!hasOAuthCallback(window.location.search)) return
        if (bridgedRef.current) return

        const context = takeOAuthContext(window.sessionStorage)
        if (context === null) return

        const { data } = auth.onAuthStateChange((event, session, info) => {
            if (event !== 'SIGNED_IN' || session === null || info?.error || bridgedRef.current) return
            bridgedRef.current = true
            const uid = session.user?.id
            const redirectTo = context.redirectTo
            window.history.replaceState(null, '', window.location.pathname)
            void (async (): Promise<void> => {
                try {
                    const result = await authService.cloudbaseLogin(
                        { uid, provider: context.provider },
                        session.access_token,
                    )
                    if (result.csrfToken.length > 0) setCsrfToken(result.csrfToken)
                    setUserInfo({ ...result.user })
                    window.location.assign(redirectTo)
                } catch {
                    bridgedRef.current = false
                }
            })()
        })
        return () => data.subscription.unsubscribe()
    }, [auth])

    return null
}
