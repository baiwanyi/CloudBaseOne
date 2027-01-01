/**
 * 配置连接测试弹窗：输入目标地址并由服务端探测连通性，展示状态码、耗时或禁用原因。
 * 复用约定：探测经 useTestConnection 调用后端端点，弹窗复用 @packages/components/Dialog。
 * 关键约束：仅展示服务端返回的可达状态与耗时，不回显目标响应体与凭据；关闭时清除本次结果。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import type { TestConnectionResult } from '@apps/services'
import { Input } from '@components/ui/input'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import { useTestConnection } from '../hook/useTestConnection'

export interface OptionTestConnectionDialogProps {
    open: boolean
    onClose: () => void
}

export const OptionTestConnectionDialog = ({ open, onClose }: OptionTestConnectionDialogProps): ReactElement => {
    const { t } = useTranslation()
    const { testConnection, isTesting, error, reset } = useTestConnection()
    const [url, setUrl] = useState('')
    const [result, setResult] = useState<TestConnectionResult | null>(null)

    const handleClose = (): void => {
        setUrl('')
        setResult(null)
        reset()
        onClose()
    }

    const handleSubmit = async (): Promise<void> => {
        const trimmed = url.trim()
        if (trimmed.length === 0) return
        setResult(null)
        const data = await testConnection(trimmed)
        if (data !== null) setResult(data)
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) handleClose()
            }}
            title={t('options.test.title')}
            description={t('options.test.description')}
            size="md"
            footerActions={
                <Button variant="outline" onClick={handleClose}>
                    {t('common.close')}
                </Button>
            }
        >
            <div className="flex gap-2">
                <Input
                    placeholder="https://api.example.com/health"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                />
                <Button
                    disabled={isTesting || url.trim().length === 0}
                    onClick={() => {
                        void handleSubmit()
                    }}
                >
                    {isTesting ? t('options.test.testing') : t('options.test.start')}
                </Button>
            </div>
            {error !== null && <Alert title={error} variant="destructive" />}
            {result !== null && (
                <div className="rounded-md border p-3 text-sm">
                    <p>{result.message}</p>
                    <p className="text-xs text-muted-foreground">
                        {result.status === null ? t('options.test.noStatus') : `HTTP ${result.status}`} ·{' '}
                        {t('options.test.duration')} {result.latencyMs} ms
                    </p>
                </div>
            )}
        </Dialog>
    )
}
