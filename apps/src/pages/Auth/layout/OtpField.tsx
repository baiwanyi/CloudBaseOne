/**
 * 登录验证码输入块：组合验证码输入、发码按钮与冷却重发文案。
 * 复用约定：由 LoginFields 经 props 注入值、倒计时与发码回调，不调用认证 Hook。
 * 关键约束：封禁态与发码冷却内禁止重发；字段错误由调用方经 FieldError 展示并驱动 aria-invalid。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'

interface OtpFieldProps {
    value: string
    onChange: (value: string) => void
    placeholder: string
    isInvalid?: boolean
    isDisabled: boolean
    isSendingCode: boolean
    resendSeconds: number
    isCodeSent: boolean
    onSendCode: () => void
}

function getSendCodeLabel(
    resendSeconds: number,
    isCodeSent: boolean,
    t: ReturnType<typeof useTranslation>['t'],
): string {
    if (resendSeconds > 0) return t('login.resendAfter', { seconds: resendSeconds })
    return isCodeSent ? t('login.resend') : t('login.sendCode')
}

export const OtpField = ({
    value,
    onChange,
    placeholder,
    isInvalid = false,
    isDisabled,
    isSendingCode,
    resendSeconds,
    isCodeSent,
    onSendCode,
}: OtpFieldProps): ReactElement => {
    const { t } = useTranslation()

    return (
        <div className="flex gap-2">
            <Input
                className="flex-1"
                inputMode="numeric"
                placeholder={placeholder}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                autoComplete="one-time-code"
                aria-invalid={isInvalid}
            />
            <Button
                type="button"
                variant="outline"
                isLoading={isSendingCode}
                disabled={isDisabled || resendSeconds > 0}
                onClick={onSendCode}
            >
                {getSendCodeLabel(resendSeconds, isCodeSent, t)}
            </Button>
        </div>
    )
}
