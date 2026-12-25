/**
 * 售后模板编辑弹窗：编辑标题、Markdown 正文、排序与状态。
 * 复用约定：正文经 MarkdownEditorField 编辑，插图复用媒体选择器回调。
 * 关键约束：不直接发请求；提交期间禁用按钮；每个弹窗实例使用独立快照路径。
 */
'use client'

import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { MarkdownEditorField } from '@packages/blocks/MarkdownEditor'
import type { ProductAftersaleTemplateItem } from '../../../product.contracts'
import type { AftersaleTemplateFormData } from '../AftersaleTemplates.types'
import type { FormEvent, ReactElement } from 'react'

export interface AftersaleTemplateDialogProps {
    open: boolean
    editing: ProductAftersaleTemplateItem | null
    formData: AftersaleTemplateFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<AftersaleTemplateFormData>) => void
    onPickImage: () => Promise<string | null>
    onSubmit: () => void
    onClose: () => void
}

export const AftersaleTemplateDialog = ({
    open,
    editing,
    formData,
    isSubmitting,
    onFormChange,
    onPickImage,
    onSubmit,
    onClose,
}: AftersaleTemplateDialogProps): ReactElement => {
    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        onSubmit()
    }
    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent className="max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{editing === null ? '新建售后模板' : '编辑售后模板'}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="aftersale-title">
                            模板标题 *
                        </label>
                        <Input
                            id="aftersale-title"
                            maxLength={128}
                            value={formData.title}
                            onChange={(event) => onFormChange({ title: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="aftersale-sort">
                            排序
                        </label>
                        <Input
                            id="aftersale-sort"
                            type="number"
                            min={0}
                            value={String(formData.sort)}
                            onChange={(event) => {
                                const value = Number(event.target.value)
                                onFormChange({ sort: Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0 })
                            }}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">售后说明（Markdown）*</span>
                        <MarkdownEditorField
                            path={`product/aftersale-${String(editing?.id ?? 'new')}.md`}
                            value={formData.content}
                            onChange={(content) => onFormChange({ content })}
                            onRequestImage={onPickImage}
                        />
                    </div>
                    <label className="flex h-8 items-center gap-2 text-sm">
                        <Checkbox
                            checked={formData.status === 1}
                            onCheckedChange={(checked) => onFormChange({ status: checked === true ? 1 : 0 })}
                        />
                        <span>启用</span>
                    </label>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            取消
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                            保存
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
