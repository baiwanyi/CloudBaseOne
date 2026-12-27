/**
 * 积分计费 Hook：查询余额、策略、单价目录与加量包，并提交策略更新。
 * 复用约定：queryKey 聚合于 ['credit', ...]；写入经 creditService.updatePolicy，成功后失效策略缓存。
 * 关键约束：策略表单提交前完成校验（阈值 1~100 整数、倍率 0.1~10、透支额度 0~100000000 整数）。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type {
    CreditBalanceDto,
    CreditPackItem,
    CreditPolicyDto,
    CreditPolicyUpsertInput,
    CreditPriceCatalogItem,
    CreditShortfallStrategy,
} from '../../../../../../cloudfunctions/credit/credit.contracts'
import { creditService } from '../../../services/credit.service'

export interface CreditPolicyFormData {
    enabled: boolean
    shortfallStrategy: CreditShortfallStrategy
    overdraftLimit: string
    alertThresholdsText: string
    priceMultipliersText: string
}

const DEFAULT_FORM: CreditPolicyFormData = {
    enabled: true,
    shortfallStrategy: 'STRICT',
    overdraftLimit: '0',
    alertThresholdsText: '80, 50, 20',
    priceMultipliersText: '{}',
}

export function toPolicyForm(policy: CreditPolicyDto): CreditPolicyFormData {
    return {
        enabled: policy.enabled,
        shortfallStrategy: policy.shortfallStrategy,
        overdraftLimit: String(policy.overdraftLimit),
        alertThresholdsText: policy.alertThresholds.join(', '),
        priceMultipliersText: JSON.stringify(policy.priceMultipliers, null, 2),
    }
}

export type ParsePolicyResult =
    | { readonly ok: true; readonly value: CreditPolicyUpsertInput }
    | { readonly ok: false; readonly message: string }

/** 解析并校验策略表单为服务端入参：阈值 1~100 整数、倍率 0.1~10、透支额度 0~100000000 整数 */
export function parsePolicyForm(form: CreditPolicyFormData): ParsePolicyResult {
    const overdraftText = form.overdraftLimit.trim()
    if (!/^\d{1,9}$/u.test(overdraftText)) {
        return { ok: false, message: '透支额度必须为 0~100000000 的整数' }
    }
    const overdraftLimit = Number(overdraftText)
    if (overdraftLimit > 100000000) return { ok: false, message: '透支额度超出上限' }
    const thresholds = form.alertThresholdsText
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    if (thresholds.length > 10) return { ok: false, message: '预警阈值最多 10 个' }
    const alertThresholds: number[] = []
    for (const item of thresholds) {
        if (!/^\d{1,3}$/u.test(item)) return { ok: false, message: '预警阈值须为 1~100 的整数' }
        const value = Number(item)
        if (value < 1 || value > 100) return { ok: false, message: '预警阈值须为 1~100 的整数' }
        alertThresholds.push(value)
    }
    let parsedMultipliers: unknown
    try {
        const text = form.priceMultipliersText.trim()
        parsedMultipliers = JSON.parse(text.length === 0 ? '{}' : text)
    } catch {
        return { ok: false, message: '单价倍率须为合法 JSON 对象' }
    }
    if (typeof parsedMultipliers !== 'object' || parsedMultipliers === null || Array.isArray(parsedMultipliers)) {
        return { ok: false, message: '单价倍率须为合法 JSON 对象' }
    }
    const priceMultipliers: Record<string, number> = {}
    for (const [key, raw] of Object.entries(parsedMultipliers)) {
        if (!/^[a-z][a-z0-9_]{0,63}$/u.test(key)) return { ok: false, message: `倍率键 ${key} 不合法` }
        if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0.1 || raw > 10) {
            return { ok: false, message: `倍率 ${key} 必须为 0.1~10 的数字` }
        }
        priceMultipliers[key] = raw
    }
    return {
        ok: true,
        value: {
            enabled: form.enabled,
            shortfallStrategy: form.shortfallStrategy,
            overdraftLimit,
            alertThresholds,
            priceMultipliers,
        },
    }
}

export interface UseCreditBillingResult {
    readonly balance: CreditBalanceDto | null
    readonly policy: CreditPolicyDto | null
    readonly catalog: readonly CreditPriceCatalogItem[]
    readonly packs: readonly CreditPackItem[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly refresh: () => void
    readonly form: CreditPolicyFormData
    readonly updateForm: (patch: Partial<CreditPolicyFormData>) => void
    readonly formError: string | null
    readonly isSaving: boolean
    readonly handleSave: () => Promise<boolean>
}

function messageOf(error: unknown, fallback: string): string | null {
    if (error === null || error === undefined) return null
    return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

export function useCreditBilling(): UseCreditBillingResult {
    const queryClient = useQueryClient()
    const [draftForm, setDraftForm] = useState<CreditPolicyFormData | null>(null)
    const [formError, setFormError] = useState<string | null>(null)

    const balanceQuery = useQuery({ queryKey: ['credit', 'balance'], queryFn: () => creditService.balance() })
    const policyQuery = useQuery({ queryKey: ['credit', 'policy'], queryFn: () => creditService.policy() })
    const catalogQuery = useQuery({
        queryKey: ['credit', 'price-catalog', 'list'],
        queryFn: () => creditService.priceCatalog(),
    })
    const packsQuery = useQuery({ queryKey: ['credit', 'packs', 'list'], queryFn: () => creditService.packs() })

    const policyData = policyQuery.data ?? null
    const form = draftForm ?? (policyData === null ? DEFAULT_FORM : toPolicyForm(policyData))
    const updateForm = (patch: Partial<CreditPolicyFormData>): void => {
        setDraftForm((prev) => ({ ...(prev ?? form), ...patch }))
    }

    const mutation = useMutation({
        mutationFn: (input: CreditPolicyUpsertInput) => creditService.updatePolicy(input),
        onSuccess: async () => {
            toast.success('积分策略已保存')
            await queryClient.invalidateQueries({ queryKey: ['credit', 'policy'] })
        },
        onError: (error) => {
            toast.error(error instanceof Error && error.message.length > 0 ? error.message : '积分策略保存失败')
        },
    })

    const handleSave = async (): Promise<boolean> => {
        const parsed = parsePolicyForm(form)
        if (!parsed.ok) {
            setFormError(parsed.message)
            return false
        }
        setFormError(null)
        try {
            await mutation.mutateAsync(parsed.value)
            return true
        } catch {
            return false
        }
    }

    const activeError = balanceQuery.error ?? policyQuery.error ?? catalogQuery.error ?? packsQuery.error
    return {
        balance: balanceQuery.data ?? null,
        policy: policyQuery.data ?? null,
        catalog: catalogQuery.data?.items ?? [],
        packs: packsQuery.data?.items ?? [],
        isLoading:
            balanceQuery.isLoading || policyQuery.isLoading || catalogQuery.isLoading || packsQuery.isLoading,
        error: messageOf(activeError, '获取积分计费信息失败'),
        refresh: () => {
            void queryClient.invalidateQueries({ queryKey: ['credit'] })
        },
        form,
        updateForm,
        formError,
        isSaving: mutation.isPending,
        handleSave,
    }
}
