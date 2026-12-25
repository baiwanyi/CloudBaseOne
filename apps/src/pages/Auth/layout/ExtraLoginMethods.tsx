/**
 * 附加登录方式：按站点配置渲染模式切换与第三方 OAuth 登录入口。
 * 复用约定：由 LoginForm 注入已启用的登录方式、禁用态与回调，不读取站点配置或认证 Hook。
 * 关键约束：email/sms 仅切换表单模式，其余方式走 OAuth 跳转；未启用任何方式时早返回不渲染分隔区。
 */
'use client'

import { IconBrandGithub, IconBrandGoogle, IconBrandWechat, IconDeviceMobileMessage, IconMail, type TablerIcon } from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import type { LoginMethod, OAuthProvider } from '@apps/types/oauth'
import { Button } from '@packages/components/Button'
import type { ReactElement } from 'react'

const METHOD_ICONS: Readonly<Record<LoginMethod, TablerIcon>> = {
    email: IconMail,
    sms: IconDeviceMobileMessage,
    google: IconBrandGoogle,
    wechat: IconBrandWechat,
    github: IconBrandGithub,
}

const EXTRA_METHODS: ReadonlyArray<{ method: LoginMethod; labelKey: string }> = [
    { method: 'email', labelKey: 'login.switchToEmail' },
    { method: 'sms', labelKey: 'login.switchToSms' },
    { method: 'google', labelKey: 'login.google' },
    { method: 'wechat', labelKey: 'login.wechat' },
    { method: 'github', labelKey: 'login.github' },
]

function MethodIcon({ method }: { method: LoginMethod }): ReactElement {
    const Icon = METHOD_ICONS[method]
    return <Icon className="size-4" />
}

interface ExtraLoginMethodsProps {
    loginMethods: LoginMethod[]
    isDisabled: boolean
    onSwitchMode: (mode: 'email' | 'sms') => void
    onOAuthLogin: (provider: OAuthProvider) => void
}

export const ExtraLoginMethods = ({
    loginMethods,
    isDisabled,
    onSwitchMode,
    onOAuthLogin,
}: ExtraLoginMethodsProps): ReactElement | null => {
    const { t } = useTranslation()
    if (loginMethods.length === 0) return null

    return (
        <>
            <div className="relative text-center text-xs text-muted-foreground">
                <span className="absolute inset-x-0 top-1/2 border-t" />
                <span className="relative bg-card px-2">{t('login.continueWith')}</span>
            </div>
            <div className="flex gap-2">
                {EXTRA_METHODS.filter(({ method }) => loginMethods.includes(method)).map(({ method, labelKey }) => (
                    <Button
                        key={method}
                        type="button"
                        variant="outline"
                        className="flex-1"
                        disabled={isDisabled}
                        tooltip={t(labelKey)}
                        aria-label={t(labelKey)}
                        onClick={() => {
                            if (method === 'email' || method === 'sms') onSwitchMode(method)
                            else onOAuthLogin(method)
                        }}
                    >
                        <MethodIcon method={method} />
                    </Button>
                ))}
            </div>
        </>
    )
}
