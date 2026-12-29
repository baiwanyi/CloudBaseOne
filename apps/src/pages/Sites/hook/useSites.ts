/**
 * 静态站点列表数据 Hook：查询站点列表并封装创建与删除操作。
 * 复用约定：经 TanStack Query 管理服务器状态，写操作按 ['static-sites'] 失效缓存。
 * 关键约束：创建前校验 slug 与桶名；删除需 slug 二次确认；错误信息中文展示。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { staticSitesService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { SiteItem } from '@packages/contracts'
import type { SiteCreateFormData } from '../SiteList.types'
import { INITIAL_SITE_CREATE_FORM } from '../SiteList.types'

export interface UseSitesResult {
    sites: SiteItem[]
    isLoading: boolean
    error: string | null
    isCreateOpen: boolean
    formData: SiteCreateFormData
    deleteTarget: SiteItem | null
    deleteSlug: string
    isPending: boolean
    actionError: string | null
    openCreate: () => void
    closeCreate: () => void
    updateForm: (patch: Partial<SiteCreateFormData>) => void
    handleCreate: () => void
    openDelete: (item: SiteItem) => void
    closeDelete: () => void
    setDeleteSlug: (value: string) => void
    handleDelete: () => void
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useSites = (): UseSitesResult => {
    const queryClient = useQueryClient()
    const [formData, setFormData] = useState<SiteCreateFormData>(INITIAL_SITE_CREATE_FORM)
    const [isCreateOpen, setIsCreateOpen] = useState(false)
    const [deleteTarget, setDeleteTarget] = useState<SiteItem | null>(null)
    const [deleteSlug, setDeleteSlug] = useState('')
    const [actionError, setActionError] = useState<string | null>(null)

    const listQuery = useQuery({
        queryKey: ['static-sites', 'list'],
        queryFn: staticSitesService.listSites,
    })
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['static-sites'] })

    const createMutation = useMutation({
        mutationFn: (input: SiteCreateFormData) => staticSitesService.createSite({
            slug: input.slug.trim(), name: input.name.trim(),
            ...(input.domain.trim() === '' ? {} : { domain: input.domain.trim() }),
            ...(input.cdnDomain.trim() === '' ? {} : { cdnDomain: input.cdnDomain.trim() }),
        }),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            setIsCreateOpen(false)
            setFormData(INITIAL_SITE_CREATE_FORM)
            toastSuccess('站点已创建')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '站点创建失败')
            setActionError(message)
            toastFailure(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (input: { id: number; slug: string }) => staticSitesService.deleteSite(input.id, input.slug),
        onSuccess: async () => {
            setActionError(null)
            setDeleteTarget(null)
            setDeleteSlug('')
            await invalidate()
            toastSuccess('站点已删除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '站点删除失败')
            setActionError(message)
            toastFailure(message)
        },
    })

    return {
        sites: listQuery.data ?? [],
        isLoading: listQuery.isLoading,
        error: listQuery.error instanceof Error ? listQuery.error.message : null,
        isCreateOpen,
        formData,
        deleteTarget,
        deleteSlug,
        isPending: createMutation.isPending || deleteMutation.isPending,
        actionError,
        openCreate: () => {
            setActionError(null)
            setFormData(INITIAL_SITE_CREATE_FORM)
            setIsCreateOpen(true)
        },
        closeCreate: () => setIsCreateOpen(false),
        updateForm: (patch) => setFormData((previous) => ({ ...previous, ...patch })),
        handleCreate: () => {
            if (!/^[a-z][a-z0-9-]{1,30}$/.test(formData.slug.trim()) || formData.name.trim() === '') {
                setActionError('请填写合法的站点标识（小写字母开头）与站点名称')
                return
            }
            createMutation.mutate(formData)
        },
        openDelete: (item) => {
            setActionError(null)
            setDeleteTarget(item)
            setDeleteSlug('')
        },
        closeDelete: () => setDeleteTarget(null),
        setDeleteSlug,
        handleDelete: () => {
            if (deleteTarget === null) return
            if (deleteSlug.trim() !== deleteTarget.slug) {
                setActionError('确认标识与站点标识不一致')
                return
            }
            deleteMutation.mutate({ id: deleteTarget.id, slug: deleteTarget.slug })
        },
        clearActionError: () => setActionError(null),
    }
}
