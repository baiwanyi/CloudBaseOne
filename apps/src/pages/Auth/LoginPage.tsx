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
import { LoginTriangleBackground } from './layout/LoginTriangleBackground'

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
            <section className="relative flex w-full flex-col overflow-hidden bg-background lg:w-3/5">
                <LoginTriangleBackground />
                <header className="relative z-10 flex items-center justify-between px-8 py-6 lg:px-12">
                    <div className="flex items-center gap-2">
                        <IconCloud className="size-6 text-primary" />
                        <span className="text-base font-semibold text-foreground">{appInfo.name}</span>
                    </div>
                    <Button
                        variant="ghost"
                        size="icon"
                        tooltip={lang === 'zh-CN' ? 'Switch to English' : '切换为简体中文'}
                        aria-label={t('auth.switchLanguage')}
                        onClick={() => setLang(lang === 'zh-CN' ? 'en' : 'zh-CN')}
                    >
                        {lang === 'zh-CN' ? <IconAlphabetChinese className="size-5" /> : <IconAbc className="size-5" />}
                    </Button>
                </header>
                <div className="relative z-10 flex flex-1 items-center justify-center px-6 pb-12">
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
                </div>
                <footer className="absolute bottom-0 flex w-full justify-center pb-6">
                    <span className="text-sm text-foreground/70">{appInfo.copyright}</span>
                </footer>
            </section>
            <LoginCarouselPanel items={items} />
        </main>
    )
}
