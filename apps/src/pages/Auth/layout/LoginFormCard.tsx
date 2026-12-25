/**
 * 登录表单卡片：按登录模式展示标题、字段区、提交按钮与附加登录入口。
 * 复用约定：由 LoginPage 注入 useLogin 返回值，内部仅组合字段区与附加登录方式，不直接调用认证 Hook。
 * 关键约束：封禁态或未填齐必填项时禁用提交；页面级错误由入口的 AppMessage 统一承载。
 */
'use client'

import { IconArrowLeft } from '@tabler/icons-react'
import { type ReactElement, type SubmitEvent } from 'react'
import { Link } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { ROUTES } from '@apps/utils'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Button } from '@packages/components/Button'
import { ExtraLoginMethods } from './ExtraLoginMethods'
import { LoginFields } from './LoginFields'
import { cloudbaseOneConfig } from '../../../../../cloudbaseone.config'
import { type LoginMode } from '../Auth.types'
import { type UseLoginResult } from '../hook'

const MODE_DESCRIPTION_KEYS: Record<LoginMode, string> = {
    password: 'login.mode.password',
    email: 'login.mode.email',
    sms: 'login.mode.sms',
}

interface LoginFormCardProps {
    login: UseLoginResult
}

export const LoginFormCard = ({ login }: LoginFormCardProps): ReactElement => {
    const { loginMode, setLoginMode, isBlocked, isLoggingIn, isFormFilled, submit, oauthLogin } = login
    const { t } = useTranslation()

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
                            onClick={() => setLoginMode('password')}
                        >
                            <IconArrowLeft className="size-4" />
                        </Button>
                    </CardAction>
                )}
            </CardHeader>
            <CardContent>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <LoginFields login={login} />
                    <Button
                        type="submit"
                        className="h-10"
                        isLoading={isLoggingIn}
                        disabled={isBlocked || !isFormFilled}
                    >
                        {t('login.submit')}
                    </Button>
                    <ExtraLoginMethods
                        loginMethods={cloudbaseOneConfig.loginMethods}
                        isDisabled={isBlocked || isLoggingIn}
                        onSwitchMode={setLoginMode}
                        onOAuthLogin={(provider) => void oauthLogin(provider)}
                    />
                    <div className="text-center text-xs text-muted-foreground">
                        {t('login.noAccount')}
                        <Link to={ROUTES.REGISTER} className="ml-1 hover:underline">
                            {t('login.registerLink')}
                        </Link>
                    </div>
                </form>
            </CardContent>
        </Card>
    )
}
