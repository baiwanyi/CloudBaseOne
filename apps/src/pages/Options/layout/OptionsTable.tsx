/**
 * 系统配置列表表格：展示配置项键、配置值、类型、状态与行操作，并承载加载骨架。
 * 复用约定：由 OptionsPage 注入展平后的 DTO 与操作回调，不直接访问配置服务或 Hook。
 * 关键约束：写操作进行中禁用全部行内按钮；状态以 status === 1 为启用；secret 值仅展示后端脱敏掩码。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import type { OptionDto } from '@apps/services'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Button } from '@packages/components/Button'
import type { ReactElement } from 'react'

interface OptionsTableProps {
    rows: OptionDto[]
    isLoading: boolean
    isSubmitting: boolean
    onEdit: (item: OptionDto) => void
    onToggle: (item: OptionDto) => void
    onHistory: (item: OptionDto) => void
    onRequestDelete: (key: string) => void
}

export const OptionsTable = ({
    rows,
    isLoading,
    isSubmitting,
    onEdit,
    onToggle,
    onHistory,
    onRequestDelete,
}: OptionsTableProps): ReactElement => {
    const { t } = useTranslation()

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t('options.title')}</CardTitle>
            </CardHeader>
            <CardContent>
                {isLoading ? (
                    <div className="space-y-2">
                        <Skeleton className="h-8 w-full" />
                        <Skeleton className="h-8 w-full" />
                        <Skeleton className="h-8 w-full" />
                    </div>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t('options.label.key')}</TableHead>
                                <TableHead>{t('options.label.value')}</TableHead>
                                <TableHead>{t('options.label.valueType')}</TableHead>
                                <TableHead>{t('common.status')}</TableHead>
                                <TableHead>{t('common.operation')}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.map((item) => (
                                <TableRow key={item.key}>
                                    <TableCell className="font-mono text-sm">{item.key}</TableCell>
                                    <TableCell className="max-w-48 truncate">{item.value}</TableCell>
                                    <TableCell>{item.valueType}</TableCell>
                                    <TableCell>{item.status === 1 ? t('common.enabled') : t('common.disabled')}</TableCell>
                                    <TableCell>
                                        <div className="flex gap-2">
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                disabled={isSubmitting}
                                                onClick={() => onEdit(item)}
                                            >
                                                {t('common.edit')}
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                disabled={isSubmitting}
                                                onClick={() => onToggle(item)}
                                            >
                                                {item.status === 1 ? t('common.disabled') : t('common.enabled')}
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                disabled={isSubmitting}
                                                onClick={() => onHistory(item)}
                                            >
                                                历史
                                            </Button>
                                            <Button
                                                variant="destructive"
                                                size="sm"
                                                disabled={isSubmitting}
                                                onClick={() => onRequestDelete(item.key)}
                                            >
                                                {t('common.delete')}
                                            </Button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </CardContent>
        </Card>
    )
}
