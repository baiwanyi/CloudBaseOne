/**
 * 站点内容关联 Hook：关联/取消关联、单条增量渲染与页面独立上传。
 * 复用约定：服务层统一经 /static_sites，写操作按 ['static-sites'] 失效缓存。
 * 关键约束：独立上传需先获取预签名直传地址；增量渲染返回是否需要刷新首页/列表。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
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

export const useSiteContents = (siteId: number): UseSiteContentsResult => {
    const queryClient = useQueryClient()
    const [error, setError] = useState<string | null>(null)
    const [shouldRefreshIndex, setShouldRefreshIndex] = useState(false)
    const query = useQuery({
        queryKey: ['static-sites', siteId, 'contents', 'list'],
        queryFn: () => staticSitesService.listContents(siteId),
        enabled: siteId > 0,
    })
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['static-sites'] }).then(() => undefined)

    const linkMutation = useMutation({
        mutationFn: (publicId: string) => staticSitesService.linkContent({ siteId, publicId }),
        onSuccess: async () => {
            setError(null)
            await invalidate()
            toastSuccess('内容已关联到站点')
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, '内容关联失败')
            setError(message)
            toastFailure(message)
        },
    })
    const unlinkMutation = useMutation({
        mutationFn: (publicId: string) => staticSitesService.unlinkContent(siteId, publicId),
        onSuccess: async () => {
            setError(null)
            await invalidate()
            toastSuccess('内容已取消关联并清理站点对象')
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, '取消关联失败')
            setError(message)
            toastFailure(message)
        },
    })
    const renderMutation = useMutation({
        mutationFn: (publicId: string) => staticSitesService.renderContent(siteId, publicId),
        onSuccess: async (result) => {
            setError(null)
            setShouldRefreshIndex(result.requiresIndexRefresh)
            await invalidate()
            toastSuccess(result.requiresIndexRefresh ? '页面已生成，请刷新首页/列表' : '页面已生成')
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, '单条生成失败')
            setError(message)
            toastFailure(message)
        },
    })
    const uploadMutation = useMutation({
        mutationFn: async (input: { publicId: string; file: File; injectBase: boolean }) => {
            const session = await staticSitesService.createPageUpload({
                siteId, publicId: input.publicId, sizeBytes: input.file.size,
            })
            await uploadPackageToSignedUrl(session.signedUrl, input.file)
            return staticSitesService.publishPage({
                siteId, publicId: input.publicId, packageKey: session.packageKey,
                injectBase: input.injectBase,
            })
        },
        onSuccess: async () => {
            setError(null)
            await invalidate()
            toastSuccess('独立页面已发布')
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, '独立页面上传失败')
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
