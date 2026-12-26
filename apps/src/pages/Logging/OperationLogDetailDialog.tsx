/**
 * 日志详情弹窗：展示单条运维日志的基础信息与前后 Diff 脱敏内容。
 * 复用约定：详情数据与加载状态由 Logging 页面注入，弹窗与骨架复用 shadcn 组件。
 * 关键约束：只渲染服务端已掩码的 Diff 对象，不展示响应体原文或凭据。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Skeleton } from '@components/ui/skeleton'
import type { OperationLogDetailDto, SystemLogType } from '@packages/contracts'
import type { ReactElement } from 'react'

const TYPE_LABELS: Readonly<Record<SystemLogType, string>> = {
    operation: '操作',
    error: '错误',
    security: '安全',
}

function JsonBlock({ value }: { value: Record<string, unknown> | null }): ReactElement {
    if (value === null) return <p className="text-xs text-muted-foreground">无</p>
    return (
        <pre className="max-h-60 overflow-auto rounded bg-muted p-2 font-mono text-xs">
            {JSON.stringify(value, null, 2)}
        </pre>
    )
}

export interface OperationLogDetailDialogProps {
    open: boolean
    detail: OperationLogDetailDto | null
    isLoading: boolean
    error: string | null
    onClose: () => void
}

export const OperationLogDetailDialog = ({
    open,
    detail,
    isLoading,
    error,
    onClose,
}: OperationLogDetailDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent className="max-w-4xl">
            <DialogHeader>
                <DialogTitle>日志详情{detail === null ? '' : ` - #${detail.id}`}</DialogTitle>
            </DialogHeader>
            {error !== null && <p className="text-sm text-destructive">{error}</p>}
            {isLoading ? (
                <Skeleton className="h-32 w-full" />
            ) : detail === null ? (
                <p className="py-4 text-center text-sm text-muted-foreground">暂无日志详情</p>
            ) : (
                <div className="flex flex-col gap-3 text-sm">
                    <div className="grid gap-2 md:grid-cols-2">
                        <span>时间：{detail.createdAt}</span>
                        <span>类型：{TYPE_LABELS[detail.type]}</span>
                        <span>
                            操作人：{detail.userName ?? '-'}（{detail.userId ?? '-'}）
                        </span>
                        <span>模块：{detail.module.length > 0 ? detail.module : '-'}</span>
                        <span>动作：{detail.action.length > 0 ? detail.action : '-'}</span>
                        <span>对象：{detail.targetId ?? '-'}</span>
                        <span>
                            接口：{detail.apiMethod ?? '-'} {detail.apiPath ?? ''}
                        </span>
                        <span>IP：{detail.ip ?? '-'}</span>
                    </div>
                    <div>{detail.message.length > 0 ? detail.message : '-'}</div>
                    <div className="grid gap-3 md:grid-cols-2">
                        <div>
                            <p className="mb-1 text-xs text-muted-foreground">变更前</p>
                            <JsonBlock value={detail.beforeJson} />
                        </div>
                        <div>
                            <p className="mb-1 text-xs text-muted-foreground">变更后</p>
                            <JsonBlock value={detail.afterJson} />
                        </div>
                    </div>
                </div>
            )}
            <div className="flex justify-end">
                <Button variant="outline" onClick={onClose}>
                    关闭
                </Button>
            </div>
        </DialogContent>
    </Dialog>
)
