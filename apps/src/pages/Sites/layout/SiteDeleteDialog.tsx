/**
 * 删除站点确认弹窗：要求输入站点标识二次确认，并提示将清理登记桶内全部对象。
 * 复用约定：状态由 useSites 注入，本组件仅负责展示与输入收集。
 * 关键约束：输入标识与站点标识完全一致才允许提交。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import type { SiteItem } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface SiteDeleteDialogProps {
    target: SiteItem | null
    confirmSlug: string
    isSubmitting: boolean
    onConfirmSlugChange: (value: string) => void
    onConfirm: () => void
    onClose: () => void
}

export const SiteDeleteDialog = ({
    target, confirmSlug, isSubmitting, onConfirmSlugChange, onConfirm, onClose,
}: SiteDeleteDialogProps): ReactElement => (
    <Dialog open={target !== null} onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>删除静态站点</DialogTitle>
                <DialogDescription>
                    删除「{target?.name ?? ''}」将清理站点桶与私有桶中的全部对象。请输入站点标识 {target?.slug ?? ''} 确认。
                </DialogDescription>
            </DialogHeader>
            <Input placeholder={target?.slug ?? ''} value={confirmSlug}
                onChange={(event) => onConfirmSlugChange(event.target.value)} />
            <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose}>取消</Button>
                <Button type="button" variant="destructive" disabled={isSubmitting || confirmSlug !== target?.slug}
                    onClick={onConfirm}>确认删除</Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
)
