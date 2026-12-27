/**
 * 库存写操作 Hook：封装入库、盘点调整与预估可售查询。
 * 复用约定：写操作经 inventoryService 执行，成功后失效 inventory-stock 前缀缓存。
 * 关键约束：金额输入为元文本，提交前经 parseYuanToCents 转整数分；失败信息 toast 并回传页面。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { parseYuanToCents } from '@packages/fn/amount'
import type { StockAdjustInput, StockInboundInput } from '../../../../../../cloudfunctions/inventory/inventory.contracts'
import { inventoryService } from '../../../services/inventory.service'

export interface InboundFormData {
    skuId: number | null
    quantity: string
    unitCostYuan: string
    supplier: string
}

export interface AdjustFormData {
    skuId: number | null
    stockQty: string
    reason: string
}

export const INITIAL_INBOUND_FORM: InboundFormData = { skuId: null, quantity: '1', unitCostYuan: '', supplier: '' }
export const INITIAL_ADJUST_FORM: AdjustFormData = { skuId: null, stockQty: '0', reason: '' }

export interface UseStockMutationsResult {
    inboundForm: InboundFormData
    adjustForm: AdjustFormData
    updateInboundForm: (patch: Partial<InboundFormData>) => void
    updateAdjustForm: (patch: Partial<AdjustFormData>) => void
    handleInbound: () => void
    handleAdjust: () => void
    handleEstimate: (productSkuId: number) => void
    isSaving: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useStockMutations = (): UseStockMutationsResult => {
    const queryClient = useQueryClient()
    const [inboundForm, setInboundForm] = useState<InboundFormData>(INITIAL_INBOUND_FORM)
    const [adjustForm, setAdjustForm] = useState<AdjustFormData>(INITIAL_ADJUST_FORM)
    const [actionError, setActionError] = useState<string | null>(null)

    const invalidate = (): Promise<void> =>
        queryClient.invalidateQueries({ queryKey: ['inventory-stock'] })

    const inboundMutation = useMutation({
        mutationFn: (input: StockInboundInput) => inventoryService.inboundStock(input),
        onSuccess: async (result) => {
            setActionError(null)
            await invalidate()
            setInboundForm(INITIAL_INBOUND_FORM)
            toast.success(`入库成功，当前库存 ${result.stockQty}，成本价 ${result.unitCostCents} 分`)
        },
        onError: (error: unknown) => onMutationError(error, '入库失败'),
    })

    const adjustMutation = useMutation({
        mutationFn: (input: StockAdjustInput) => inventoryService.adjustStock(input),
        onSuccess: async (result) => {
            setActionError(null)
            await invalidate()
            setAdjustForm(INITIAL_ADJUST_FORM)
            toast.success(result.isChanged ? `盘点已调整，库存 ${result.stockQty}` : '库存无变化，未生成差异流水')
        },
        onError: (error: unknown) => onMutationError(error, '盘点调整失败'),
    })

    const estimateMutation = useMutation({
        mutationFn: (productSkuId: number) => inventoryService.estimateStock({ productSkuId }),
        onSuccess: (result) => {
            setActionError(null)
            toast.success(
                result.mode === 'RECIPE'
                    ? `预估可售 ${result.estimatedCapacity}（配方 v${result.recipeVersion ?? 0}）`
                    : `预估可售 ${result.estimatedCapacity}（按自身库存）`,
            )
        },
        onError: (error: unknown) => onMutationError(error, '预估可售失败'),
    })

    function onMutationError(error: unknown, fallback: string): void {
        const message = getErrorText(error, fallback)
        setActionError(message)
        toast.error(message)
    }

    const handleInbound = (): void => {
        if (inboundForm.skuId === null || inboundForm.unitCostYuan.trim().length === 0) {
            setActionError('请选择 SKU 并填写数量与进货单价')
            toast.error('请选择 SKU 并填写数量与进货单价')
            return
        }
        const quantity = Number(inboundForm.quantity)
        if (!Number.isInteger(quantity) || quantity <= 0) {
            setActionError('入库数量必须为正整数')
            toast.error('入库数量必须为正整数')
            return
        }
        try {
            const unitCostCents = parseYuanToCents(inboundForm.unitCostYuan)
            inboundMutation.mutate({
                skuId: inboundForm.skuId,
                quantity,
                unitCostCents,
                supplier: inboundForm.supplier.trim().length > 0 ? inboundForm.supplier.trim() : null,
            })
        } catch (error) {
            onMutationError(error, '进货单价格式不正确')
        }
    }

    const handleAdjust = (): void => {
        const stockQty = Number(adjustForm.stockQty)
        if (adjustForm.skuId === null || !Number.isInteger(stockQty) || stockQty < 0) {
            setActionError('请选择 SKU 并填写合法库存数量')
            toast.error('请选择 SKU 并填写合法库存数量')
            return
        }
        if (adjustForm.reason.trim().length === 0) {
            setActionError('盘点调整必须填写原因')
            toast.error('盘点调整必须填写原因')
            return
        }
        adjustMutation.mutate({
            skuId: adjustForm.skuId,
            stockQty,
            reason: adjustForm.reason.trim(),
        })
    }

    return {
        inboundForm,
        adjustForm,
        updateInboundForm: (patch) => setInboundForm((previous) => ({ ...previous, ...patch })),
        updateAdjustForm: (patch) => setAdjustForm((previous) => ({ ...previous, ...patch })),
        handleInbound,
        handleAdjust,
        handleEstimate: (productSkuId) => estimateMutation.mutate(productSkuId),
        isSaving: inboundMutation.isPending || adjustMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
