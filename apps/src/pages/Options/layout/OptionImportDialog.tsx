/**
 * 配置导入弹窗：粘贴导出 JSON 并提交批量导入，展示解析错误与导入中状态。
 * 复用约定：导入经 useOptionsTransfer 调用后端端点，弹窗复用 @packages/components/Dialog。
 * 关键约束：只接受包含 items 数组的 JSON；解析失败不发起请求，成功后清空输入并关闭弹窗。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import { useOptionsTransfer } from '../hook/useOptionsTransfer'

export interface OptionImportDialogProps {
    open: boolean
    onClose: () => void
}

export const OptionImportDialog = ({ open, onClose }: OptionImportDialogProps): ReactElement => {
    const { t } = useTranslation()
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
            setParseError(t('options.import.invalidJson'))
            return
        }
        if (typeof parsed !== 'object' || parsed === null || !('items' in parsed) || !Array.isArray(parsed.items)) {
            setParseError(t('options.import.invalidShape'))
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
            title={t('options.import.title')}
            description={t('options.import.description')}
            size="md"
            footerActions={
                <>
                    <Button variant="outline" onClick={handleClose}>
                        {t('common.cancel')}
                    </Button>
                    <Button
                        disabled={isImporting || text.trim().length === 0}
                        onClick={() => {
                            void handleSubmit()
                        }}
                    >
                        {isImporting ? t('options.import.importing') : t('options.import.start')}
                    </Button>
                </>
            }
        >
            <textarea
                className="min-h-56 w-full rounded-md border bg-background p-2 font-mono text-xs"
                placeholder='{"items":[...]}'
                value={text}
                onChange={(event) => setText(event.target.value)}
            />
            {parseError !== null && <Alert title={parseError} variant="destructive" />}
        </Dialog>
    )
}
