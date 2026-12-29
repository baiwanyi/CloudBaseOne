/**
 * 登录轮播管理页类型：定义展示元数据表单与页面 Hook 返回契约。
 * 复用约定：表单字段与后台 carouselMeta 端点入参一一对应，文章标题与正文仍由文章编辑器维护。
 * 关键约束：图片地址与跳转链接须符合协议白名单；排序值按当前分类完整 ID 序列提交。
 */
import type { AdminCarouselItem } from '@packages/contracts'
import type { Dispatch, SetStateAction, SubmitEvent } from 'react'

export interface LoginCarouselFormData {
    imageUrl: string
    imageFileId: number | null
    linkUrl: string
    linkLabel: string
    badge: string
    emphasisText: string
    authorName: string
    authorAvatarUrl: string
    sortOrder: number
}

export const EMPTY_LOGIN_CAROUSEL_FORM: LoginCarouselFormData = {
    imageUrl: '',
    imageFileId: null,
    linkUrl: '',
    linkLabel: '查看案例',
    badge: '客户故事',
    emphasisText: '',
    authorName: '',
    authorAvatarUrl: '',
    sortOrder: 0,
}

export const mapCarouselToForm = (item: AdminCarouselItem): LoginCarouselFormData => ({
    imageUrl: item.imageUrl,
    imageFileId: item.imageFileId,
    linkUrl: item.linkUrl,
    linkLabel: item.linkLabel,
    badge: item.badge,
    emphasisText: item.emphasisText,
    authorName: item.authorName,
    authorAvatarUrl: item.authorAvatarUrl,
    sortOrder: item.sortOrder,
})

export interface UseLoginCarouselQueryResult {
    items: AdminCarouselItem[]
    isLoading: boolean
    error: string | null
}

export interface UseLoginCarouselMutationsResult {
    isOpen: boolean
    editingItem: AdminCarouselItem | null
    formData: LoginCarouselFormData
    setFormData: Dispatch<SetStateAction<LoginCarouselFormData>>
    deleteTarget: AdminCarouselItem | null
    setDeleteTarget: (item: AdminCarouselItem | null) => void
    openEdit: (item: AdminCarouselItem) => void
    closeEdit: () => void
    handleSubmit: (event: SubmitEvent<HTMLFormElement>) => void
    handleDelete: () => void
    handlePublish: (item: AdminCarouselItem) => void
    handleMoveUp: (id: number) => void
    handleMoveDown: (id: number) => void
    isPending: boolean
    isDeleting: boolean
    actionError: string | null
}

export type UseLoginCarouselResult = UseLoginCarouselQueryResult & UseLoginCarouselMutationsResult
