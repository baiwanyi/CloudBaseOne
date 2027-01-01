/**
 * 文件用量统计卡片区：展示文件总数、存储占用与按模块分布统计。
 * 复用约定：数据由 useFiles 的用量查询注入，模块标签经 moduleLabels 传入，文件大小经 formatFileSize 格式化。
 * 关键约束：无请求与业务状态；用量为空或尚无模块记录时展示占位文案，不自行推断模块分布。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Badge } from '@packages/components/Badge'
import type { FileUsageResult } from '@packages/contracts'
import { formatFileSize } from '@packages/shared-utils/format'
import type { ReactElement, ReactNode } from 'react'

interface UsageStatCardProps {
    title: string
    children: ReactNode
}

function UsageStatCard({ title, children }: UsageStatCardProps): ReactElement {
    return (
        <Card>
            <CardHeader>
                <CardTitle>{title}</CardTitle>
            </CardHeader>
            <CardContent>{children}</CardContent>
        </Card>
    )
}

export interface FileUsageSummaryProps {
    usage: FileUsageResult | null
    moduleLabels: ReadonlyMap<string, string>
}

export function FileUsageSummary({ usage, moduleLabels }: FileUsageSummaryProps): ReactElement {
    const { t } = useTranslation()
    return (
        <div className="grid gap-3 md:grid-cols-3 mb-3">
            <UsageStatCard title={t('files.summary.total')}>
                <p className="text-2xl font-semibold">{usage?.totalFiles ?? 0}</p>
            </UsageStatCard>
            <UsageStatCard title={t('files.summary.storage')}>
                <p className="text-2xl font-semibold">{formatFileSize(usage?.totalSizeBytes ?? 0)}</p>
            </UsageStatCard>
            <UsageStatCard title={t('files.summary.modules')}>
                {usage === null || usage.byModule.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('files.summary.empty')}</p>
                ) : (
                    <div className="flex flex-wrap gap-2">
                        {usage.byModule.map((entry) => (
                            <Badge key={entry.module} variant="secondary">
                                {t('files.summary.moduleEntry', {
                                    module: moduleLabels.get(entry.module) ?? entry.module,
                                    count: entry.fileCount,
                                    size: formatFileSize(entry.sizeBytes),
                                })}
                            </Badge>
                        ))}
                    </div>
                )}
            </UsageStatCard>
        </div>
    )
}
