/**
 * 公开配置管理弹窗：展示已公开配置键，并对非加密启用配置项授权公开或撤销。
 * 复用约定：数据与写操作由 OptionsPage 注入的 usePublicOptionKeys 提供，配置项列表复用 management 查询结果；弹窗复用 @packages/components/Dialog。
 * 关键约束：secret 配置不可公开；公开范围仅控制匿名批量读取，不改变配置值本身。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import type { OptionDto } from '@apps/services'
import { Alert } from '@packages/components/Alert'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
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
    const { t } = useTranslation()
    const publicKeys = new Set(keys)
    const grantable = rows.filter((row) => !row.isEncrypted && row.status === 1 && !publicKeys.has(row.key))
    const message = actionError ?? error

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
            title={t('options.public.title')}
            description={t('options.public.description')}
            size="md"
            footerActions={
                <Button type="button" variant="outline" onClick={onClose}>
                    {t('common.close')}
                </Button>
            }
        >
            {message !== null && <Alert title={message} variant="destructive" />}
            <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                    <span className="text-sm text-muted-foreground">
                        {t('options.public.currentKeys', { count: keys.length })}
                    </span>
                    {isLoading ? (
                        <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
                    ) : keys.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t('options.public.empty')}</p>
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
                                        {t('options.public.revoke')}
                                    </Button>
                                </span>
                            ))}
                        </div>
                    )}
                </div>
                <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
                    <span className="text-sm text-muted-foreground">
                        {t('options.public.grantable', { count: grantable.length })}
                    </span>
                    {grantable.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t('options.public.grantableEmpty')}</p>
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
                                        {row.desc ?? t('options.public.noDescription')}
                                    </span>
                                </div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={isSubmitting}
                                    onClick={() => onGrant(row.key)}
                                >
                                    {t('options.public.grant')}
                                </Button>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </Dialog>
    )
}
