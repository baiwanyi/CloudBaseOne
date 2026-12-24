/**
 * 空闲会话超时 Hook：15 分钟无真实交互后登出，提前 60 秒提示。
 * 复用约定：登出同时清理 CloudBase 会话与前端会话缓存，并跳转登录页。
 * 关键约束：仅 click/keydown/scroll/touchstart 视为活跃；后台回前台按真实时间戳补判；
 * 服务端登出异常也必须完成本地清理与跳转，避免空闲超时保护失效。
 */
'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useSafeSignOut } from '@apps/cloudbase'
import { clearAuth } from '@apps/cloudbase/session'
import { authService } from '@apps/services'
import { ROUTES } from '@apps/utils'

const IDLE_TIMEOUT_MS = 15 * 60 * 1000
const WARNING_BEFORE_MS = 60 * 1000
const WARNING_TOAST_ID = 'cloudbaseone-idle-warning'

const logLogoutError = (err: unknown): void => {
    console.warn('[idle-timeout] 登出失败', err)
}

export function useIdleTimeout(): void {
    const navigate = useNavigate()
    const safeSignOut = useSafeSignOut()
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const warningRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const warnedRef = useRef(false)
    const loggingOutRef = useRef(false)
    const lastActivityRef = useRef(-1)

    const logout = useCallback(async () => {
        if (loggingOutRef.current) return
        loggingOutRef.current = true
        try {
            await authService.logout()
        } catch (err) {
            logLogoutError(err)
        }
        try {
            await safeSignOut()
        } catch (err) {
            logLogoutError(err)
        }
        clearAuth()
        toast.error('会话已超时，请重新登录')
        navigate(ROUTES.LOGIN)
    }, [safeSignOut, navigate])

    const keepAlive = useCallback(() => {
        lastActivityRef.current = Date.now()
        if (loggingOutRef.current) {
            if (timerRef.current) clearTimeout(timerRef.current)
            if (warningRef.current) clearTimeout(warningRef.current)
            return
        }
        if (timerRef.current) clearTimeout(timerRef.current)
        if (warningRef.current) clearTimeout(warningRef.current)
        if (warnedRef.current) {
            warnedRef.current = false
            toast.dismiss(WARNING_TOAST_ID)
        }
        warningRef.current = setTimeout(() => {
            warnedRef.current = true
            toast.warning('长时间未操作，即将自动退出', {
                duration: WARNING_BEFORE_MS,
                id: WARNING_TOAST_ID,
            })
        }, IDLE_TIMEOUT_MS - WARNING_BEFORE_MS)
        timerRef.current = setTimeout(() => {
            void logout().catch(logLogoutError)
        }, IDLE_TIMEOUT_MS)
    }, [logout])

    const checkIdleOnVisible = useCallback(() => {
        if (document.visibilityState !== 'visible') return
        if (loggingOutRef.current || lastActivityRef.current < 0) return
        if (Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
            void logout().catch(logLogoutError)
        }
    }, [logout])

    useEffect(() => {
        const events: Array<keyof WindowEventMap> = [
            'click',
            'keydown',
            'scroll',
            'touchstart',
        ]
        events.forEach((event) => {
            window.addEventListener(event, keepAlive, { passive: true })
        })
        document.addEventListener('visibilitychange', checkIdleOnVisible)
        lastActivityRef.current = Date.now()
        keepAlive()

        return () => {
            events.forEach((event) => {
                window.removeEventListener(event, keepAlive)
            })
            document.removeEventListener('visibilitychange', checkIdleOnVisible)
            if (timerRef.current) clearTimeout(timerRef.current)
            if (warningRef.current) clearTimeout(warningRef.current)
            toast.dismiss(WARNING_TOAST_ID)
        }
    }, [keepAlive, checkIdleOnVisible])
}
