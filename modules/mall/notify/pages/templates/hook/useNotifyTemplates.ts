/**
 * 通知模板 Hook：封装模板列表查询、编辑表单与保存操作。
 * 复用约定：数据与写入经 notifyService，成功后失效 notify-templates 缓存。
 * 关键约束：模板标识与标题必填；保存后版本由服务端自增，失败信息 toast 并回传页面。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { NotifyChannel, NotifyTemplateItem, NotifyTemplateUpsertInput } from '../../../../../../cloudfunctions/service/notify.contracts'
import { notifyService } from '../../../services/notify.service'

export interface TemplateFormData {
    templateKey: string
    title: string
    channel: NotifyChannel
    providerTemplateId: string
    content: string
    enabled: boolean
}

export const INITIAL_TEMPLATE_FORM: TemplateFormData = {
    templateKey: '',
    title: '',
    channel: 'SUBSCRIBE',
    providerTemplateId: '',
    content: '',
    enabled: true,
}

export interface UseNotifyTemplatesResult {
    items: NotifyTemplateItem[]
    isLoading: boolean
    error: string | null
    form: TemplateFormData
    updateForm: (patch: Partial<TemplateFormData>) => void
    editTemplate: (item: NotifyTemplateItem) => void
    resetForm: () => void
    handleSave: () => void
    isSaving: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useNotifyTemplates = (): UseNotifyTemplatesResult => {
    const queryClient = useQueryClient()
    const [form, setForm] = useState<TemplateFormData>(INITIAL_TEMPLATE_FORM)
    const [actionError, setActionError] = useState<string | null>(null)
    const listQuery = useQuery({
        queryKey: ['notify-templates'],
        queryFn: () => notifyService.listTemplates(),
    })
    const saveMutation = useMutation({
        mutationFn: (input: NotifyTemplateUpsertInput) => notifyService.upsertTemplate(input),
        onSuccess: async (result) => {
            setActionError(null)
            await queryClient.invalidateQueries({ queryKey: ['notify-templates'] })
            toast.success(`模板已保存 v${result.version}`)
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '模板保存失败')
            setActionError(message)
            toast.error(message)
        },
    })
    const handleSave = (): void => {
        if (form.templateKey.trim().length === 0 || form.title.trim().length === 0) {
            setActionError('模板标识与标题不能为空')
            toast.error('模板标识与标题不能为空')
            return
        }
        saveMutation.mutate({
            templateKey: form.templateKey.trim(),
            title: form.title.trim(),
            channel: form.channel,
            providerTemplateId: form.providerTemplateId.trim().length > 0 ? form.providerTemplateId.trim() : null,
            content: form.content,
            enabled: form.enabled,
        })
    }
    return {
        items: listQuery.data?.items ?? [],
        isLoading: listQuery.isLoading,
        error: listQuery.error instanceof Error ? listQuery.error.message : null,
        form,
        updateForm: (patch) => setForm((previous) => ({ ...previous, ...patch })),
        editTemplate: (item) =>
            setForm({
                templateKey: item.templateKey,
                title: item.title,
                channel: item.channel,
                providerTemplateId: item.providerTemplateId ?? '',
                content: item.content,
                enabled: item.enabled,
            }),
        resetForm: () => setForm(INITIAL_TEMPLATE_FORM),
        handleSave,
        isSaving: saveMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
