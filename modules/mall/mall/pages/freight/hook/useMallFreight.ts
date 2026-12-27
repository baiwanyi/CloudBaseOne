/**
 * 运费模板 Hook：查询模板列表并管理编辑表单、规则换算与保存。
 * 复用约定：queryKey 为 ['mall','freight','list']，写入经 mallAdminService.upsertFreightTemplate。
 * 关键约束：运费以元输入、提交前换算为整数分并校验规则（固定/按地区与地区列表）；保存成功失效列表缓存。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type {
    MallFreightKind,
    MallFreightRule,
    MallFreightTemplateItem,
    MallFreightTemplateUpsertInput,
} from '../../../../../../cloudfunctions/product/mall.contracts'
import { mallAdminService } from '../../../services/mall.service'

export interface FreightFormData {
    readonly name: string
    readonly kind: MallFreightKind
    readonly baseFeeYuan: string
    readonly freeThresholdYuan: string
    readonly regionsText: string
    readonly isDefault: boolean
    readonly enabled: boolean
}

export const EMPTY_FREIGHT_FORM: FreightFormData = {
    name: '',
    kind: 'FIXED',
    baseFeeYuan: '0',
    freeThresholdYuan: '',
    regionsText: '',
    isDefault: false,
    enabled: true,
}

/** 元字符串转整数分：最多两位小数、非负且不超过 10 亿分 */
export function yuanToCents(value: string): number | null {
    const trimmed = value.trim()
    if (trimmed.length === 0) return null
    if (!/^\d{1,8}(\.\d{1,2})?$/u.test(trimmed)) return null
    const [integerPart = '0', decimalPart = ''] = trimmed.split('.')
    const cents = Number(integerPart) * 100 + Number(decimalPart.padEnd(2, '0'))
    if (!Number.isSafeInteger(cents) || cents > 1000000000) return null
    return cents
}

export function centsToYuan(cents: number): string {
    return (cents / 100).toFixed(2)
}

/** 将表单转换为服务端规则：基础运费必填，按地区须至少一个地区，免运费门槛选填 */
export function buildFreightRule(form: FreightFormData): MallFreightRule | null {
    const baseFeeCents = yuanToCents(form.baseFeeYuan)
    if (baseFeeCents === null) return null
    const rule: MallFreightRule = { kind: form.kind, baseFeeCents }
    if (form.freeThresholdYuan.trim().length > 0) {
        const freeThresholdCents = yuanToCents(form.freeThresholdYuan)
        if (freeThresholdCents === null) return null
        rule.freeThresholdCents = freeThresholdCents
    }
    if (form.kind === 'REGION') {
        const regions = form.regionsText
            .split(/[，,]/u)
            .map((item) => item.trim())
            .filter((item) => item.length > 0)
        if (regions.length === 0 || regions.length > 100) return null
        rule.regions = regions
    }
    return rule
}

/** 描述运费规则用于列表展示 */
export function describeFreightRule(rule: MallFreightRule): string {
    const base = rule.baseFeeCents === undefined ? '未设置运费' : `基础运费 ¥${centsToYuan(rule.baseFeeCents)}`
    const kindText = rule.kind === 'REGION' ? `按地区（${(rule.regions ?? []).length} 个地区）` : '固定运费'
    const threshold =
        rule.freeThresholdCents === undefined ? '' : `，满 ¥${centsToYuan(rule.freeThresholdCents)} 免运费`
    return `${kindText}：${base}${threshold}`
}

export function toFreightForm(template: MallFreightTemplateItem): FreightFormData {
    return {
        name: template.name,
        kind: template.rule.kind === 'REGION' ? 'REGION' : 'FIXED',
        baseFeeYuan: template.rule.baseFeeCents === undefined ? '' : centsToYuan(template.rule.baseFeeCents),
        freeThresholdYuan:
            template.rule.freeThresholdCents === undefined ? '' : centsToYuan(template.rule.freeThresholdCents),
        regionsText: (template.rule.regions ?? []).join(', '),
        isDefault: template.isDefault,
        enabled: template.status === 1,
    }
}

