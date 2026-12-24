/**
 * 注册字段区：渲染邮箱、密码、确认密码与邮箱验证码输入及字段级错误。
 * 复用约定：由 RegisterFormCard 注入 useRegister 返回值，不自行调用注册 Hook，避免状态实例分裂。
 * 关键约束：验证码阶段锁定邮箱与密码输入，字段错误由 FieldError 内联展示并驱动 aria-invalid。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { FieldError } from '../block/FieldError'
import { type UseRegisterResult } from '../hook'

interface RegisterFieldsProps {
    register: UseRegisterResult
}

export const RegisterFields = ({ register }: RegisterFieldsProps): ReactElement => {
    const { t } = useTranslation()
    const {
        email,
        setEmail,
        password,
        setPassword,
        confirmPassword,
        setConfirmPassword,
        emailCode,
        setEmailCode,
        isCodeSent,
        isSubmitting,
        errors,
    } = register
    const isCredentialDisabled = isCodeSent || isSubmitting

    return (
        <>
            <div className="flex flex-col gap-1">
                <Input
                    type="email"
                    placeholder={t('login.email')}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="email"
                    aria-invalid={errors.email !== undefined}
                    disabled={isCredentialDisabled}
                />
                <FieldError message={errors.email} />
            </div>
            <div className="flex flex-col gap-1">
                <Input
                    type="password"
                    placeholder={t('login.password')}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    aria-invalid={errors.password !== undefined}
                    disabled={isCredentialDisabled}
                />
                <FieldError message={errors.password} />
            </div>
            <div className="flex flex-col gap-1">
                <Input
                    type="password"
                    placeholder={t('login.confirmPassword')}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    autoComplete="new-password"
                    aria-invalid={errors.confirmPassword !== undefined}
                    disabled={isCredentialDisabled}
                />
                <FieldError message={errors.confirmPassword} />
            </div>
            {isCodeSent && (
                <div className="flex flex-col gap-1">
                    <p className="text-xs text-muted-foreground">{t('login.codeSentHint')}</p>
                    <Input
                        inputMode="numeric"
                        placeholder={t('login.emailCode')}
                        value={emailCode}
                        onChange={(event) => setEmailCode(event.target.value)}
                        autoComplete="one-time-code"
                        aria-invalid={errors.code !== undefined}
                        disabled={isSubmitting}
                    />
                    <FieldError message={errors.code} />
                </div>
            )}
        </>
    )
}
