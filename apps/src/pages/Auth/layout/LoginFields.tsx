/**
 * 登录字段区：按登录模式组合账号、密码与验证码字段控件。
 * 复用约定：由 LoginFormCard 注入 useLogin 返回值，密码与验证码控件复用 block/ 与 layout/ 子组件，不自行调用认证 Hook。
 * 关键约束：字段错误由 FieldError 展示并驱动 aria-invalid；封禁态与发码冷却内禁止重发验证码。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { OtpField } from './OtpField'
import { FieldError } from '../block/FieldError'
import { PasswordField } from '../block/PasswordField'
import { type UseLoginResult } from '../hook/useLogin'

interface LoginFieldsProps {
    login: UseLoginResult
}

export const LoginFields = ({ login }: LoginFieldsProps): ReactElement => {
    const { t } = useTranslation()
    const {
        loginMode,
        email,
        setEmail,
        password,
        setPassword,
        emailCode,
        setEmailCode,
        isCodeSent,
        resendSeconds,
        phone,
        setPhone,
        smsCode,
        setSmsCode,
        isSmsCodeSent,
        smsResendSeconds,
        isSendingCode,
        errors,
        isBlocked,
        sendEmailCode,
        sendSmsCode,
    } = login
    const isSmsMode = loginMode === 'sms'
    const activeResendSeconds = isSmsMode ? smsResendSeconds : resendSeconds
    const isActiveCodeSent = isSmsMode ? isSmsCodeSent : isCodeSent

    return (
        <>
            {loginMode === 'email' ? (
                <>
                    <Input
                        type="text"
                        inputMode="email"
                        placeholder={t('login.email')}
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        autoComplete="username"
                        aria-invalid={errors.email !== undefined}
                    />
                    <FieldError message={errors.email} />
                </>
            ) : (
                <>
                    <Input
                        type="tel"
                        inputMode="tel"
                        placeholder={loginMode === 'password' ? t('login.phoneOrEmail') : t('login.phone')}
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        autoComplete="tel"
                        aria-invalid={errors.phone !== undefined}
                    />
                    <FieldError message={errors.phone} />
                </>
            )}
            {loginMode === 'password' ? (
                <>
                    <PasswordField
                        value={password}
                        onChange={setPassword}
                        placeholder={t('login.password')}
                        autoComplete="current-password"
                        isInvalid={errors.password !== undefined}
                    />
                    <FieldError message={errors.password} />
                </>
            ) : (
                <>
                    <OtpField
                        value={isSmsMode ? smsCode : emailCode}
                        onChange={isSmsMode ? setSmsCode : setEmailCode}
                        placeholder={isSmsMode ? t('login.smsCode') : t('login.code')}
                        isInvalid={errors.code !== undefined}
                        isDisabled={isBlocked}
                        isSendingCode={isSendingCode}
                        resendSeconds={activeResendSeconds}
                        isCodeSent={isActiveCodeSent}
                        onSendCode={() => void (isSmsMode ? sendSmsCode() : sendEmailCode())}
                    />
                    <FieldError message={errors.code} />
                </>
            )}
        </>
    )
}
