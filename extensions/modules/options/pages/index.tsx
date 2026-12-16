/**
 * 系统配置查看页：按分组展示公开白名单配置的当前值。
 * 复用约定：数据来自 usePublicOptions（公开端点），页面壳由 AppPage 提供，不触碰任何管理端点或敏感值。
 * 关键约束：仅展示公开非加密配置；敏感配置项不在此页出现，编辑能力待鉴权链路就绪后接入。
 */
'use client'

import { usePublicOptions } from '@apps/hooks'
import { AppPage } from '@apps/layouts/AppPage'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import type { ReactElement } from 'react'

const PUBLIC_GROUPS: ReadonlyArray<{ title: string; keys: ReadonlyArray<{ key: string; label: string }> }> = [
    {
        title: '站点信息',
        keys: [
            { key: 'site_appname', label: '站点名称' },
            { key: 'site_author', label: '站点作者' },
            { key: 'site_email', label: '联系邮箱' },
            { key: 'site_description', label: '站点描述' },
            { key: 'site_keywords', label: '站点关键词' },
        ],
    },
    {
        title: '运行参数',
        keys: [
            { key: 'page_size', label: '每页条数' },
            { key: 'cloudbase_env_id', label: '云开发环境 ID' },
            { key: 'retention_policy', label: '数据保留策略' },
        ],
    },
]

const ALL_KEYS = PUBLIC_GROUPS.flatMap((group) => group.keys.map((item) => item.key))

export default function OptionsPage(): ReactElement {
    const { values, isLoading, error } = usePublicOptions(ALL_KEYS)

    return (
        <AppPage title="系统配置" description="公开配置项的当前值">
            {error && <p className="mb-4 text-sm text-destructive">{error}</p>}
            <div className="grid gap-4 md:grid-cols-2">
                {PUBLIC_GROUPS.map((group) => (
                    <Card key={group.title}>
                        <CardHeader>
                            <CardTitle>{group.title}</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            {group.keys.map((item) => (
                                <div key={item.key} className="flex flex-col gap-1">
                                    <span className="text-sm text-muted-foreground">{item.label}</span>
                                    {isLoading ? (
                                        <Skeleton className="h-5 w-full" />
                                    ) : (
                                        <span className="break-all text-sm">
                                            {values[item.key] || '未设置'}
                                        </span>
                                    )}
                                </div>
                            ))}
                        </CardContent>
                    </Card>
                ))}
            </div>
        </AppPage>
    )
}