export interface UseMallFreightResult {
    readonly templates: readonly MallFreightTemplateItem[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly refresh: () => void
    readonly isFormOpen: boolean
    readonly editingId: number | null
    readonly form: FreightFormData
    readonly formError: string | null
    readonly isSaving: boolean
    readonly openCreate: () => void
    readonly openEdit: (template: MallFreightTemplateItem) => void
    readonly closeForm: () => void
    readonly updateForm: (patch: Partial<FreightFormData>) => void
    readonly handleSave: () => Promise<boolean>
    readonly handleSetDefault: (template: MallFreightTemplateItem) => Promise<void>
}

function messageOf(error: unknown, fallback: string): string | null {
    if (error === null || error === undefined) return null
    return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

export function useMallFreight(): UseMallFreightResult {
    const queryClient = useQueryClient()
    const [isFormOpen, setFormOpen] = useState(false)
    const [editingId, setEditingId] = useState<number | null>(null)
    const [form, setForm] = useState<FreightFormData>(EMPTY_FREIGHT_FORM)
    const [formError, setFormError] = useState<string | null>(null)

    const listQuery = useQuery({
        queryKey: ['mall', 'freight', 'list'],
        queryFn: () => mallAdminService.listFreightTemplates(),
    })

    const mutation = useMutation({
        mutationFn: (input: MallFreightTemplateUpsertInput) => mallAdminService.upsertFreightTemplate(input),
        onSuccess: async () => {
            toast.success('运费模板已保存')
            await queryClient.invalidateQueries({ queryKey: ['mall', 'freight'] })
        },
        onError: (error) => {
            toast.error(error instanceof Error && error.message.length > 0 ? error.message : '运费模板保存失败')
        },
    })

    const handleSave = async (): Promise<boolean> => {
        const name = form.name.trim()
        if (name.length === 0) {
            setFormError('请输入模板名称')
            return false
        }
        const rule = buildFreightRule(form)
        if (rule === null) {
            setFormError('请检查运费金额与地区设置（元最多两位小数，按地区至少一个地区）')
            return false
        }
        setFormError(null)
        const payload: MallFreightTemplateUpsertInput = {
            name,
            rule,
            isDefault: form.isDefault,
            status: form.enabled ? 1 : 0,
            ...(editingId === null ? {} : { id: editingId }),
        }
        try {
            await mutation.mutateAsync(payload)
            setFormOpen(false)
            setEditingId(null)
            setForm(EMPTY_FREIGHT_FORM)
            return true
        } catch {
            return false
        }
    }

    const handleSetDefault = async (template: MallFreightTemplateItem): Promise<void> => {
        try {
            await mutation.mutateAsync({
                id: template.id,
                name: template.name,
                rule: template.rule,
                status: template.status,
                isDefault: true,
            })
        } catch {
            return
        }
    }

    return {
        templates: listQuery.data?.items ?? [],
        isLoading: listQuery.isLoading,
        error: messageOf(listQuery.error, '获取运费模板失败'),
        refresh: () => {
            void queryClient.invalidateQueries({ queryKey: ['mall', 'freight'] })
        },
        isFormOpen,
        editingId,
        form,
        formError,
        isSaving: mutation.isPending,
        openCreate: () => {
            setEditingId(null)
            setForm(EMPTY_FREIGHT_FORM)
            setFormError(null)
            setFormOpen(true)
        },
        openEdit: (template) => {
            setEditingId(template.id)
            setForm(toFreightForm(template))
            setFormError(null)
            setFormOpen(true)
        },
        closeForm: () => {
            setFormOpen(false)
            setEditingId(null)
            setFormError(null)
        },
        updateForm: (patch) => setForm((prev) => ({ ...prev, ...patch })),
        handleSave,
        handleSetDefault,
    }
}
