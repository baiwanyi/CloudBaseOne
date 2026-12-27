/**
 * 代理商商品范围写操作 Hook：封装范围新增/编辑与删除。
 * 复用约定：弹窗状态由 useFormDialog 管理，成功后失效 agent-scopes 资源缓存。
 * 关键约束：提交前校验代理商 ID 与范围引用；失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useFormDialog } from '@apps/hooks'
import type { AgentScopeItem } from '../../../../../../cloudfunctions/agent/agent.contracts'
import type { AgentScopeFormData } from '../AgentScopes.types'
import { agentService } from '../../../services/agent.service'
import { INITIAL_AGENT_SCOPE_FORM } from '../AgentScopes.types'

export interface UseAgentScopesMutationsResult {
    isOpen: boolean
    editingItem: AgentScopeItem | null
    formData: AgentScopeFormData
    updateForm: (patch: Partial<AgentScopeFormData>) => void
    openCreate: () => void
    openEdit: (item: AgentScopeItem) => void
    close: () => void
    handleSubmit: () => void
    handleDelete: (item: AgentScopeItem) => void
    isPending: boolean
    actionError: string | null
    clearActionError: () => void
}

const mapItemToForm = (item: AgentScopeItem): AgentScopeFormData => ({
    agentId: item.agentId,
    type: item.type,
    refId: item.refId,
    refCode: item.refCode ?? '',
    commissionRate: Number(item.commissionRate),
})

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useAgentScopesMutations = (): UseAgentScopesMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const dialog = useFormDialog<AgentScopeItem, AgentScopeFormData>(INITIAL_AGENT_SCOPE_FORM, mapItemToForm)
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['agent-scopes'] })

    const saveMutation = useMutation({
        mutationFn: (input: { id?: number; data: AgentScopeFormData }) =>
            agentService.upsertAgentScope({
                ...(input.id === undefined ? {} : { id: input.id }),
                agentId: input.data.agentId ?? 0,
                type: input.data.type,
                refId: input.data.type === 3 ? null : input.data.refId,
                refCode: input.data.type === 3 ? input.data.refCode.trim() || null : null,
                commissionRate: input.data.commissionRate,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            dialog.close()
            toast.success(dialog.editingItem === null ? '代理商商品范围已创建' : '代理商商品范围已更新')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '代理商商品范围保存失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (item: AgentScopeItem) => agentService.deleteAgentScope(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toast.success('代理商商品范围已移除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '代理商商品范围删除失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const handleSubmit = (): void => {
        if (dialog.formData.agentId === null) {
            setActionError('请输入代理商 ID')
            toast.error('请输入代理商 ID')
            return
        }
        const hasRef =
            dialog.formData.type === 3 ? dialog.formData.refCode.trim().length > 0 : dialog.formData.refId !== null
        if (!hasRef) {
            setActionError('请选择或填写商品范围引用')
            toast.error('请选择或填写商品范围引用')
            return
        }
        saveMutation.mutate({
            ...(dialog.editingItem === null ? {} : { id: dialog.editingItem.id }),
            data: dialog.formData,
        })
    }

    return {
        isOpen: dialog.isOpen,
        editingItem: dialog.editingItem,
        formData: dialog.formData,
        updateForm: (patch) => dialog.setFormData((previous) => ({ ...previous, ...patch })),
        openCreate: () => {
            setActionError(null)
            dialog.openCreate()
        },
        openEdit: (item) => {
            setActionError(null)
            dialog.openEdit(item)
        },
        close: () => {
            setActionError(null)
            dialog.close()
        },
        handleSubmit,
        handleDelete: (item) => deleteMutation.mutate(item),
        isPending: saveMutation.isPending || deleteMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
