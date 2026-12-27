/**
 * 代理商商品范围编辑弹窗：配置代理商可见范围类型、引用与佣金比例。
 * 复用约定：表单状态与候选项由 DistributionPage 注入，不直接发请求。
 * 关键约束：范围类型为编码商品时填写商品编码，分类/品牌时选择对应选项。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { AgentScopeItem, AgentScopeType } from '../../../../../../cloudfunctions/agent/agent.contracts'
import type { ProductCategoryItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { BrandOption } from '../../../services/agent.service'
import type { AgentScopeFormData } from '../AgentScopes.types'
import type { FormEvent, ReactElement } from 'react'
import { SCOPE_TYPE_LABELS } from '../AgentScopes.types'

export interface AgentScopeDialogProps {
    open: boolean
    editing: AgentScopeItem | null
    formData: AgentScopeFormData
    categories: ProductCategoryItem[]
    brands: BrandOption[]
    isSubmitting: boolean
    onFormChange: (patch: Partial<AgentScopeFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

const SCOPE_TYPES: readonly AgentScopeType[] = [1, 2, 3]

export const AgentScopeDialog = ({
    open,
    editing,
    formData,
    categories,
    brands,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: AgentScopeDialogProps): ReactElement => {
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
                    <DialogTitle>{editing === null ? '新增代理商商品范围' : '编辑代理商商品范围'}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="scope-agent">
                                代理商 ID *
                            </label>
                            <Input
                                id="scope-agent"
                                type="number"
                                min={1}
                                value={formData.agentId === null ? '' : String(formData.agentId)}
                                onChange={(event) => {
                                    const value = Number(event.target.value)
                                    onFormChange({ agentId: Number.isInteger(value) && value > 0 ? value : null })
                                }}
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <span className="text-sm text-muted-foreground">范围类型 *</span>
                            <Select
                                value={String(formData.type)}
                                onValueChange={(next) => {
                                    if (next === null) return
                                    onFormChange({
                                        type: Number(next) as AgentScopeType,
                                        refId: null,
                                        refCode: '',
                                    })
                                }}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {SCOPE_TYPES.map((type) => (
                                        <SelectItem key={type} value={String(type)}>
                                            {SCOPE_TYPE_LABELS[type]}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">范围引用 *</span>
                        {formData.type === 3 ? (
                            <Input
                                placeholder="商品编码（SPU code）"
                                maxLength={64}
                                value={formData.refCode}
                                onChange={(event) => onFormChange({ refCode: event.target.value })}
                            />
                        ) : (
                            <Select
                                value={formData.refId === null ? undefined : String(formData.refId)}
                                onValueChange={(next) => {
                                    if (next === null) return
                                    onFormChange({ refId: Number(next) })
                                }}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue placeholder={formData.type === 1 ? '选择分类' : '选择品牌'} />
                                </SelectTrigger>
                                <SelectContent>
                                    {(formData.type === 1 ? categories : brands).map((option) => (
                                        <SelectItem key={option.id} value={String(option.id)}>
                                            {option.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="scope-rate">
                            佣金比例（0 ~ 1）
                        </label>
                        <Input
                            id="scope-rate"
                            type="number"
                            min={0}
                            max={1}
                            step="0.01"
                            value={String(formData.commissionRate)}
                            onChange={(event) => {
                                const value = Number(event.target.value)
                                onFormChange({
                                    commissionRate: Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0,
                                })
                            }}
                        />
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
