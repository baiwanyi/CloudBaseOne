/**
 * 日志详情弹窗：展示单条运维日志的基础信息与前后 Diff 脱敏内容。
 * 复用约定：详情数据与加载状态由 LoggingPage 注入，弹窗复用 @packages/components/Dialog，类型文案复用 Logging.types。
 * 关键约束：只渲染服务端已掩码的 Diff 对象，不展示响应体原文或凭据。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import type { OperationLogDetailDto } from '@packages/contracts'
import { LOG_TYPE_LABELS } from '../Logging.types'

function JsonBlock({ value }: { value: Record<string, unknown> | null }): ReactElement {
    const { t } = useTranslation()
    if (value === null) return <p className="text-xs text-muted-foreground">{t('logging.label.none')}</p>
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
}: OperationLogDetailDialogProps): ReactElement => {
    const { t } = useTranslation()
    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
            title={`${t('logging.detail.title')}${detail === null ? '' : ` - #${detail.id}`}`}
            size="lg"
            footerActions={
                <Button variant="outline" onClick={onClose}>
                    {t('common.close')}
                </Button>
            }
        >
            {error !== null && <Alert title={error} variant="destructive" />}
            {isLoading ? (
                <Skeleton className="h-32 w-full" />
            ) : detail === null ? (
                <p className="py-4 text-center text-sm text-muted-foreground">{t('logging.detail.empty')}</p>
            ) : (
                <div className="flex flex-col gap-3 text-sm">
                    <div className="grid gap-2 md:grid-cols-2">
                        <span>
                            {t('common.time')}：{detail.createdAt}
                        </span>
                        <span>
                            {t('common.type')}：{t(LOG_TYPE_LABELS[detail.type])}
                        </span>
                        <span>
                            {t('logging.table.operator')}：{detail.userName ?? '-'}（{detail.userId ?? '-'}）
                        </span>
                        <span>
                            {t('logging.detail.module')}：{detail.module.length > 0 ? detail.module : '-'}
                        </span>
                        <span>
                            {t('logging.detail.action')}：{detail.action.length > 0 ? detail.action : '-'}
                        </span>
                        <span>
                            {t('logging.detail.target')}：{detail.targetId ?? '-'}
                        </span>
                        <span>
                            {t('logging.detail.api')}：{detail.apiMethod ?? '-'} {detail.apiPath ?? ''}
                        </span>
                        <span>IP：{detail.ip ?? '-'}</span>
                    </div>
                    <div>{detail.message.length > 0 ? detail.message : '-'}</div>
                    <div className="grid gap-3 md:grid-cols-2">
                        <div>
                            <p className="mb-1 text-xs text-muted-foreground">{t('logging.detail.before')}</p>
                            <JsonBlock value={detail.beforeJson} />
                        </div>
                        <div>
                            <p className="mb-1 text-xs text-muted-foreground">{t('logging.detail.after')}</p>
                            <JsonBlock value={detail.afterJson} />
                        </div>
                    </div>
                </div>
            )}
        </Dialog>
    )
}
