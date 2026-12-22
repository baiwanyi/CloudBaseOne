/**
 * 登录页：密码、邮箱验证码、短信验证码与第三方 OAuth 登录，成功后换票写会话并安全跳转。
 * 复用约定：登录编排集中在 useLogin，页面只负责表单交互与模式切换；附加登录方式按站点配置渲染。
 * 关键约束：ready 为 false 时禁用登录表单；封禁态禁用提交；redirect_to 仅接受站内路径。
 */
'use client'

import { ArrowLeft, CloudOff, Eye, EyeOff } from 'lucide-react'
import { useState, type ReactElement, type SubmitEvent } from 'react'
import { useCloudBaseReady } from '@apps/cloudbase'
import { cloudBaseOneConfig } from '@apps/config/cloudbaseone.config'
import { useLogin, useTranslation } from '@apps/hooks'
import { AppMeta } from '@apps/layouts/AppMeta'
import type { LoginMethod } from '@apps/types/oauth'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@components/ui/input-group'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { Empty } from '@packages/components/Empty'
import { Image } from '@packages/components/Image'

const METHOD_ICONS: Record<LoginMethod, string> = {
    email: '/login-email.svg',
    sms: '/login-sms.svg',
    google: '/login-google.svg',
    wechat: '/login-wechat.svg',
    github: '/login-github.svg',
}

function MethodIcon({ method }: { method: LoginMethod }): ReactElement {
    return <Image src={METHOD_ICONS[method]} className="size-4 dark:invert" />
}

function FieldError({ message }: { message?: string }): ReactElement | null {
    return message ? <p className="text-sm text-destructive">{message}</p> : null
}

function LoginForm(): ReactElement {
    const {
        loginMode,
        setLoginMode,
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
        isLoggingIn,
        isSendingCode,
        errors,
        isBlocked,
        blockMessage,
        submitPassword,
        sendEmailCode,
        submitEmailCode,
        sendSmsCode,
        submitSmsCode,
        oauthLogin,
    } = useLogin()
    const { t } = useTranslation()
    const [isPasswordVisible, setPasswordVisible] = useState(false)
    const loginMethods = cloudBaseOneConfig.loginMethods
    const hasExtraMethods = loginMethods.length > 0
    const isFormFilled = loginMode === 'password'
        ? phone.trim().length > 0 && password.length > 0
        : loginMode === 'email'
            ? email.trim().length > 0 && emailCode.trim().length > 0
            : phone.trim().length > 0 && smsCode.trim().length > 0
    const alertMessage = blockMessage.length > 0 ? blockMessage : errors.general

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        if (loginMode === 'password') void submitPassword()
        else if (loginMode === 'email') void submitEmailCode()
        else void submitSmsCode()
    }

    return (
        <Card className="w-full max-w-sm">
            <CardHeader>
                <CardTitle className="text-lg font-light">{t('login.title')}</CardTitle>
                <CardDescription>
                    {loginMode === 'email'
                        ? t('login.mode.email')
                        : loginMode === 'sms'
                            ? t('login.mode.sms')
                            : t('login.mode.password')}
                </CardDescription>
                {loginMode !== 'password' && (
                    <CardAction>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={t('login.back')}
                            aria-label={t('login.back')}
                            onClick={() => setLoginMode('password')}>
                            <ArrowLeft className="size-4" />
                        </Button>
                    </CardAction>
                )}
            </CardHeader>
            <CardContent>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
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
                                placeholder={t('login.phone')}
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
                                        loginMode === 'sms'
                                            ? setSmsCode(event.target.value)
                                            : setEmailCode(event.target.value)
                                    }
                                    autoComplete="one-time-code"
                                    aria-invalid={errors.code !== undefined}
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    isLoading={isSendingCode}
                                    disabled={
                                        isBlocked || (loginMode === 'sms' ? smsResendSeconds : resendSeconds) > 0
                                    }
                                    onClick={() => void (loginMode === 'sms' ? sendSmsCode() : sendEmailCode())}
                                >
                                    {(loginMode === 'sms' ? smsResendSeconds : resendSeconds) > 0
                                        ? t('login.resendAfter', {
                                            seconds: loginMode === 'sms' ? smsResendSeconds : resendSeconds,
                                        })
                                        : (loginMode === 'sms' ? isSmsCodeSent : isCodeSent)
                                            ? t('login.resend')
                                            : t('login.sendCode')}
                                </Button>
                            </div>
                            <FieldError message={errors.code} />
                        </>
                    )}
                    {alertMessage !== undefined && alertMessage.length > 0 && (
                        <Alert
                            title={alertMessage}
                            variant="destructive"
                            className="border-destructive/50 bg-destructive/10 text-destructive"
                        />
                    )}
                    <Button
                        type="submit"
                        className="h-10"
                        isLoading={isLoggingIn}
                        disabled={isBlocked || !isFormFilled}
                    >
                        {t('login.submit')}
                    </Button>
                    {hasExtraMethods && (
                        <>
                            <div className="relative text-center text-xs text-muted-foreground">
                                <span className="absolute inset-x-0 top-1/2 border-t" />
                                <span className="relative bg-card px-2">{t('login.continueWith')}</span>
                            </div>
                            <div className="flex gap-2">
                                {loginMethods.includes('email') && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="flex-1"
                                        disabled={isBlocked}
                                        tooltip={t('login.switchToEmail')}
                                        onClick={() => setLoginMode('email')}
                                    >
                                        <MethodIcon method="email" />
                                    </Button>
                                )}
                                {loginMethods.includes('sms') && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="flex-1"
                                        disabled={isBlocked}
                                        tooltip={t('login.switchToSms')}
                                        onClick={() => setLoginMode('sms')}
                                    >
                                        <MethodIcon method="sms" />
                                    </Button>
                                )}
                                {loginMethods.includes('google') && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="flex-1"
                                        disabled={isBlocked}
                                        tooltip={t('login.google')}
                                        onClick={() => void oauthLogin('google')}
                                    >
                                        <MethodIcon method="google" />
                                    </Button>
                                )}
                                {loginMethods.includes('wechat') && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="flex-1"
                                        disabled={isBlocked}
                                        tooltip={t('login.wechat')}
                                        onClick={() => void oauthLogin('wechat')}
                                    >
                                        <MethodIcon method="wechat" />
                                    </Button>
                                )}
                                {loginMethods.includes('github') && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="flex-1"
                                        disabled={isBlocked}
                                        tooltip={t('login.github')}
                                        onClick={() => void oauthLogin('github')}
                                    >
                                        <MethodIcon method="github" />
                                    </Button>
                                )}
                            </div>
                        </>
                    )}
                </form>
            </CardContent>
        </Card>
    )
}

export default function LoginPage(): ReactElement {
    const { ready: isReady } = useCloudBaseReady()
    const { t } = useTranslation()
    return (
        <main className="flex min-h-screen items-center justify-center bg-background">
            <AppMeta title={t('login.title')} />
            {isReady ? (
                <LoginForm />
            ) : (
                <Empty
                    icon={CloudOff}
                    title={t('login.notConfigured')}
                    description={t('login.notConfiguredDescription')}
                />
            )}
        </main>
    )
}
