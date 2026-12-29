/**
 * 注册表单卡片：组合字段区、提交与验证码验证按钮及返回登录入口。
 * 复用约定：由 RegisterPage 注入 useRegister 返回值，不自行调用注册 Hook；页面级错误由入口的 AppMessage 承载。
 * 关键约束：进入验证码阶段后切换为验证码提交按钮，提交中禁止重复提交。
 */
'use client'

import { type ReactElement, type SubmitEvent } from 'react'
import { Link } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { ROUTES } from '@apps/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Button } from '@packages/components/Button'
import { RegisterFields } from './RegisterFields'
import { type UseRegisterResult } from '../hook/useRegister'

interface RegisterFormCardProps {
    register: UseRegisterResult
}

export const RegisterFormCard = ({ register }: RegisterFormCardProps): ReactElement => {
    const { t } = useTranslation()
    const { email, password, confirmPassword, emailCode, isCodeSent, isSubmitting, submit, submitCode } = register
    const isSubmitDisabled = isCodeSent
        ? emailCode.trim().length === 0
        : email.trim().length === 0 || password.length === 0 || confirmPassword.length === 0
    const submitLabelKey = isCodeSent ? 'login.registerVerify' : 'login.registerSubmit'

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        if (isCodeSent) {
            void submitCode()
        } else {
            void submit()
        }
    }

    return (
        <Card className="w-full max-w-sm">
            <CardHeader>
                <CardTitle className="text-lg font-light">{t('login.registerTitle')}</CardTitle>
                <CardDescription>{t('login.registerDescription')}</CardDescription>
            </CardHeader>
            <CardContent>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <RegisterFields register={register} />
                    <Button type="submit" className="h-10" isLoading={isSubmitting} disabled={isSubmitDisabled}>
                        {t(submitLabelKey)}
                    </Button>
                    <div className="text-center text-xs text-muted-foreground">
                        <Link to={ROUTES.LOGIN} className="hover:underline">
                            {t('login.backToLogin')}
                        </Link>
                    </div>
                </form>
            </CardContent>
        </Card>
    )
}
