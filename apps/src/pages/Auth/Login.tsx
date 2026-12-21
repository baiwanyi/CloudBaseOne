/**
 * 登录页：密码登录、邮箱验证码登录与第三方 OAuth 跳转，成功后换票写会话并安全跳转。
 * 复用约定：登录编排集中在 useLogin，页面只负责表单交互与模式切换。
 * 关键约束：ready 为 false 时禁用登录表单；封禁态禁用提交；redirect_to 仅接受站内路径。
 */
'use client'

import { useState, type FormEvent, type ReactElement } from 'react'
import { useCloudBaseReady } from '@apps/cloudbase'
import { useLogin, useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'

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
        isSubmitting,
        isBlocked,
        blockMessage,
        submitPassword,
        sendEmailCode,
        submitEmailCode,
        oauthLogin,
    } = useLogin()
    const { t } = useTranslation()
    const [isPasswordVisible, setPasswordVisible] = useState(false)

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        if (loginMode === 'password') void submitPassword()
        else void submitEmailCode()
    }

    return (
        <Card className="w-full max-w-sm">
            <CardHeader>
                <CardTitle>{t('login.title')}</CardTitle>
            </CardHeader>
            <CardContent>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <Input
                        type="email"
                        placeholder={t('login.email')}
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        autoComplete="username"
                        required
                    />
                    {loginMode === 'password' ? (
                        <div className="flex gap-2">
                            <Input
                                className="flex-1"
                                type={isPasswordVisible ? 'text' : 'password'}
                                placeholder={t('login.password')}
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                autoComplete="current-password"
                                required
                            />
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setPasswordVisible((value) => !value)}>
                                {isPasswordVisible ? t('login.hide') : t('login.show')}
                            </Button>
                        </div>
                    ) : (
                        <div className="flex gap-2">
                            <Input
                                className="flex-1"
                                inputMode="numeric"
                                placeholder={t('login.code')}
                                value={emailCode}
                                onChange={(event) => setEmailCode(event.target.value)}
                                autoComplete="one-time-code"
                                required
                            />
                            <Button
                                type="button"
                                variant="outline"
                                disabled={isSubmitting || isBlocked || resendSeconds > 0}
                                onClick={() => void sendEmailCode()}>
                                {resendSeconds > 0
                                    ? t('login.resendAfter', { seconds: resendSeconds })
                                    : isCodeSent ? t('login.resend') : t('login.sendCode')}
                            </Button>
                        </div>
                    )}
                    {blockMessage.length > 0 && (
                        <p className="text-sm text-destructive">{blockMessage}</p>
                    )}
                    <Button type="submit" disabled={isSubmitting || isBlocked}>
                        {isSubmitting ? t('login.submitting') : t('login.submit')}
                    </Button>
                    <Button
                        type="button"
                        variant="link"
                        className="text-sm"
                        onClick={() => setLoginMode(loginMode === 'password' ? 'email' : 'password')}>
                        {loginMode === 'password' ? t('login.switchToEmail') : t('login.switchToPassword')}
                    </Button>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            className="flex-1"
                            disabled={isSubmitting || isBlocked}
                            onClick={() => void oauthLogin('google')}>
                            {t('login.google')}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            className="flex-1"
                            disabled={isSubmitting || isBlocked}
                            onClick={() => void oauthLogin('wechat')}>
                            {t('login.wechat')}
                        </Button>
                    </div>
                </form>
            </CardContent>
        </Card>
    )
}

export default function LoginPage(): ReactElement {
    const { ready: isReady } = useCloudBaseReady()
    const { t } = useTranslation()
    if (!isReady) {
        return (
            <main className="flex min-h-screen items-center justify-center">
                <p className="text-muted-foreground">{t('login.notConfigured')}</p>
            </main>
        )
    }
    return (
        <main className="flex min-h-screen items-center justify-center bg-background">
            <LoginForm />
        </main>
    )
}
