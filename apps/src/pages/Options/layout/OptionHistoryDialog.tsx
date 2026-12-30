/**
 * 配置历史弹窗：展示当前配置的修改记录，并支持二次确认回滚到历史旧值。
 * 复用约定：数据与回滚操作由 useOptionHistory 提供，弹窗复用 @packages/components/Dialog，
 * 历史列表复用 @packages/components/DataTable 并启用虚拟滚动承载长记录。
 * 关键约束：无旧值的历史项不展示回滚入口；回滚需在弹窗内确认后提交，结果由 Hook 刷新列表与提示。
 */
'use client'

import type { OptionHistoryAction, OptionHistoryItem } from '@apps/services'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import { Dialog } from '@packages/components/Dialog'
import type { ReactElement } from 'react'
import { useOptionHistory } from '../hook/useOptionHistory'

const ACTION_LABELS: Readonly<Record<OptionHistoryAction, string>> = {
    create: '创建',
    update: '更新',
    toggle: '启停',
    delete: '删除',
    rollback: '回滚',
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
    const { items, isLoading, error, rollbackTarget, setRollbackTarget, handleRollback, isRollingBack } =
        useOptionHistory(optionKey)
    const columns: Column<OptionHistoryItem>[] = [
        {
            key: 'createdAt',
            header: '时间',
            className: 'whitespace-nowrap text-xs',
            render: (item) => formatCreatedAt(item.createdAt),
        },
        { key: 'action', header: '动作', render: (item) => ACTION_LABELS[item.action] },
        { key: 'oldValue', header: '旧值', dataIndex: 'oldValue', className: 'max-w-40 truncate text-xs' },
        { key: 'newValue', header: '新值', dataIndex: 'newValue', className: 'max-w-40 truncate text-xs' },
        {
            key: 'version',
            header: '版本',
            className: 'whitespace-nowrap text-xs',
            render: (item) => `${item.oldVersion ?? '-'} → ${item.newVersion ?? '-'}`,
        },
        { key: 'operator', header: '操作人', dataIndex: 'operator', className: 'text-xs' },
        {
            key: 'actions',
            header: '操作',
            render: (item) =>
                isRollbackEnabled(item) && (
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={isRollingBack}
                        onClick={() => setRollbackTarget(item)}
                    >
                        回滚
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
            title={`配置历史${optionKey === null ? '' : ` - ${optionKey}`}`}
            description="查看配置修改记录，可回滚到历史记录变更前的值；回滚会产生新版本与历史记录"
            className="sm:max-w-4xl"
            showFooter={false}
        >
            {error !== null && <Alert title={error} variant="destructive" />}
            <DataTable
                columns={columns}
                data={items}
                isLoading={isLoading}
                emptyText="暂无配置历史"
                maxHeight="24rem"
                virtualized
            />
            {rollbackTarget !== null && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                    <span>确认回滚到旧值「{rollbackTarget.oldValue ?? ''}」？当前值将被替换并生成新版本。</span>
                    <div className="flex gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={isRollingBack}
                            onClick={() => setRollbackTarget(null)}
                        >
                            取消
                        </Button>
                        <Button size="sm" disabled={isRollingBack} onClick={handleRollback}>
                            {isRollingBack ? '回滚中...' : '确认回滚'}
                        </Button>
                    </div>
                </div>
            )}
        </Dialog>
    )
}
