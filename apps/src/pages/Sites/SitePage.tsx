/**
 * 静态站点页入口：唯一站点按页签组织缓存记录、站点配置、模板设置与内容关联。
 * 复用约定：数据由四个子 Hook 提供，页面入口仅负责组装页签与私有布局组件。
 * 关键约束：页面入口不写请求与业务类型；错误统一经 AppMessage 展示。
 */
'use client'

import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { useSiteBuilds } from './hook/useSiteBuilds'
import { useSiteContents } from './hook/useSiteContents'
import { useSiteDetail } from './hook/useSiteDetail'
import { useSiteTemplates } from './hook/useSiteTemplates'
import { BuildPanel } from './layout/BuildPanel'
import { ContentLinkPanel } from './layout/ContentLinkPanel'
import { PageUploadDialog } from './layout/PageUploadDialog'
import { PreviewDialog } from './layout/PreviewDialog'
import { SiteOverview } from './layout/SiteOverview'
import { TemplatePanel } from './layout/TemplatePanel'
import type { ReactElement } from 'react'

type TabKey = 'builds' | 'overview' | 'templates' | 'contents'

const TABS: ReadonlyArray<{ key: TabKey; label: string }> = [
    { key: 'builds', label: 'sites.page.tab.builds' },
    { key: 'overview', label: 'sites.page.tab.overview' },
    { key: 'templates', label: 'sites.page.tab.templates' },
    { key: 'contents', label: 'sites.page.tab.contents' },
]

export default function SitePage(): ReactElement {
    const { t } = useTranslation()
    const [tab, setTab] = useState<TabKey>('builds')
    const [uploadPublicId, setUploadPublicId] = useState<string | null>(null)

    const detail = useSiteDetail()
    const templates = useSiteTemplates()
    const contents = useSiteContents()
    const builds = useSiteBuilds()
    const pageMessage = detail.error ?? detail.actionError ?? templates.error ?? contents.error ?? builds.error
    const isPending = detail.isPending || templates.isPending || contents.isPending || builds.isPending

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{detail.detail?.name ?? t('sites.page.fallbackName')}</AppTitle>
                <AppDescription>{t('sites.page.description')}</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <div className="mb-4 flex flex-wrap gap-2">
                    {TABS.map((item) => (
                        <Button
                            key={item.key}
                            type="button"
                            size="sm"
                            variant={tab === item.key ? 'default' : 'outline'}
                            onClick={() => setTab(item.key)}
                        >
                            {t(item.label)}
                        </Button>
                    ))}
                </div>
                {detail.detail === null ? (
                    <p className="text-sm text-muted-foreground">
                        {detail.isLoading ? t('common.loading') : t('sites.page.notFound')}
                    </p>
                ) : (
                    <>
                        {tab === 'builds' && (
                            <BuildPanel
                                builds={builds.builds}
                                isPending={isPending}
                                onGeneratePreview={builds.generatePreview}
                                onPublish={builds.publish}
                                onRollback={builds.rollback}
                            />
                        )}
                        {tab === 'overview' && (
                            <SiteOverview
                                detail={detail.detail}
                                isPending={isPending}
                                onSaveSettings={detail.updateSettings}
                                onSyncUnpublished={detail.syncUnpublished}
                            />
                        )}
                        {tab === 'templates' && (
                            <TemplatePanel
                                templates={templates.templates}
                                isPending={isPending}
                                precheckMessage={templates.precheckMessage}
                                onClearPrecheck={templates.clearPrecheck}
                                onActivateBuiltin={templates.activateBuiltin}
                                onUpload={templates.uploadAndActivate}
                                onActivate={templates.activate}
                                onDelete={templates.remove}
                            />
                        )}
                        {tab === 'contents' && (
                            <ContentLinkPanel
                                contents={contents.contents}
                                candidates={contents.candidates}
                                isPending={isPending}
                                requiresIndexRefresh={contents.requiresIndexRefresh}
                                onClearIndexRefresh={contents.clearIndexRefresh}
                                onLink={contents.link}
                                onUnlink={contents.unlink}
                                onRender={contents.render}
                                onUploadPage={setUploadPublicId}
                            />
                        )}
                    </>
                )}
                <PreviewDialog
                    preview={builds.preview}
                    isPending={isPending}
                    onPublish={builds.publish}
                    onClose={builds.clearPreview}
                />
                <PageUploadDialog
                    publicId={uploadPublicId}
                    isPending={isPending}
                    onUpload={contents.uploadPage}
                    onClose={() => setUploadPublicId(null)}
                />
            </AppContent>
        </AppPage>
    )
}
