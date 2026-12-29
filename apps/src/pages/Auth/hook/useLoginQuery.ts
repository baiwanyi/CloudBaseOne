/**
 * 登录表单状态 Hook：集中登录模式、输入值、发码倒计时与设备指纹读取。
 * 复用约定：仅维护本地表单与只读派生状态，由组合器注入 useLoginMutations 完成认证写操作。
 * 关键约束：不含任何写请求或缓存失效；redirect_to 仅接受站内路径；设备指纹异步生成须在卸载后停止写入。
 */
'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { safeRedirectTarget } from '@apps/cloudbase/OAuthSessionBridge'
import { useCountdown } from '@apps/hooks/useCountdown'
import { generateDeviceFingerprint } from '@apps/utils'
import type { LoginFormValues, LoginMode } from '../Auth.types'

/** 按当前登录模式判断必填字段是否已填齐 */
function checkFormFilled(mode: LoginMode, values: LoginFormValues): boolean {
    if (mode === 'password') return values.phone.trim().length > 0 && values.password.length > 0
    if (mode === 'email') return values.email.trim().length > 0 && values.emailCode.trim().length > 0
    return values.phone.trim().length > 0 && values.smsCode.trim().length > 0
}

/** useLoginQuery 返回值 */
export interface UseLoginQueryResult {
    loginMode: LoginMode
    setLoginMode: (mode: LoginMode) => void
    email: string
    setEmail: (value: string) => void
    password: string
    setPassword: (value: string) => void
    emailCode: string
    setEmailCode: (value: string) => void
    isCodeSent: boolean
    setIsCodeSent: (value: boolean) => void
    resendSeconds: number
    startResendCountdown: (seconds: number) => void
    phone: string
    setPhone: (value: string) => void
    smsCode: string
    setSmsCode: (value: string) => void
    isSmsCodeSent: boolean
    setIsSmsCodeSent: (value: boolean) => void
    smsResendSeconds: number
    startSmsResendCountdown: (seconds: number) => void
    deviceFingerprint: string
    redirectTarget: string
    isFormFilled: boolean
}

/** 登录表单状态与只读派生信息 */
export const useLoginQuery = (): UseLoginQueryResult => {
    const [searchParams] = useSearchParams()
    const [loginMode, setLoginMode] = useState<LoginMode>('password')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [emailCode, setEmailCode] = useState('')
    const [isCodeSent, setIsCodeSent] = useState(false)
    const [phone, setPhone] = useState('')
    const [smsCode, setSmsCode] = useState('')
    const [isSmsCodeSent, setIsSmsCodeSent] = useState(false)
    const [deviceFingerprint, setDeviceFingerprint] = useState('')
    const { seconds: resendSeconds, start: startResendCountdown } = useCountdown()
    const { seconds: smsResendSeconds, start: startSmsResendCountdown } = useCountdown()

    const redirectTarget = useMemo(() => safeRedirectTarget(searchParams.get('redirect_to')), [searchParams])

    useEffect(() => {
        let cancelled = false
        void generateDeviceFingerprint().then((fp) => {
            if (!cancelled) setDeviceFingerprint(fp)
        })
        return () => {
            cancelled = true
        }
    }, [])

    return {
        loginMode,
        setLoginMode,
        email,
        setEmail,
        password,
        setPassword,
        emailCode,
        setEmailCode,
        isCodeSent,
        setIsCodeSent,
        resendSeconds,
        startResendCountdown,
        phone,
        setPhone,
        smsCode,
        setSmsCode,
        isSmsCodeSent,
        setIsSmsCodeSent,
        smsResendSeconds,
        startSmsResendCountdown,
        deviceFingerprint,
        redirectTarget,
        isFormFilled: checkFormFilled(loginMode, { email, emailCode, password, phone, smsCode }),
    }
}
