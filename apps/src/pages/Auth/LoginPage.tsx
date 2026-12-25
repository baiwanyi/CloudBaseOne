/**
 * 登录页组装层：连接 useLogin 与登录表单卡片，按初始化状态切换表单与占位提示。
 * 复用约定：登录编排集中在 useLogin，入口仅解构并透传状态与回调；页面级错误统一由 AppMessage 承载。
 * 关键约束：ready 为 false 时展示未配置提示；封禁态禁用提交；redirect_to 仅接受站内路径。
 */
'use client'

import { IconCloudOff } from '@tabler/icons-react'
import { type ReactElement } from 'react'
import { useCloudBaseReady } from '@apps/cloudbase'
import { useTranslation } from '@apps/hooks'
import { AppMeta } from '@apps/layouts/AppMeta'
import { AppMessage } from '@apps/layouts/AppPage'
import { Empty } from '@packages/components/Empty'
import { useLogin } from './hook/useLogin'
import { LoginFormCard } from './layout/LoginFormCard'

export default function LoginPage(): ReactElement {
    const login = useLogin()
    const { ready: isReady } = useCloudBaseReady()
    const { t } = useTranslation()
    const pageMessage = login.blockMessage.length > 0 ? login.blockMessage : login.errors.general

    return (
        <main className="flex min-h-screen items-center justify-center bg-background">
            <AppMeta>
                <AppMeta.Title>{t('login.title')}</AppMeta.Title>
            </AppMeta>
            {isReady ? (
                <div className="flex w-full max-w-sm flex-col gap-4">
                    {pageMessage !== undefined && pageMessage.length > 0 && (
                        <AppMessage title={pageMessage} variant="destructive" />
                    )}
                    <LoginFormCard login={login} />
                </div>
            ) : (
                <Empty
                    icon={IconCloudOff}
                    title={t('login.notConfigured')}
                    description={t('login.notConfiguredDescription')}
                />
            )}
        </main>
    )
}
