/**
 * 属性分组编辑弹窗：编辑分组名称、备注、排序与状态。
 * 复用约定：表单状态与回调由 AttributesPage 注入，不直接访问服务层。
 * 关键约束：提交期间禁用按钮；关闭时由调用方清理错误信息。
 */
'use client'

import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import type { ProductAttributeGroupItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { GroupFormData } from '../Attributes.types'
import type { FormEvent, ReactElement } from 'react'

export interface AttributeGroupDialogProps {
    open: boolean
    editing: ProductAttributeGroupItem | null
    formData: GroupFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<GroupFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

export const AttributeGroupDialog = ({
    open,
    editing,
    formData,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: AttributeGroupDialogProps): ReactElement => {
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
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{editing === null ? '新建属性分组' : '编辑属性分组'}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="attr-group-name">
                            分组名称 *
                        </label>
                        <Input
                            id="attr-group-name"
                            value={formData.name}
                            maxLength={128}
                            onChange={(event) => onFormChange({ name: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="attr-group-remark">
                            备注
                        </label>
                        <Textarea
                            id="attr-group-remark"
                            rows={2}
                            maxLength={255}
                            value={formData.remark}
                            onChange={(event) => onFormChange({ remark: event.target.value })}
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="attr-group-sort">
                                排序
                            </label>
                            <Input
                                id="attr-group-sort"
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
                            <span className="text-sm text-muted-foreground">状态</span>
                            <label className="flex h-8 items-center gap-2 text-sm">
                                <Checkbox
                                    checked={formData.status === 1}
                                    onCheckedChange={(checked) => onFormChange({ status: checked === true ? 1 : 0 })}
                                />
                                <span>启用</span>
                            </label>
                        </div>
                    </div>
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
