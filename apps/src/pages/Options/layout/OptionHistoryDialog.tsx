/**
 * 配置历史弹窗：展示当前配置的修改记录，并支持二次确认回滚到历史旧值。
 * 复用约定：数据与回滚操作由 useOptionHistory 提供，弹窗与表格复用 shadcn 组件。
 * 关键约束：无旧值的历史项不展示回滚入口；回滚需在弹窗内确认后提交，结果由 Hook 刷新列表与提示。
 */
'use client'

import type { OptionHistoryAction, OptionHistoryItem } from '@apps/services'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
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
    return (
        <Dialog
            open={optionKey !== null}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) {
                    setRollbackTarget(null)
                    onClose()
                }
            }}
        >
            <DialogContent className="max-w-4xl">
                <DialogHeader>
                    <DialogTitle>配置历史{optionKey === null ? '' : ` - ${optionKey}`}</DialogTitle>
                    <DialogDescription>
                        查看配置修改记录，可回滚到历史记录变更前的值；回滚会产生新版本与历史记录
                    </DialogDescription>
                </DialogHeader>
                {error !== null && <p className="text-sm text-destructive">{error}</p>}
                {isLoading ? (
                    <div className="flex flex-col gap-2">
                        <Skeleton className="h-8 w-full" />
                        <Skeleton className="h-8 w-full" />
                    </div>
                ) : items.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">暂无配置历史</p>
                ) : (
                    <div className="max-h-96 overflow-y-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>时间</TableHead>
                                    <TableHead>动作</TableHead>
                                    <TableHead>旧值</TableHead>
                                    <TableHead>新值</TableHead>
                                    <TableHead>版本</TableHead>
                                    <TableHead>操作人</TableHead>
                                    <TableHead>操作</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {items.map((item) => (
                                    <TableRow key={item.id}>
                                        <TableCell className="whitespace-nowrap text-xs">
                                            {formatCreatedAt(item.createdAt)}
                                        </TableCell>
                                        <TableCell>{ACTION_LABELS[item.action]}</TableCell>
                                        <TableCell className="max-w-40 truncate text-xs">{item.oldValue ?? '-'}</TableCell>
                                        <TableCell className="max-w-40 truncate text-xs">{item.newValue ?? '-'}</TableCell>
                                        <TableCell className="whitespace-nowrap text-xs">
                                            {item.oldVersion ?? '-'} → {item.newVersion ?? '-'}
                                        </TableCell>
                                        <TableCell className="text-xs">{item.operator ?? '-'}</TableCell>
                                        <TableCell>
                                            {isRollbackEnabled(item) && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={isRollingBack}
                                                    onClick={() => setRollbackTarget(item)}
                                                >
                                                    回滚
                                                </Button>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                )}
                {rollbackTarget !== null && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                        <span>
                            确认回滚到旧值「{rollbackTarget.oldValue ?? ''}」？当前值将被替换并生成新版本。
                        </span>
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
            </DialogContent>
        </Dialog>
    )
}
