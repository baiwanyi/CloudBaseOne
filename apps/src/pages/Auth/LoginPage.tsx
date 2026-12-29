/**
 * 登录页组装层：左右分栏布局，左侧承载登录表单与语言切换，右侧展示客户故事轮播。
 * 复用约定：登录编排集中在 useLogin，右侧轮播读取公开端点并经 LoginCarouselPanel 渲染；页面级错误由 AppMessage 承载。
 * 关键约束：ready 为 false 时展示未配置提示；封禁态禁用提交；redirect_to 仅接受站内路径；窄屏仅展示登录区。
 */
'use client'

import { IconAbc, IconAlphabetChinese, IconCloud, IconCloudOff } from '@tabler/icons-react'
import { type ReactElement } from 'react'
import { useCloudBaseReady } from '@apps/cloudbase'
import { useSiteMeta, useTranslation } from '@apps/hooks'
import { AppMeta } from '@apps/layouts/AppMeta'
import { AppMessage } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { Empty } from '@packages/components/Empty'
import { useLogin } from './hook/useLogin'
import { useLoginCarouselQuery } from './hook/useLoginCarouselQuery'
import { LoginCarouselPanel } from './layout/LoginCarouselPanel'
import { LoginFormCard } from './layout/LoginFormCard'

export default function LoginPage(): ReactElement {
    const login = useLogin()
    const { ready: isReady } = useCloudBaseReady()
    const { items } = useLoginCarouselQuery()
    const { appInfo } = useSiteMeta()
    const { t, lang, setLang } = useTranslation()
    const pageMessage = login.blockMessage.length > 0 ? login.blockMessage : login.errors.general

    return (
        <main className="flex min-h-screen bg-background">
            <AppMeta>
                <AppMeta.Title>{t('login.title')}</AppMeta.Title>
            </AppMeta>
            {isReady ? (
                <>
                    <section className="relative flex w-full flex-col overflow-hidden bg-linear-to-br from-[#edf5ff] via-[#e3f0ff] to-[#d7e9ff] lg:w-[62.5%]">
                        <div className="pointer-events-none absolute -right-28 -top-24 size-96 rotate-12 rounded-3xl border-24 border-white/35" />
                        <div className="pointer-events-none absolute -bottom-28 right-8 size-80 rotate-45 rounded-3xl border-18 border-white/30" />
                        <header className="relative z-10 flex items-center justify-between px-8 py-6 lg:px-12">
                            <div className="flex items-center gap-2 text-base font-semibold text-foreground">
                                <IconCloud className="size-6 text-blue-600" />
                                <span>{appInfo.name}</span>
                            </div>
                            <Button
                                variant="ghost"
                                size="icon"
                                tooltip={lang === 'zh-CN' ? '切换为 English' : '切换为简体中文'}
                                aria-label="切换语言"
                                onClick={() => setLang(lang === 'zh-CN' ? 'en' : 'zh-CN')}
                            >
                                {lang === 'zh-CN'
                                    ? <IconAlphabetChinese className="size-5" />
                                    : <IconAbc className="size-5" />}
                            </Button>
                        </header>
                        <div className="relative z-10 flex flex-1 items-center justify-center px-6 pb-12">
                            <div className="flex w-full max-w-sm flex-col gap-4">
                                {pageMessage !== undefined && pageMessage.length > 0 && (
                                    <AppMessage title={pageMessage} variant="destructive" />
                                )}
                                <LoginFormCard login={login} />
                            </div>
                        </div>
                    </section>
                    <LoginCarouselPanel items={items} />
                </>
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
