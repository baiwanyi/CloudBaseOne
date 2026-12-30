/**
 * 系统配置列表表格：展示配置项键、配置值、类型、状态与行操作，并承载加载态。
 * 复用约定：由 OptionsPage 注入展平后的 DTO 与操作回调，不直接访问配置服务或 Hook；
 * 卡片、列渲染与三态展示统一复用 @packages/components/DataTable。
 * 关键约束：写操作进行中禁用全部行内按钮；状态以 status === 1 为启用；secret 值仅展示后端脱敏掩码。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import type { OptionDto } from '@apps/services'
import { CardHeader, CardTitle } from '@components/ui/card'
import { Button } from '@packages/components/Button'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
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
    const columns: Column<OptionDto>[] = [
        { key: 'key', header: t('options.label.key'), dataIndex: 'key', className: 'font-mono text-sm' },
        { key: 'value', header: t('options.label.value'), dataIndex: 'value', className: 'max-w-48 truncate' },
        { key: 'valueType', header: t('options.label.valueType'), dataIndex: 'valueType' },
        {
            key: 'status',
            header: t('common.status'),
            render: (item) => (item.status === 1 ? t('common.enabled') : t('common.disabled')),
        },
        {
            key: 'actions',
            header: t('common.operation'),
            render: (item) => (
                <div className="flex gap-2">
                    <Button variant="outline" size="sm" disabled={isSubmitting} onClick={() => onEdit(item)}>
                        {t('common.edit')}
                    </Button>
                    <Button variant="outline" size="sm" disabled={isSubmitting} onClick={() => onToggle(item)}>
                        {item.status === 1 ? t('common.disabled') : t('common.enabled')}
                    </Button>
                    <Button variant="outline" size="sm" disabled={isSubmitting} onClick={() => onHistory(item)}>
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
            ),
        },
    ]

    return (
        <DataTable
            header={
                <CardHeader>
                    <CardTitle>{t('options.title')}</CardTitle>
                </CardHeader>
            }
            columns={columns}
            data={rows}
            rowKey="key"
            isLoading={isLoading}
        />
    )
}
