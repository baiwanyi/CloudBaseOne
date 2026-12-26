/**
 * 配置连接测试弹窗：输入目标地址并由服务端探测连通性，展示状态码、耗时或禁用原因。
 * 复用约定：探测经 useTestConnection 调用后端端点，弹窗与按钮复用 shadcn 组件。
 * 关键约束：仅展示服务端返回的可达状态与耗时，不回显目标响应体与凭据；关闭时清除本次结果。
 */
'use client'

import { useState, type ReactElement } from 'react'
import type { TestConnectionResult } from '@apps/services'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { useTestConnection } from '../hook/useTestConnection'

export interface OptionTestConnectionDialogProps {
    open: boolean
    onClose: () => void
}

export const OptionTestConnectionDialog = ({ open, onClose }: OptionTestConnectionDialogProps): ReactElement => {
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
        >
            <DialogContent className="max-w-2xl">
                <DialogHeader>
                    <DialogTitle>连接测试</DialogTitle>
                    <DialogDescription>由服务端对白名单内的公网地址发起 HEAD 探测，不跟随重定向，不回显响应体与凭据</DialogDescription>
                </DialogHeader>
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
                        {isTesting ? '测试中...' : '测试'}
                    </Button>
                </div>
                {error !== null && <p className="text-sm text-destructive">{error}</p>}
                {result !== null && (
                    <div className="rounded-md border p-3 text-sm">
                        <p>{result.message}</p>
                        <p className="text-xs text-muted-foreground">
                            {result.status === null ? '未获取到 HTTP 状态码' : `HTTP ${result.status}`} · 耗时{' '}
                            {result.latencyMs} ms
                        </p>
                    </div>
                )}
                <DialogFooter>
                    <Button variant="outline" onClick={handleClose}>
                        关闭
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
