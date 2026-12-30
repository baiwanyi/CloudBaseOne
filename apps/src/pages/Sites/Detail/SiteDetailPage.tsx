/**
 * 静态站点详情页入口：按页签组织概览、模板设置、内容关联与生成发布。
 * 复用约定：数据由四个子 Hook 提供，页面入口仅负责组装页签与私有布局组件。
 * 关键约束：页面入口不写请求与业务类型；错误统一经 AppMessage 展示。
 */
'use client'

import { useState } from 'react'
import { useParams } from 'react-router'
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

type TabKey = 'overview' | 'templates' | 'contents' | 'builds'

const TABS: ReadonlyArray<{ key: TabKey; label: string }> = [
    { key: 'overview', label: '概览' },
    { key: 'templates', label: '模板设置' },
    { key: 'contents', label: '内容关联' },
    { key: 'builds', label: '生成与发布' },
]

export default function SiteDetailPage(): ReactElement {
    const { id } = useParams<{ id: string }>()
    const siteId = Number(id ?? 0)
    const [tab, setTab] = useState<TabKey>('overview')
    const [uploadPublicId, setUploadPublicId] = useState<string | null>(null)

    const detail = useSiteDetail(siteId)
    const templates = useSiteTemplates(siteId)
    const contents = useSiteContents(siteId)
    const builds = useSiteBuilds(siteId)
    const pageMessage = detail.error ?? detail.actionError ?? templates.error ?? contents.error ?? builds.error
    const isPending = detail.isPending || templates.isPending || contents.isPending || builds.isPending

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{detail.detail?.name ?? `静态站点 #${siteId}`}</AppTitle>
                <AppDescription>模板渲染生成 HTML 静态站点，独立域名访问</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <div className="mb-4 flex flex-wrap gap-2">
                    {TABS.map((item) => (
                        <Button key={item.key} type="button" size="sm"
                            variant={tab === item.key ? 'default' : 'outline'}
                            onClick={() => setTab(item.key)}>{item.label}</Button>
                    ))}
                </div>
                {detail.detail === null ? (
                    <p className="text-sm text-muted-foreground">{detail.isLoading ? '加载中…' : '站点不存在'}</p>
                ) : (
                    <>
                        {tab === 'overview' && (
                            <SiteOverview detail={detail.detail} isPending={isPending}
                                onSaveSettings={detail.updateSettings} onSyncUnpublished={detail.syncUnpublished} />
                        )}
                        {tab === 'templates' && (
                            <TemplatePanel templates={templates.templates}
                                activeTemplateId={detail.detail.activeTemplateId}
                                isPending={isPending} precheckMessage={templates.precheckMessage}
                                onClearPrecheck={templates.clearPrecheck}
                                onUpload={templates.uploadAndActivate}
                                onActivate={templates.activate} onDelete={templates.remove} />
                        )}
                        {tab === 'contents' && (
                            <ContentLinkPanel contents={contents.contents} candidates={contents.candidates}
                                isPending={isPending} requiresIndexRefresh={contents.requiresIndexRefresh}
                                onClearIndexRefresh={contents.clearIndexRefresh}
                                onLink={contents.link} onUnlink={contents.unlink} onRender={contents.render}
                                onUploadPage={setUploadPublicId} />
                        )}
                        {tab === 'builds' && (
                            <BuildPanel builds={builds.builds} isPending={isPending}
                                onGeneratePreview={builds.generatePreview}
                                onPublish={builds.publish} onRollback={builds.rollback} />
                        )}
                    </>
                )}
                <PreviewDialog preview={builds.preview} isPending={isPending}
                    onPublish={builds.publish} onClose={builds.clearPreview} />
                <PageUploadDialog publicId={uploadPublicId} isPending={isPending}
                    onUpload={contents.uploadPage} onClose={() => setUploadPublicId(null)} />
            </AppContent>
        </AppPage>
    )
}
