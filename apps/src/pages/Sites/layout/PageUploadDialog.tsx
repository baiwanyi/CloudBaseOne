/**
 * 独立页面上传弹窗：为已关联页面上传 HTML 资源包并覆盖 /p/{publicId}。
 * 复用约定：文件与 injectBase 选项由本组件收集，上传流程由 useSiteContents 执行；弹窗复用 @packages/components/Dialog。
 * 关键约束：默认拒绝相对资源路径；勾选注入 base 后会在 head 注入 <base href>。
 */
'use client'

import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { Checkbox } from '@components/ui/checkbox'
import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import type { ReactElement } from 'react'

export interface PageUploadDialogProps {
    publicId: string | null
    isPending: boolean
    onUpload: (publicId: string, file: File, injectBase: boolean) => void
    onClose: () => void
}

export const PageUploadDialog = ({ publicId, isPending, onUpload, onClose }: PageUploadDialogProps): ReactElement => {
    const { t } = useTranslation()
    const [file, setFile] = useState<File | null>(null)
    const [isBaseInjected, setIsBaseInjected] = useState(false)
    return (
        <Dialog
            open={publicId !== null}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) {
                    setFile(null)
                    setIsBaseInjected(false)
                    onClose()
                }
            }}
            title={t('sites.upload.title')}
            description={t('sites.upload.description', { publicId: publicId ?? '' })}
            footerActions={
                <>
                    <Button type="button" variant="outline" onClick={onClose}>
                        {t('common.cancel')}
                    </Button>
                    <Button
                        type="button"
                        disabled={isPending || file === null || publicId === null}
                        onClick={() => {
                            if (publicId !== null && file !== null) onUpload(publicId, file, isBaseInjected)
                        }}
                    >
                        {t('sites.upload.submit')}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <Input
                    type="file"
                    accept=".zip,application/zip"
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
                <label className="flex h-8 items-center gap-2 text-sm">
                    <Checkbox
                        checked={isBaseInjected}
                        onCheckedChange={(checked) => setIsBaseInjected(checked === true)}
                    />
                    <span>{t('sites.upload.injectBase', { publicId: publicId ?? '' })}</span>
                </label>
            </div>
        </Dialog>
    )
}
