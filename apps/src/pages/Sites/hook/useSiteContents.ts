/**
 * 站点内容关联 Hook：关联/取消关联、单条增量渲染与页面独立上传。
 * 复用约定：服务层统一经 /static_sites，写操作按 ['static-sites'] 失效缓存。
 * 关键约束：独立上传需先获取预签名直传地址；增量渲染返回是否需要刷新首页/列表。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { staticSitesService, uploadPackageToSignedUrl } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { SiteContentCandidate, SiteContentItem } from '@packages/contracts'

export interface UseSiteContentsResult {
    contents: SiteContentItem[]
    candidates: SiteContentCandidate[]
    isLoading: boolean
    isPending: boolean
    error: string | null
    requiresIndexRefresh: boolean
    clearIndexRefresh: () => void
    link: (publicId: string) => void
    unlink: (publicId: string) => void
    render: (publicId: string) => void
    uploadPage: (publicId: string, file: File, injectBase: boolean) => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useSiteContents = (): UseSiteContentsResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const [error, setError] = useState<string | null>(null)
    const [shouldRefreshIndex, setShouldRefreshIndex] = useState(false)
    const query = useQuery({
        queryKey: ['static-sites', 'contents', 'list'],
        queryFn: () => staticSitesService.listContents(),
    })
    const invalidate = (): Promise<void> =>
        queryClient.invalidateQueries({ queryKey: ['static-sites'] }).then(() => undefined)

    const linkMutation = useMutation({
        mutationFn: (publicId: string) => staticSitesService.linkContent({ publicId }),
        onSuccess: async () => {
            setError(null)
            await invalidate()
            toastSuccess(t('sites.toast.contentLinked'))
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, t('sites.toast.contentLinkFailed'))
            setError(message)
            toastFailure(message)
        },
    })
    const unlinkMutation = useMutation({
        mutationFn: (publicId: string) => staticSitesService.unlinkContent(publicId),
        onSuccess: async () => {
            setError(null)
            await invalidate()
            toastSuccess(t('sites.toast.contentUnlinked'))
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, t('sites.toast.contentUnlinkFailed'))
            setError(message)
            toastFailure(message)
        },
    })
    const renderMutation = useMutation({
        mutationFn: (publicId: string) => staticSitesService.renderContent(publicId),
        onSuccess: async (result) => {
            setError(null)
            setShouldRefreshIndex(result.requiresIndexRefresh)
            await invalidate()
            toastSuccess(
                result.requiresIndexRefresh ? t('sites.toast.pageGeneratedRefresh') : t('sites.toast.pageGenerated'),
            )
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, t('sites.toast.pageGenerateFailed'))
            setError(message)
            toastFailure(message)
        },
    })
    const uploadMutation = useMutation({
        mutationFn: async (input: { publicId: string; file: File; injectBase: boolean }) => {
            const session = await staticSitesService.createPageUpload({
                publicId: input.publicId,
                sizeBytes: input.file.size,
            })
            await uploadPackageToSignedUrl(session.signedUrl, input.file)
            return staticSitesService.publishPage({
                publicId: input.publicId,
                packageKey: session.packageKey,
                injectBase: input.injectBase,
            })
        },
        onSuccess: async () => {
            setError(null)
            await invalidate()
            toastSuccess(t('sites.toast.pageUploaded'))
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, t('sites.toast.pageUploadFailed'))
            setError(message)
            toastFailure(message)
        },
    })

    return {
        contents: query.data?.items ?? [],
        candidates: query.data?.candidates ?? [],
        isLoading: query.isLoading,
        isPending: [linkMutation, unlinkMutation, renderMutation, uploadMutation].some((item) => item.isPending),
        error,
        requiresIndexRefresh: shouldRefreshIndex,
        clearIndexRefresh: () => setShouldRefreshIndex(false),
        link: (publicId) => linkMutation.mutate(publicId),
        unlink: (publicId) => unlinkMutation.mutate(publicId),
        render: (publicId) => renderMutation.mutate(publicId),
        uploadPage: (publicId, file, injectBase) => uploadMutation.mutate({ publicId, file, injectBase }),
    }
}
