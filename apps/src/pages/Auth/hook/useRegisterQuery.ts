/**
 * 注册表单状态 Hook：集中邮箱、密码、确认密码与验证码输入及站内跳转目标。
 * 复用约定：仅维护本地输入状态，由组合器注入 useRegisterMutations 完成注册与换票。
 * 关键约束：不含任何写请求或 SDK 调用；redirect_to 仅接受站内路径。
 */
'use client'

import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { safeRedirectTarget } from '@apps/cloudbase/OAuthSessionBridge'

/** useRegisterQuery 返回值 */
export interface UseRegisterQueryResult {
    email: string
    setEmail: (value: string) => void
    password: string
    setPassword: (value: string) => void
    confirmPassword: string
    setConfirmPassword: (value: string) => void
    emailCode: string
    setEmailCode: (value: string) => void
    redirectTarget: string
}

/** 注册表单状态与跳转目标 */
export const useRegisterQuery = (): UseRegisterQueryResult => {
    const [searchParams] = useSearchParams()
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')
    const [emailCode, setEmailCode] = useState('')
    const redirectTarget = useMemo(() => safeRedirectTarget(searchParams.get('redirect_to')), [searchParams])

    return {
        email,
        setEmail,
        password,
        setPassword,
        confirmPassword,
        setConfirmPassword,
        emailCode,
        setEmailCode,
        redirectTarget,
    }
}
