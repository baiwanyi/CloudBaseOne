/**
 * 附加登录方式：按站点配置渲染模式切换与第三方 OAuth 登录入口。
 * 复用约定：由 LoginFormCard 注入已启用的登录方式、禁用态与回调，不读取站点配置或认证 Hook。
 * 关键约束：email/sms 仅切换表单模式，其余方式走 OAuth 跳转；未启用任何方式时早返回不渲染分隔区。
 */
'use client'

import {
    IconBrandGithub,
    IconBrandGoogle,
    IconBrandWechat,
    IconDeviceMobileMessage,
    IconMail,
    type TablerIcon,
} from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import type { LoginMethod, OAuthProvider } from '@apps/types/oauth'
import { Button } from '@packages/components/Button'
import type { ReactElement } from 'react'

const LOGIN_METHOD_ITEMS: ReadonlyArray<{ method: LoginMethod; labelKey: string; icon: TablerIcon }> = [
    { method: 'email', labelKey: 'login.switchToEmail', icon: IconMail },
    { method: 'sms', labelKey: 'login.switchToSms', icon: IconDeviceMobileMessage },
    { method: 'google', labelKey: 'login.google', icon: IconBrandGoogle },
    { method: 'wechat', labelKey: 'login.wechat', icon: IconBrandWechat },
    { method: 'github', labelKey: 'login.github', icon: IconBrandGithub },
]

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
    const visibleMethods = LOGIN_METHOD_ITEMS.filter(({ method }) => loginMethods.includes(method))
    if (visibleMethods.length === 0) return null

    return (
        <>
            <div className="relative text-center text-xs text-muted-foreground">
                <span className="absolute inset-x-0 top-1/2 border-t" />
                <span className="relative bg-card px-2">{t('login.continueWith')}</span>
            </div>
            <div className="flex gap-2">
                {visibleMethods.map(({ method, labelKey, icon: Icon }) => (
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
                        <Icon className="size-4" />
                    </Button>
                ))}
            </div>
        </>
    )
}
