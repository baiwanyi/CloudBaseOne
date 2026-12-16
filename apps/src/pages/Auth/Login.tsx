/**
 * 登录页：密码登录、邮箱验证码登录与第三方 OAuth 跳转，成功后换票写会话并安全跳转。
 * 复用约定：登录编排集中在 useLogin，页面只负责表单交互与模式切换。
 * 关键约束：ready 为 false 时禁用登录表单；封禁态禁用提交；redirect_to 仅接受站内路径。
 */
'use client'

import { useState, type FormEvent, type ReactElement } from 'react'
import { useCloudBaseReady } from '@apps/cloudbase'
import { useLogin } from '@apps/hooks'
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
    const [isPasswordVisible, setPasswordVisible] = useState(false)

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        if (loginMode === 'password') void submitPassword()
        else void submitEmailCode()
    }

    return (
        <Card className="w-full max-w-sm">
            <CardHeader>
                <CardTitle>登录管理后台</CardTitle>
            </CardHeader>
            <CardContent>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <Input
                        type="email"
                        placeholder="邮箱"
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
                                placeholder="密码"
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                autoComplete="current-password"
                                required
                            />
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setPasswordVisible((value) => !value)}>
                                {isPasswordVisible ? '隐藏' : '显示'}
                            </Button>
                        </div>
                    ) : (
                        <div className="flex gap-2">
                            <Input
                                className="flex-1"
                                inputMode="numeric"
                                placeholder="邮箱验证码"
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
                                {resendSeconds > 0 ? `${resendSeconds}s 后重发` : isCodeSent ? '重新发送' : '发送验证码'}
                            </Button>
                        </div>
                    )}
                    {blockMessage.length > 0 && (
                        <p className="text-sm text-destructive">{blockMessage}</p>
                    )}
                    <Button type="submit" disabled={isSubmitting || isBlocked}>
                        {isSubmitting ? '登录中...' : '登录'}
                    </Button>
                    <Button
                        type="button"
                        variant="link"
                        className="text-sm"
                        onClick={() => setLoginMode(loginMode === 'password' ? 'email' : 'password')}>
                        {loginMode === 'password' ? '使用邮箱验证码登录' : '使用密码登录'}
                    </Button>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            className="flex-1"
                            disabled={isSubmitting || isBlocked}
                            onClick={() => void oauthLogin('google')}>
                            Google 登录
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            className="flex-1"
                            disabled={isSubmitting || isBlocked}
                            onClick={() => void oauthLogin('wechat')}>
                            微信登录
                        </Button>
                    </div>
                </form>
            </CardContent>
        </Card>
    )
}

export default function LoginPage(): ReactElement {
    const { ready: isReady } = useCloudBaseReady()
    if (!isReady) {
        return (
            <main className="flex min-h-screen items-center justify-center">
                <p className="text-muted-foreground">CloudBase 未配置，登录功能不可用</p>
            </main>
        )
    }
    return (
        <main className="flex min-h-screen items-center justify-center bg-background">
            <LoginForm />
        </main>
    )
}
