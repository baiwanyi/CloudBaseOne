/**
 * 生成预览弹窗：展示差异摘要、签名预览首页与页面清单，并提供确认发布。
 * 复用约定：预览链接来自私有桶签名集合，所有站内链接已替换为对应签名 URL；弹窗复用 @packages/components/Dialog。
 * 关键约束：签名有效期 900 秒，过期后需重新生成预览；确认发布使用预览对应 buildId。
 */
'use client'

import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import type { SitePreviewResult } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface PreviewDialogProps {
    preview: SitePreviewResult | null
    isPending: boolean
    onPublish: (buildId: number) => void
    onClose: () => void
}

export const PreviewDialog = ({ preview, isPending, onPublish, onClose }: PreviewDialogProps): ReactElement => (
    <Dialog
        open={preview !== null}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
        title={`生成预览 #${preview?.buildId ?? ''}`}
        description={`差异：新增 ${preview?.diffSummary.added.length ?? 0}、修改 ${preview?.diffSummary.modified.length ?? 0}、删除 ${preview?.diffSummary.removed.length ?? 0}。签名链接有效期 ${preview?.expiresInSeconds ?? 900} 秒。`}
        className="sm:max-w-lg"
        footerActions={
            <>
                <Button type="button" variant="outline" onClick={onClose}>
                    取消
                </Button>
                <Button
                    type="button"
                    disabled={isPending || preview === null}
                    onClick={() => {
                        if (preview !== null) onPublish(preview.buildId)
                    }}
                >
                    确认发布
                </Button>
            </>
        }
    >
        {preview !== null && (
            <div className="flex flex-col gap-2 text-sm">
                <a className="text-primary underline" href={preview.indexUrl} target="_blank" rel="noreferrer">
                    打开预览首页
                </a>
                <p className="text-muted-foreground">预览页面清单</p>
                <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
                    {preview.links.map((item) => (
                        <li key={item.path}>
                            <a
                                className="text-primary underline"
                                href={item.signedUrl}
                                target="_blank"
                                rel="noreferrer"
                            >
                                {item.path}
                            </a>
                        </li>
                    ))}
                </ul>
            </div>
        )}
    </Dialog>
)
