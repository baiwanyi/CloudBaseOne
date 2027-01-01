/**
 * 配置历史弹窗：展示当前配置的修改记录，并支持二次确认回滚到历史旧值。
 * 复用约定：数据与回滚操作由 useOptionHistory 提供，弹窗复用 @packages/components/Dialog，
 * 历史列表复用 @packages/components/DataTable 并启用虚拟滚动承载长记录。
 * 关键约束：无旧值的历史项不展示回滚入口；回滚需在弹窗内确认后提交，结果由 Hook 刷新列表与提示。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import type { OptionHistoryAction, OptionHistoryItem } from '@apps/services'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import { Dialog } from '@packages/components/Dialog'
import type { ReactElement } from 'react'
import { useOptionHistory } from '../hook/useOptionHistory'

/** 动作文案（i18n key），由组件经 useTranslation 翻译 */
const ACTION_LABELS: Readonly<Record<OptionHistoryAction, string>> = {
    create: 'options.history.action.create',
    update: 'options.history.action.update',
    toggle: 'options.history.action.toggle',
    delete: 'options.history.action.delete',
    rollback: 'options.history.action.rollback',
}

function formatCreatedAt(value: number): string {
    if (!Number.isFinite(value) || value <= 0) return '-'
    return new Date(value).toLocaleString('zh-CN')
}

function isRollbackEnabled(item: OptionHistoryItem): boolean {
    return item.oldValue !== null && item.action !== 'create'
}

export interface OptionHistoryDialogProps {
    optionKey: string | null
    onClose: () => void
}

export const OptionHistoryDialog = ({ optionKey, onClose }: OptionHistoryDialogProps): ReactElement => {
    const { t } = useTranslation()
    const { items, isLoading, error, rollbackTarget, setRollbackTarget, handleRollback, isRollingBack } =
        useOptionHistory(optionKey)
    const columns: Column<OptionHistoryItem>[] = [
        {
            key: 'createdAt',
            header: t('common.time'),
            className: 'whitespace-nowrap text-xs',
            render: (item) => formatCreatedAt(item.createdAt),
        },
        { key: 'action', header: t('common.operation'), render: (item) => t(ACTION_LABELS[item.action]) },
        {
            key: 'oldValue',
            header: t('options.history.oldValue'),
            dataIndex: 'oldValue',
            className: 'max-w-40 truncate text-xs',
        },
        {
            key: 'newValue',
            header: t('options.history.newValue'),
            dataIndex: 'newValue',
            className: 'max-w-40 truncate text-xs',
        },
        {
            key: 'version',
            header: t('options.history.version'),
            className: 'whitespace-nowrap text-xs',
            render: (item) => `${item.oldVersion ?? '-'} → ${item.newVersion ?? '-'}`,
        },
        { key: 'operator', header: t('options.history.operator'), dataIndex: 'operator', className: 'text-xs' },
        {
            key: 'actions',
            header: t('common.operation'),
            render: (item) =>
                isRollbackEnabled(item) && (
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={isRollingBack}
                        onClick={() => setRollbackTarget(item)}
                    >
                        {t('options.history.action.rollback')}
                    </Button>
                ),
        },
    ]

    return (
        <Dialog
            open={optionKey !== null}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) {
                    setRollbackTarget(null)
                    onClose()
                }
            }}
            title={`${t('options.history.title')}${optionKey === null ? '' : ` - ${optionKey}`}`}
            description={t('options.history.description')}
            size="lg"
            showFooter={false}
        >
            {error !== null && <Alert title={error} variant="destructive" />}
            <DataTable
                columns={columns}
                data={items}
                isLoading={isLoading}
                emptyText={t('options.history.empty')}
                maxHeight="24rem"
                virtualized
            />
            {rollbackTarget !== null && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                    <span>{t('options.history.confirmRollback', { value: rollbackTarget.oldValue ?? '' })}</span>
                    <div className="flex gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={isRollingBack}
                            onClick={() => setRollbackTarget(null)}
                        >
                            {t('common.cancel')}
                        </Button>
                        <Button size="sm" disabled={isRollingBack} onClick={handleRollback}>
                            {isRollingBack ? t('options.history.rollingBack') : t('options.history.confirm')}
                        </Button>
                    </div>
                </div>
            )}
        </Dialog>
    )
}
