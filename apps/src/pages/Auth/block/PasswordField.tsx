/**
 * 认证密码输入块：封装密码显隐切换与输入组样式。
 * 复用约定：由登录与注册字段区经 props 注入值、回调与校验态，错误文案由 FormField 或调用方统一展示。
 * 关键约束：显隐按钮仅切换本地展示态；isInvalid 驱动 aria-invalid，不持有表单业务状态。
 */
'use client'

import { IconEye, IconEyeOff } from '@tabler/icons-react'
import { useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@components/ui/input-group'

interface PasswordFieldProps {
    value: string
    onChange: (value: string) => void
    placeholder: string
    autoComplete: string
    isInvalid?: boolean
    isDisabled?: boolean
}

export const PasswordField = ({
    value,
    onChange,
    placeholder,
    autoComplete,
    isInvalid = false,
    isDisabled = false,
}: PasswordFieldProps): ReactElement => {
    const { t } = useTranslation()
    const [isPasswordVisible, setPasswordVisible] = useState(false)

    return (
        <InputGroup>
            <InputGroupInput
                type={isPasswordVisible ? 'text' : 'password'}
                placeholder={placeholder}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                autoComplete={autoComplete}
                aria-invalid={isInvalid}
                disabled={isDisabled}
            />
            <InputGroupAddon align="inline-end">
                <InputGroupButton
                    size="icon-xs"
                    tooltip={isPasswordVisible ? t('login.hide') : t('login.show')}
                    aria-label={isPasswordVisible ? t('login.hide') : t('login.show')}
                    onClick={() => setPasswordVisible((current) => !current)}
                >
                    {isPasswordVisible ? <IconEyeOff /> : <IconEye />}
                </InputGroupButton>
            </InputGroupAddon>
        </InputGroup>
    )
}
