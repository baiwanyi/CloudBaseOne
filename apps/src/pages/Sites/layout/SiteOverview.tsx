/**
 * 站点概览面板：展示独立域名、当前模板与生成版本、待同步下架计数，并编辑站点变量。
 * 复用约定：数据与回调由 SiteDetailPage 注入，本组件仅负责展示与输入收集。
 * 关键约束：模板或站点变量变更后需重新生成站点；CDN 存在分钟级缓存延迟。
 */
'use client'

import { useState } from 'react'
import { Input } from '@components/ui/input'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import type { SiteDetail, SiteSettings } from '@packages/contracts'
import type { ReactElement, SubmitEvent } from 'react'

export interface SiteOverviewProps {
    detail: SiteDetail
    isPending: boolean
    onSaveSettings: (settings: SiteSettings) => void
    onSyncUnpublished: () => void
}

export const SiteOverview = ({ detail, isPending, onSaveSettings, onSyncUnpublished }: SiteOverviewProps): ReactElement => {
    const [title, setTitle] = useState(typeof detail.settings.title === 'string' ? detail.settings.title : '')
    const [description, setDescription] = useState(typeof detail.settings.description === 'string' ? detail.settings.description : '')
    const [logo, setLogo] = useState(typeof detail.settings.logo === 'string' ? detail.settings.logo : '')
    const [footer, setFooter] = useState(typeof detail.settings.footer === 'string' ? detail.settings.footer : '')
    const [ogImage, setOgImage] = useState(typeof detail.settings.ogImage === 'string' ? detail.settings.ogImage : '')
    const [postPath, setPostPath] = useState<'/posts/{slug}' | '/article/{publicId}'>(
        detail.settings.postPath === '/article/{publicId}' ? '/article/{publicId}' : '/posts/{slug}',
    )
    const visitUrl = detail.domain !== null ? `https://${detail.domain}/` : (detail.cdnDomain ?? '')

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        onSaveSettings({
            ...detail.settings,
            title, description, logo, footer, ogImage, postPath,
            allowRawHtml: false,
        })
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="grid grid-cols-2 gap-4 rounded-lg border p-4 text-sm md:grid-cols-4">
                <div><p className="text-muted-foreground">独立域名</p><p className="font-medium">{detail.domain ?? '未配置'}</p></div>
                <div><p className="text-muted-foreground">域名状态</p><Badge variant="outline">{detail.domainStatus}</Badge></div>
                <div><p className="text-muted-foreground">当前模板</p><p className="font-medium">{detail.activeTemplateId === null ? '未激活' : `#${detail.activeTemplateId}`}</p></div>
                <div><p className="text-muted-foreground">线上版本</p><p className="font-medium">{detail.currentBuildId === null ? '未发布' : `#${detail.currentBuildId}`}</p></div>
                <div className="col-span-2"><p className="text-muted-foreground">访问地址</p><p className="font-medium">{visitUrl || '完成域名准备后可用'}</p></div>
                <div className="col-span-2 flex items-center justify-between">
                    <div>
                        <p className="text-muted-foreground">待同步下架</p>
                        <p className="font-medium">{detail.pendingUnpublishCount} 条</p>
                    </div>
                    <Button type="button" variant="outline" disabled={isPending || detail.pendingUnpublishCount === 0}
                        onClick={onSyncUnpublished}>一键同步下架</Button>
                </div>
            </div>
            <p className="text-xs text-muted-foreground">发布后 CDN 可能存在分钟级缓存延迟；生成快照与模板包保存在私有桶。</p>
            <form className="flex max-w-2xl flex-col gap-3" onSubmit={handleSubmit}>
                <h3 className="text-base font-medium">站点变量</h3>
                <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="site-var-title">标题</label>
                        <Input id="site-var-title" value={title} onChange={(event) => setTitle(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="site-var-logo">Logo 地址</label>
                        <Input id="site-var-logo" value={logo} onChange={(event) => setLogo(event.target.value)} />
                    </div>
                </div>
                <div className="flex flex-col gap-1">
                    <label className="text-sm text-muted-foreground" htmlFor="site-var-desc">描述</label>
                    <Input id="site-var-desc" value={description} onChange={(event) => setDescription(event.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="site-var-footer">页脚</label>
                        <Input id="site-var-footer" value={footer} onChange={(event) => setFooter(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="site-var-og">OG 图片</label>
                        <Input id="site-var-og" value={ogImage} onChange={(event) => setOgImage(event.target.value)} />
                    </div>
                </div>
                <div className="flex flex-col gap-1">
                    <label className="text-sm text-muted-foreground" htmlFor="site-post-path">文章路径规则</label>
                    <select id="site-post-path" className="h-9 rounded-md border bg-background px-3 text-sm"
                        value={postPath} onChange={(event) => setPostPath(event.target.value as typeof postPath)}>
                        <option value="/posts/{slug}">/posts/{'{slug}'}</option>
                        <option value="/article/{publicId}">/article/{'{publicId}'}</option>
                    </select>
                </div>
                <div>
                    <Button type="submit" disabled={isPending}>保存设置</Button>
                    <span className="ml-3 text-xs text-muted-foreground">模板或变量变更需重新生成站点</span>
                </div>
            </form>
        </div>
    )
}
