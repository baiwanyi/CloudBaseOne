/**
 * 站点模板 Hook：模板版本列表、上传并激活模板包与删除未引用模板。
 * 复用约定：服务层统一经 /static_sites，预签名直传由 uploadPackageToSignedUrl 封装。
 * 关键约束：上传后自动触发激活预检；预检报告由后端返回，失败信息中文展示。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { staticSitesService, uploadPackageToSignedUrl } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { SiteTemplateItem } from '@packages/contracts'

export interface UseSiteTemplatesResult {
    templates: SiteTemplateItem[]
    isLoading: boolean
    isPending: boolean
    error: string | null
    precheckMessage: string | null
    clearPrecheck: () => void
    uploadAndActivate: (file: File, name: string, version: string) => void
    activate: (templateId: number) => void
    remove: (templateId: number) => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useSiteTemplates = (siteId: number): UseSiteTemplatesResult => {
    const queryClient = useQueryClient()
    const [error, setError] = useState<string | null>(null)
    const [precheckMessage, setPrecheckMessage] = useState<string | null>(null)
    const query = useQuery({
        queryKey: ['static-sites', siteId, 'templates', 'list'],
        queryFn: () => staticSitesService.listTemplates(siteId),
        enabled: siteId > 0,
    })
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['static-sites'] }).then(() => undefined)

    const uploadMutation = useMutation({
        mutationFn: async (input: { file: File; name: string; version: string }) => {
            const session = await staticSitesService.createTemplateUpload({
                siteId, name: input.name, version: input.version, sizeBytes: input.file.size,
            })
            await uploadPackageToSignedUrl(session.signedUrl, input.file)
            return staticSitesService.activateTemplate(session.templateId)
        },
        onSuccess: async () => {
            setError(null)
            setPrecheckMessage('模板预检通过并已激活')
            await invalidate()
            toastSuccess('模板已激活')
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, '模板上传或激活失败')
            setError(message)
            toastFailure(message)
        },
    })
    const activateMutation = useMutation({
        mutationFn: (templateId: number) => staticSitesService.activateTemplate(templateId),
        onSuccess: async () => {
            setError(null)
            setPrecheckMessage('模板预检通过并已激活')
            await invalidate()
            toastSuccess('模板已激活')
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, '模板激活失败')
            setError(message)
            toastFailure(message)
        },
    })
    const deleteMutation = useMutation({
        mutationFn: (templateId: number) => staticSitesService.deleteTemplate(templateId),
        onSuccess: async () => {
            setError(null)
            await invalidate()
            toastSuccess('模板已删除')
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, '模板删除失败')
            setError(message)
            toastFailure(message)
        },
    })

    return {
        templates: query.data ?? [],
        isLoading: query.isLoading,
        isPending: uploadMutation.isPending || activateMutation.isPending || deleteMutation.isPending,
        error,
        precheckMessage,
        clearPrecheck: () => setPrecheckMessage(null),
        uploadAndActivate: (file, name, version) => uploadMutation.mutate({ file, name, version }),
        activate: (templateId) => activateMutation.mutate(templateId),
        remove: (templateId) => deleteMutation.mutate(templateId),
    }
}
