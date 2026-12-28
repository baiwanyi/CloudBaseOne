/**
 * 公开配置管理弹窗：展示已公开配置键，并对非加密启用配置项授权公开或撤销。
 * 复用约定：数据与写操作由 OptionsPage 注入的 usePublicOptionKeys 提供，配置项列表复用 management 查询结果。
 * 关键约束：secret 配置不可公开；公开范围仅控制匿名批量读取，不改变配置值本身。
 */
'use client'

import type { OptionDto } from '@apps/services'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import type { ReactElement } from 'react'

export interface PublicOptionDialogProps {
    open: boolean
    keys: readonly string[]
    rows: readonly OptionDto[]
    isLoading: boolean
    error: string | null
    actionError: string | null
    isSubmitting: boolean
    onGrant: (key: string) => void
    onRevoke: (key: string) => void
    onClose: () => void
}

export const PublicOptionDialog = ({
    open,
    keys,
    rows,
    isLoading,
    error,
    actionError,
    isSubmitting,
    onGrant,
    onRevoke,
    onClose,
}: PublicOptionDialogProps): ReactElement => {
    const publicKeys = new Set(keys)
    const grantable = rows.filter((row) => !row.isEncrypted && row.status === 1 && !publicKeys.has(row.key))
    const message = actionError ?? error

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent className="max-w-2xl">
                <DialogHeader>
                    <DialogTitle>公开配置</DialogTitle>
                    <DialogDescription>公开配置可被匿名读取；加密配置与停用配置不可公开。</DialogDescription>
                </DialogHeader>
                {message !== null && <p className="text-sm text-destructive">{message}</p>}
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-2">
                        <span className="text-sm text-muted-foreground">当前公开键（{keys.length}）</span>
                        {isLoading ? (
                            <p className="text-sm text-muted-foreground">加载中...</p>
                        ) : keys.length === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无公开配置</p>
                        ) : (
                            <div className="flex flex-wrap gap-2">
                                {keys.map((key) => (
                                    <span
                                        key={key}
                                        className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs"
                                    >
                                        <span className="font-mono">{key}</span>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={isSubmitting}
                                            onClick={() => onRevoke(key)}
                                        >
                                            取消公开
                                        </Button>
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                    <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
                        <span className="text-sm text-muted-foreground">可公开的启用配置项（{grantable.length}）</span>
                        {grantable.length === 0 ? (
                            <p className="text-sm text-muted-foreground">没有可公开的配置项</p>
                        ) : (
                            grantable.map((row) => (
                                <div
                                    key={row.key}
                                    className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                                >
                                    <div className="flex min-w-0 flex-col">
                                        <span className="flex items-center gap-2">
                                            <span className="font-mono text-xs">{row.key}</span>
                                            <Badge variant="secondary">{row.group}</Badge>
                                        </span>
                                        <span className="truncate text-xs text-muted-foreground">
                                            {row.desc ?? '无说明'}
                                        </span>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={isSubmitting}
                                        onClick={() => onGrant(row.key)}
                                    >
                                        公开
                                    </Button>
                                </div>
                            ))
                        )}
                    </div>
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onClose}>
                        关闭
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
