/**
 * 配置导入弹窗：粘贴导出 JSON 并提交批量导入，展示解析错误与导入中状态。
 * 复用约定：导入经 useOptionsTransfer 调用后端端点，弹窗与按钮复用 shadcn 组件。
 * 关键约束：只接受包含 items 数组的 JSON；解析失败不发起请求，成功后清空输入并关闭弹窗。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { useOptionsTransfer } from '../hook/useOptionsTransfer'

export interface OptionImportDialogProps {
    open: boolean
    onClose: () => void
}

export const OptionImportDialog = ({ open, onClose }: OptionImportDialogProps): ReactElement => {
    const { importItems, isImporting } = useOptionsTransfer()
    const [text, setText] = useState('')
    const [parseError, setParseError] = useState<string | null>(null)

    const handleClose = (): void => {
        setText('')
        setParseError(null)
        onClose()
    }

    const handleSubmit = async (): Promise<void> => {
        setParseError(null)
        let parsed: unknown
        try {
            parsed = JSON.parse(text)
        } catch {
            setParseError('JSON 格式不合法')
            return
        }
        if (typeof parsed !== 'object' || parsed === null || !('items' in parsed) || !Array.isArray(parsed.items)) {
            setParseError('导入内容须为包含 items 数组的 JSON 对象')
            return
        }
        const result = await importItems(parsed.items)
        if (result !== null) {
            setText('')
            setParseError(null)
            onClose()
        }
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
                    <DialogTitle>导入配置</DialogTitle>
                    <DialogDescription>
                        粘贴导出文件内容（包含 items 数组的 JSON）；同名配置将覆盖更新，校验失败不会写入任何配置
                    </DialogDescription>
                </DialogHeader>
                <textarea
                    className="min-h-56 w-full rounded-md border bg-background p-2 font-mono text-xs"
                    placeholder='{"items":[...]}'
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                />
                {parseError !== null && <p className="text-sm text-destructive">{parseError}</p>}
                <DialogFooter>
                    <Button variant="outline" onClick={handleClose}>
                        取消
                    </Button>
                    <Button
                        disabled={isImporting || text.trim().length === 0}
                        onClick={() => {
                            void handleSubmit()
                        }}
                    >
                        {isImporting ? '导入中...' : '开始导入'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
