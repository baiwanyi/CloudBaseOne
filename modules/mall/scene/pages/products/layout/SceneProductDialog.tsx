/**
 * 场景商品定价编辑弹窗：配置场景价、推荐位与场景独立库存。
 * 复用约定：表单状态与商品候选项由 DistributionPage 注入，不直接发请求。
 * 关键约束：提交期间禁用按钮；场景价与库存非负。
 */
'use client'

import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { SceneProductItem } from '../../../../../../cloudfunctions/scene/scene.contracts'
import type { SceneProductFormData } from '../SceneProducts.types'
import type { FormEvent, ReactElement } from 'react'

export interface SceneProductDialogProps {
    open: boolean
    editing: SceneProductItem | null
    formData: SceneProductFormData
    products: Array<{ id: number; title: string; code: string | null }>
    isSubmitting: boolean
    onFormChange: (patch: Partial<SceneProductFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

const parseNonNegative = (raw: string, integer = false): number => {
    const value = Number(raw)
    if (!Number.isFinite(value) || value < 0) return 0
    return integer ? Math.floor(value) : value
}

export const SceneProductDialog = ({
    open,
    editing,
    formData,
    products,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: SceneProductDialogProps): ReactElement => {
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
                    <DialogTitle>{editing === null ? '新增场景商品' : '编辑场景商品'}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="scene-id">
                                场景 ID *
                            </label>
                            <Input
                                id="scene-id"
                                type="number"
                                min={1}
                                value={formData.sceneId === null ? '' : String(formData.sceneId)}
                                onChange={(event) => {
                                    const value = Number(event.target.value)
                                    onFormChange({ sceneId: Number.isInteger(value) && value > 0 ? value : null })
                                }}
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <span className="text-sm text-muted-foreground">商品 *</span>
                            <Select
                                value={formData.spuId === null ? undefined : String(formData.spuId)}
                                onValueChange={(next) => {
                                    if (next === null) return
                                    onFormChange({ spuId: Number(next) })
                                }}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue placeholder="选择商品" />
                                </SelectTrigger>
                                <SelectContent>
                                    {products.map((product) => (
                                        <SelectItem key={product.id} value={String(product.id)}>
                                            {product.title}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="scene-price">
                                场景价 *
                            </label>
                            <Input
                                id="scene-price"
                                type="number"
                                min={0}
                                step="0.01"
                                value={formData.price}
                                onChange={(event) => onFormChange({ price: event.target.value })}
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="scene-stock">
                                场景库存
                            </label>
                            <Input
                                id="scene-stock"
                                type="number"
                                min={0}
                                value={String(formData.stock)}
                                onChange={(event) =>
                                    onFormChange({ stock: parseNonNegative(event.target.value, true) })
                                }
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="scene-sort">
                                推荐排序
                            </label>
                            <Input
                                id="scene-sort"
                                type="number"
                                min={0}
                                value={String(formData.recommendSort)}
                                onChange={(event) =>
                                    onFormChange({ recommendSort: parseNonNegative(event.target.value, true) })
                                }
                            />
                        </div>
                    </div>
                    <label className="flex h-8 items-center gap-2 text-sm">
                        <Checkbox
                            checked={formData.isRecommend}
                            onCheckedChange={(checked) => onFormChange({ isRecommend: checked === true })}
                        />
                        <span>推荐到场景轮播位</span>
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
