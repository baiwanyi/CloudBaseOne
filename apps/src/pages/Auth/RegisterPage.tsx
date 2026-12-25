/**
 * 注册页组装层：连接 useRegister 与注册表单卡片，按初始化状态切换表单与占位提示。
 * 复用约定：注册编排集中在 useRegister，入口仅解构并透传状态与回调；页面级错误统一由 AppMessage 承载。
 * 关键约束：ready 为 false 时展示未配置提示；提交中禁止重复提交；仅接受站内 redirect_to 跳转。
 */
'use client'

import { IconCloudOff } from '@tabler/icons-react'
import { type ReactElement } from 'react'
import { useCloudBaseReady } from '@apps/cloudbase'
import { useTranslation } from '@apps/hooks'
import { AppMeta } from '@apps/layouts/AppMeta'
import { AppMessage } from '@apps/layouts/AppPage'
import { Empty } from '@packages/components/Empty'
import { useRegister } from './hook/useRegister'
import { RegisterFormCard } from './layout/RegisterFormCard'

export default function RegisterPage(): ReactElement {
    const register = useRegister()
    const { ready: isReady } = useCloudBaseReady()
    const { t } = useTranslation()
    const pageMessage = register.errors.general

    return (
        <main className="flex min-h-screen items-center justify-center bg-background">
            <AppMeta>
                <AppMeta.Title>{t('login.registerTitle')}</AppMeta.Title>
            </AppMeta>
            {isReady ? (
                <div className="flex w-full max-w-sm flex-col gap-4">
                    {pageMessage !== undefined && pageMessage.length > 0 && (
                        <AppMessage title={pageMessage} variant="destructive" />
                    )}
                    <RegisterFormCard register={register} />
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
