/**
 * 媒体引用明细弹窗：展示 cms.upload_relations 关联的内容标题与路径。
 * 复用约定：引用数据由页面子域 Hook useMediaRelations 提供并经 props 注入，不直接请求。
 * 关键约束：引用为空时展示空态，读取失败时展示原始错误文案。
 */
'use client'

import { useTranslation } from '@apps/hooks/useTranslation'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import type { UploadRelationRef } from '@packages/contracts'
import type { ReactElement } from 'react'

interface MediaRelationsDialogProps {
    isOpen: boolean
    relationRefs: UploadRelationRef[]
    error: string | null
    onClose: () => void
}

export function MediaRelationsDialog({
    isOpen,
    relationRefs,
    error,
    onClose,
}: MediaRelationsDialogProps): ReactElement {
    const { t } = useTranslation()

    return (
        <Dialog open={isOpen} onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}>
            <DialogContent className="max-w-lg">
                <DialogHeader><DialogTitle>{t('media.relations')}</DialogTitle></DialogHeader>
                {error && <p className="text-sm text-destructive">{error}</p>}
                {!error && relationRefs.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('media.relationsEmpty')}</p>
                ) : (
                    <ul className="flex flex-col gap-2 text-sm">
                        {relationRefs.map((ref) => (
                            <li key={`${ref.refType}-${ref.refId}`} className="flex items-center justify-between gap-2 rounded border px-3 py-2">
                                <span className="truncate">{ref.postTitle}</span>
                                <span className="text-xs text-muted-foreground">{ref.refType} / {ref.postSlug}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </DialogContent>
        </Dialog>
    )
}
