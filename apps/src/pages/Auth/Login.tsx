/**
 * 登录页：密码、邮箱验证码、短信验证码与第三方 OAuth 登录，成功后换票写会话并安全跳转。
 * 复用约定：登录编排集中在 useLogin，页面只负责提交调度与结构组件组合；字段区与附加登录方式拆至 layout 子目录。
 * 关键约束：ready 为 false 时禁用登录表单；封禁态禁用提交；redirect_to 仅接受站内路径。
 */
'use client'

import { ArrowLeft, CloudOff } from 'lucide-react'
import { type ReactElement, type SubmitEvent } from 'react'
import { Link } from 'react-router'
import { useCloudBaseReady } from '@apps/cloudbase'
import { useTranslation } from '@apps/hooks'
import { AppMeta } from '@apps/layouts/AppMeta'
import { ROUTES } from '@apps/utils'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { Empty } from '@packages/components/Empty'
import { useLogin, type LoginMode } from './hook'
import { ExtraLoginMethods } from './layout/ExtraLoginMethods'
import { LoginFields } from './layout/LoginFields'
import { cloudBaseOneConfig } from '../../../../cloudbaseone.config'

const MODE_DESCRIPTION_KEYS: Record<LoginMode, string> = {
    password: 'login.mode.password',
    email: 'login.mode.email',
    sms: 'login.mode.sms',
}

interface LoginFormValues {
    email: string
    emailCode: string
    password: string
    phone: string
    smsCode: string
}

function checkFormFilled(mode: LoginMode, values: LoginFormValues): boolean {
    if (mode === 'password') return values.phone.trim().length > 0 && values.password.length > 0
    if (mode === 'email') return values.email.trim().length > 0 && values.emailCode.trim().length > 0
    return values.phone.trim().length > 0 && values.smsCode.trim().length > 0
}

function LoginForm(): ReactElement {
    const login = useLogin()
    const { loginMode, setLoginMode, errors, isBlocked, blockMessage, isLoggingIn, submit, oauthLogin } = login
    const { t } = useTranslation()
    const isFormFilled = checkFormFilled(loginMode, {
        email: login.email,
        emailCode: login.emailCode,
        password: login.password,
        phone: login.phone,
        smsCode: login.smsCode,
    })
    const alertMessage = blockMessage.length > 0 ? blockMessage : errors.general

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        void submit()
    }

    return (
        <Card className="w-full max-w-sm">
            <CardHeader>
                <CardTitle className="text-lg font-light">{t('login.title')}</CardTitle>
                <CardDescription>{t(MODE_DESCRIPTION_KEYS[loginMode])}</CardDescription>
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
                    <LoginFields login={login} />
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
                    <ExtraLoginMethods
                        loginMethods={cloudBaseOneConfig.loginMethods}
                        isDisabled={isBlocked || isLoggingIn}
                        onSwitchMode={setLoginMode}
                        onOAuthLogin={(provider) => void oauthLogin(provider)}
                    />
                    <div className="text-center text-xs text-muted-foreground">
                        {t('login.noAccount')}
                        <Link to={ROUTES.REGISTER} className="ml-1 hover:underline">{t('login.registerLink')}</Link>
                    </div>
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
            <AppMeta>
                <AppMeta.Title>{t('login.title')}</AppMeta.Title>
            </AppMeta>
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
