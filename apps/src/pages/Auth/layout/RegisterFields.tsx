/**
 * 注册字段区：渲染邮箱、密码、确认密码与邮箱验证码输入及字段级错误。
 * 复用约定：由 RegisterFormCard 注入 useRegister 返回值，密码输入复用 block/PasswordField，不自行调用注册 Hook。
 * 关键约束：验证码阶段锁定邮箱与密码输入，字段错误由 FormField 内联展示并驱动 aria-invalid。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { FormField } from '../block/FormField'
import { PasswordField } from '../block/PasswordField'
import { type UseRegisterResult } from '../hook/useRegister'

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
            <FormField error={errors.email}>
                <Input
                    type="email"
                    placeholder={t('login.email')}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="email"
                    aria-invalid={errors.email !== undefined}
                    disabled={isCredentialDisabled}
                />
            </FormField>
            <FormField error={errors.password}>
                <PasswordField
                    value={password}
                    onChange={setPassword}
                    placeholder={t('login.password')}
                    autoComplete="new-password"
                    isInvalid={errors.password !== undefined}
                    isDisabled={isCredentialDisabled}
                />
            </FormField>
            <FormField error={errors.confirmPassword}>
                <PasswordField
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    placeholder={t('login.confirmPassword')}
                    autoComplete="new-password"
                    isInvalid={errors.confirmPassword !== undefined}
                    isDisabled={isCredentialDisabled}
                />
            </FormField>
            {isCodeSent && (
                <FormField error={errors.code} hint={t('login.codeSentHint')}>
                    <Input
                        inputMode="numeric"
                        placeholder={t('login.emailCode')}
                        value={emailCode}
                        onChange={(event) => setEmailCode(event.target.value)}
                        autoComplete="one-time-code"
                        aria-invalid={errors.code !== undefined}
                        disabled={isSubmitting}
                    />
                </FormField>
            )}
        </>
    )
}
