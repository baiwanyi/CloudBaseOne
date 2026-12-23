/**
 * 登录字段区：按登录模式渲染账号、密码、验证码与发码控件，并内聚密码显隐状态。
 * 复用约定：由 LoginForm 注入 useLogin 返回值，不自行调用认证 Hook，避免状态实例分裂。
 * 关键约束：字段错误由 FieldError 展示并驱动 aria-invalid；封禁态与发码冷却内禁止重发验证码。
 */
'use client'

import { Eye, EyeOff } from 'lucide-react'
import { useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@components/ui/input-group'
import { Button } from '@packages/components/Button'
import { type UseLoginResult } from '../hook'

function FieldError({ message }: { message?: string }): ReactElement | null {
    return message ? <p className="text-sm text-destructive">{message}</p> : null
}

function getSendCodeLabel(
    resendSeconds: number,
    isCodeSent: boolean,
    t: ReturnType<typeof useTranslation>['t'],
): string {
    if (resendSeconds > 0) return t('login.resendAfter', { seconds: resendSeconds })
    return isCodeSent ? t('login.resend') : t('login.sendCode')
}

interface LoginFieldsProps {
    login: UseLoginResult
}

export const LoginFields = ({ login }: LoginFieldsProps): ReactElement => {
    const { t } = useTranslation()
    const [isPasswordVisible, setPasswordVisible] = useState(false)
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
    const activeResendSeconds = loginMode === 'sms' ? smsResendSeconds : resendSeconds
    const isActiveCodeSent = loginMode === 'sms' ? isSmsCodeSent : isCodeSent
    const sendCodeLabel = getSendCodeLabel(activeResendSeconds, isActiveCodeSent, t)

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
                    <InputGroup>
                        <InputGroupInput
                            type={isPasswordVisible ? 'text' : 'password'}
                            placeholder={t('login.password')}
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            autoComplete="current-password"
                            aria-invalid={errors.password !== undefined}
                        />
                        <InputGroupAddon align="inline-end">
                            <InputGroupButton
                                size="icon-xs"
                                tooltip={isPasswordVisible ? t('login.hide') : t('login.show')}
                                aria-label={isPasswordVisible ? t('login.hide') : t('login.show')}
                                onClick={() => setPasswordVisible((value) => !value)}
                            >
                                {isPasswordVisible ? <EyeOff /> : <Eye />}
                            </InputGroupButton>
                        </InputGroupAddon>
                    </InputGroup>
                    <FieldError message={errors.password} />
                </>
            ) : (
                <>
                    <div className="flex gap-2">
                        <Input
                            className="flex-1"
                            inputMode="numeric"
                            placeholder={loginMode === 'sms' ? t('login.smsCode') : t('login.code')}
                            value={loginMode === 'sms' ? smsCode : emailCode}
                            onChange={(event) =>
                                loginMode === 'sms' ? setSmsCode(event.target.value) : setEmailCode(event.target.value)
                            }
                            autoComplete="one-time-code"
                            aria-invalid={errors.code !== undefined}
                        />
                        <Button
                            type="button"
                            variant="outline"
                            isLoading={isSendingCode}
                            disabled={isBlocked || activeResendSeconds > 0}
                            onClick={() => void (loginMode === 'sms' ? sendSmsCode() : sendEmailCode())}
                        >
                            {sendCodeLabel}
                        </Button>
                    </div>
                    <FieldError message={errors.code} />
                </>
            )}
        </>
    )
}
