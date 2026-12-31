/**
 * 内容预览弹窗：以 iframe 展示后端按当前激活站点模板渲染出的完整 HTML。
 * 复用约定：弹窗取 @packages/components/Dialog（full 尺寸、隐藏页脚），文案经 useTranslation 注入；
 * iframe 以 srcDoc 承载渲染结果，模板资源地址已由服务端转为绝对公开地址。
 * 关键约束：iframe 使用 sandbox 隔离预览内容，不赋予同源权限；仅展示预览结果，不发起写请求；
 * 未生成预览时关闭弹窗不渲染 iframe。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Dialog } from '@packages/components/Dialog'
import type { ContentPreviewResult } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface ContentPreviewDialogProps {
    readonly preview: ContentPreviewResult | null
    readonly onClose: () => void
}

export function ContentPreviewDialog({ preview, onClose }: ContentPreviewDialogProps): ReactElement {
    const { t } = useTranslation()
    const title = t('content.editor.preview')
    return (
        <Dialog
            open={preview !== null}
            onOpenChange={(nextOpen): void => {
                if (!nextOpen) onClose()
            }}
            title={title}
            description={preview === null ? '' : `${preview.siteName} · ${preview.templateName}`}
            size="full"
            showFooter={false}
            isContentScrollable={false}
        >
            {preview !== null && (
                <iframe
                    title={title}
                    srcDoc={preview.html}
                    sandbox="allow-scripts"
                    className="h-full min-h-0 w-full border-0 bg-white"
                />
            )}
        </Dialog>
    )
}
