/**
 * 注册页：邮箱 + 密码自助注册，按身份源返回的会话或验证码闭包完成注册并建立业务会话。
 * 复用约定：注册编排集中在 useRegister，本页只负责表单结构与错误展示。
 * 关键约束：ready 为 false 时禁用注册；提交中禁止重复提交；仅接受站内 redirect_to 跳转。
 */
'use client'

import { CloudOff } from 'lucide-react'
import { type ReactElement, type SubmitEvent } from 'react'
import { Link } from 'react-router'
import { useCloudBaseReady } from '@apps/cloudbase'
import { useTranslation } from '@apps/hooks'
import { AppMeta } from '@apps/layouts/AppMeta'
import { ROUTES } from '@apps/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { Empty } from '@packages/components/Empty'
import { useRegister } from './hook'

function RegisterForm(): ReactElement {
    const register = useRegister()
    const { t } = useTranslation()
    const { errors } = register
    const alertMessage = errors.general

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        void register.submit()
    }

    return (
        <Card className="w-full max-w-sm">
            <CardHeader>
                <CardTitle className="text-lg font-light">{t('login.registerTitle')}</CardTitle>
                <CardDescription>{t('login.registerDescription')}</CardDescription>
            </CardHeader>
            <CardContent>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <Input
                            type="email"
                            placeholder={t('login.email')}
                            value={register.email}
                            onChange={(event) => register.setEmail(event.target.value)}
                            autoComplete="email"
                            aria-invalid={errors.email !== undefined}
                            disabled={register.isCodeSent || register.isSubmitting}
                        />
                        {errors.email !== undefined && <p className="text-sm text-destructive">{errors.email}</p>}
                    </div>
                    <div className="flex flex-col gap-1">
                        <Input
                            type="password"
                            placeholder={t('login.password')}
                            value={register.password}
                            onChange={(event) => register.setPassword(event.target.value)}
                            autoComplete="new-password"
                            aria-invalid={errors.password !== undefined}
                            disabled={register.isCodeSent || register.isSubmitting}
                        />
                        {errors.password !== undefined && <p className="text-sm text-destructive">{errors.password}</p>}
                    </div>
                    <div className="flex flex-col gap-1">
                        <Input
                            type="password"
                            placeholder={t('login.confirmPassword')}
                            value={register.confirmPassword}
                            onChange={(event) => register.setConfirmPassword(event.target.value)}
                            autoComplete="new-password"
                            aria-invalid={errors.confirmPassword !== undefined}
                            disabled={register.isCodeSent || register.isSubmitting}
                        />
                        {errors.confirmPassword !== undefined && (
                            <p className="text-sm text-destructive">{errors.confirmPassword}</p>
                        )}
                    </div>
                    {register.isCodeSent && (
                        <div className="flex flex-col gap-1">
                            <p className="text-xs text-muted-foreground">{t('login.codeSentHint')}</p>
                            <Input
                                inputMode="numeric"
                                placeholder={t('login.emailCode')}
                                value={register.emailCode}
                                onChange={(event) => register.setEmailCode(event.target.value)}
                                autoComplete="one-time-code"
                                aria-invalid={errors.code !== undefined}
                                disabled={register.isSubmitting}
                            />
                            {errors.code !== undefined && <p className="text-sm text-destructive">{errors.code}</p>}
                        </div>
                    )}
                    {alertMessage !== undefined && alertMessage.length > 0 && (
                        <Alert
                            title={alertMessage}
                            variant="destructive"
                            className="border-destructive/50 bg-destructive/10 text-destructive"
                        />
                    )}
                    {register.isCodeSent ? (
                        <Button
                            type="button"
                            className="h-10"
                            isLoading={register.isSubmitting}
                            disabled={register.emailCode.trim().length === 0}
                            onClick={() => void register.submitCode()}>
                            {t('login.registerVerify')}
                        </Button>
                    ) : (
                        <Button
                            type="submit"
                            className="h-10"
                            isLoading={register.isSubmitting}
                            disabled={
                                register.email.trim().length === 0
                                || register.password.length === 0
                                || register.confirmPassword.length === 0
                            }>
                            {t('login.registerSubmit')}
                        </Button>
                    )}
                    <div className="text-center text-xs text-muted-foreground">
                        <Link to={ROUTES.LOGIN} className="hover:underline">{t('login.backToLogin')}</Link>
                    </div>
                </form>
            </CardContent>
        </Card>
    )
}

export default function RegisterPage(): ReactElement {
    const { ready: isReady } = useCloudBaseReady()
    const { t } = useTranslation()
    return (
        <main className="flex min-h-screen items-center justify-center bg-background">
            <AppMeta>
                <AppMeta.Title>{t('login.registerTitle')}</AppMeta.Title>
            </AppMeta>
            {isReady ? (
                <RegisterForm />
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
