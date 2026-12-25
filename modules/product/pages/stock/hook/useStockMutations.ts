/**
 * 库存写操作 Hook：封装入库与手动调整操作弹窗及提交。
 * 复用约定：数据经 productService 写入，成功后失效库存与商品列表缓存并关闭弹窗。
 * 关键约束：提交前校验数量为非零整数与入库必须为正数，失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { StockOpFormData } from '../Stock.types'
import { productService } from '../../../services/product.service'
import { INITIAL_STOCK_OP_FORM } from '../Stock.types'

export interface UseStockMutationsResult {
    isAdjustOpen: boolean
    adjustForm: StockOpFormData
    updateAdjustForm: (patch: Partial<StockOpFormData>) => void
    openAdjust: () => void
    closeAdjust: () => void
    handleSubmitAdjust: (skuId: number) => void
    isAdjustPending: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useStockMutations = (): UseStockMutationsResult => {
    const queryClient = useQueryClient()
    const [isAdjustOpen, setIsAdjustOpen] = useState(false)
    const [adjustForm, setAdjustForm] = useState<StockOpFormData>(INITIAL_STOCK_OP_FORM)
    const [actionError, setActionError] = useState<string | null>(null)

    const invalidateStock = async (): Promise<void> => {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['product-stock'] }),
            queryClient.invalidateQueries({ queryKey: ['product-products'] }),
        ])
    }

    const inMutation = useMutation({
        mutationFn: (input: { skuId: number; form: StockOpFormData }) =>
            productService.stockIn({
                skuId: input.skuId,
                quantity: input.form.quantity,
                remark: input.form.remark.trim() || null,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidateStock()
            setIsAdjustOpen(false)
            setAdjustForm(INITIAL_STOCK_OP_FORM)
            toast.success('入库成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '入库失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const adjustMutation = useMutation({
        mutationFn: (input: { skuId: number; form: StockOpFormData }) =>
            productService.adjustStock({
                skuId: input.skuId,
                quantity: input.form.quantity,
                remark: input.form.remark.trim() || null,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidateStock()
            setIsAdjustOpen(false)
            setAdjustForm(INITIAL_STOCK_OP_FORM)
            toast.success('库存调整成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '库存调整失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const handleSubmitAdjust = (skuId: number): void => {
        if (!Number.isInteger(adjustForm.quantity) || adjustForm.quantity === 0) {
            setActionError('数量必须为非零整数')
            toast.error('数量必须为非零整数')
            return
        }
        if (adjustForm.mode === 'in' && adjustForm.quantity < 1) {
            setActionError('入库数量必须大于 0')
            toast.error('入库数量必须大于 0')
            return
        }
        setActionError(null)
        if (adjustForm.mode === 'in') inMutation.mutate({ skuId, form: adjustForm })
        else adjustMutation.mutate({ skuId, form: adjustForm })
    }

    return {
        isAdjustOpen,
        adjustForm,
        updateAdjustForm: (patch) => setAdjustForm((previous) => ({ ...previous, ...patch })),
        openAdjust: () => {
            setActionError(null)
            setAdjustForm(INITIAL_STOCK_OP_FORM)
            setIsAdjustOpen(true)
        },
        closeAdjust: () => {
            setActionError(null)
            setIsAdjustOpen(false)
        },
        handleSubmitAdjust,
        isAdjustPending: inMutation.isPending || adjustMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
