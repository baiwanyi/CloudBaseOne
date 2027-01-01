/**
 * 站点模板 Hook：内置模板一键激活、模板版本列表、上传并激活模板包与删除未引用模板。
 * 复用约定：服务层统一经 /static_sites；内置模板激活由后端直读函数产物模板目录完成，前端仅发起请求；
 * 上传模板走预签名直传由 uploadPackageToSignedUrl 封装。
 * 关键约束：失败信息只写入 error 状态由页面 AppMessage 展示（预检汇总较长），不重复弹 toast；成功提示用 toast。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { staticSitesService, uploadPackageToSignedUrl } from '@apps/services'
import { toastSuccess } from '@packages/components/Toast'
import type { SiteTemplateItem } from '@packages/contracts'

export interface UseSiteTemplatesResult {
    templates: SiteTemplateItem[]
    isLoading: boolean
    isPending: boolean
    error: string | null
    precheckMessage: string | null
    clearPrecheck: () => void
    activateBuiltin: (input: { name: string }) => void
    uploadAndActivate: (file: File, name: string, version: string) => void
    activate: (templateId: number) => void
    remove: (templateId: number) => void
}

export interface BuiltinTemplateInput {
    name: string
    version: string
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useSiteTemplates = (): UseSiteTemplatesResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const [error, setError] = useState<string | null>(null)
    const [precheckMessage, setPrecheckMessage] = useState<string | null>(null)
    const query = useQuery({
        queryKey: ['static-sites', 'templates', 'list'],
        queryFn: () => staticSitesService.listTemplates(),
    })
    const invalidate = (): Promise<void> =>
        queryClient.invalidateQueries({ queryKey: ['static-sites'] }).then(() => undefined)

    const uploadMutation = useMutation({
        mutationFn: async (input: { file: File; name: string; version: string }) => {
            const session = await staticSitesService.createTemplateUpload({
                name: input.name,
                version: input.version,
                sizeBytes: input.file.size,
            })
            await uploadPackageToSignedUrl(session.signedUrl, input.file)
            return staticSitesService.activateTemplate(session.templateId)
        },
        onSuccess: async () => {
            setError(null)
            setPrecheckMessage(t('sites.precheck.passed'))
            await invalidate()
            toastSuccess(t('sites.toast.templateActivated'))
        },
        onError: (cause: unknown) => {
            setError(getErrorText(cause, t('sites.toast.uploadActivateFailed')))
        },
    })
    const builtinMutation = useMutation({
        mutationFn: (input: { name: string }) => staticSitesService.activateBuiltinTemplate({ name: input.name }),
        onSuccess: async () => {
            setError(null)
            setPrecheckMessage(t('sites.precheck.passed'))
            await invalidate()
            toastSuccess(t('sites.toast.templateActivated'))
        },
        onError: (cause: unknown) => {
            setError(getErrorText(cause, t('sites.toast.builtinActivateFailed')))
        },
    })
    const activateMutation = useMutation({
        mutationFn: (templateId: number) => staticSitesService.activateTemplate(templateId),
        onSuccess: async () => {
            setError(null)
            setPrecheckMessage(t('sites.precheck.passed'))
            await invalidate()
            toastSuccess(t('sites.toast.templateActivated'))
        },
        onError: (cause: unknown) => {
            setError(getErrorText(cause, t('sites.toast.templateActivateFailed')))
        },
    })
    const deleteMutation = useMutation({
        mutationFn: (templateId: number) => staticSitesService.deleteTemplate(templateId),
        onSuccess: async () => {
            setError(null)
            await invalidate()
            toastSuccess(t('sites.toast.templateDeleted'))
        },
        onError: (cause: unknown) => {
            setError(getErrorText(cause, t('sites.toast.templateDeleteFailed')))
        },
    })

    return {
        templates: query.data ?? [],
        isLoading: query.isLoading,
        isPending:
            uploadMutation.isPending ||
            builtinMutation.isPending ||
            activateMutation.isPending ||
            deleteMutation.isPending,
        error,
        precheckMessage,
        clearPrecheck: () => setPrecheckMessage(null),
        activateBuiltin: (input) => builtinMutation.mutate(input),
        uploadAndActivate: (file, name, version) => uploadMutation.mutate({ file, name, version }),
        activate: (templateId) => activateMutation.mutate(templateId),
        remove: (templateId) => deleteMutation.mutate(templateId),
    }
}
