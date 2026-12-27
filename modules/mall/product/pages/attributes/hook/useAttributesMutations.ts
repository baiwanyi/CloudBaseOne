/**
 * 属性写操作 Hook：封装分组、属性定义与预设值的增删改、启停与弹窗状态。
 * 复用约定：表单弹窗由 useFormDialog 管理，写操作成功按属性与分组资源前缀失效缓存。
 * 关键约束：名称与归属分组校验前置，失败信息同时 toast 与返回页面级错误展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useFormDialog } from '@apps/hooks'
import type {
    ProductAttributeGroupItem,
    ProductAttributeItem,
    ProductAttributeValueItem,
} from '../../../../../../cloudfunctions/product/product.contracts'
import type { AttributeFormData, GroupFormData, ValueFormData } from '../Attributes.types'
import { productService } from '../../../services/product.service'
import { INITIAL_ATTRIBUTE_FORM, INITIAL_GROUP_FORM, INITIAL_VALUE_FORM } from '../Attributes.types'

export interface UseAttributesMutationsResult {
    isGroupOpen: boolean
    editingGroup: ProductAttributeGroupItem | null
    groupForm: GroupFormData
    updateGroupForm: (patch: Partial<GroupFormData>) => void
    openCreateGroup: () => void
    openEditGroup: (item: ProductAttributeGroupItem) => void
    closeGroupDialog: () => void
    handleSubmitGroup: () => void
    handleToggleGroupStatus: (item: ProductAttributeGroupItem) => void
    handleDeleteGroup: (item: ProductAttributeGroupItem) => void
    isAttrOpen: boolean
    editingAttr: ProductAttributeItem | null
    attrForm: AttributeFormData
    updateAttrForm: (patch: Partial<AttributeFormData>) => void
    openCreateAttr: (groupId: number) => void
    openEditAttr: (item: ProductAttributeItem) => void
    closeAttrDialog: () => void
    handleSubmitAttr: () => void
    handleToggleAttrStatus: (item: ProductAttributeItem) => void
    handleDeleteAttr: (item: ProductAttributeItem) => void
    valueAttributeId: number | null
    openValues: (item: ProductAttributeItem) => void
    closeValues: () => void
    valueForm: ValueFormData
    updateValueForm: (patch: Partial<ValueFormData>) => void
    handleAddValue: () => void
    handleDeleteValue: (value: ProductAttributeValueItem) => void
    isPending: boolean
    isDeleting: boolean
    isValuePending: boolean
    actionError: string | null
    clearActionError: () => void
}

const mapGroupToForm = (item: ProductAttributeGroupItem): GroupFormData => ({
    name: item.name,
    sort: item.sort,
    status: item.status,
    remark: item.remark ?? '',
})

const mapAttrToForm = (item: ProductAttributeItem): AttributeFormData => ({
    groupId: item.groupId,
    name: item.name,
    inputType: item.inputType,
    isRequired: item.isRequired,
    sort: item.sort,
    status: item.status,
    remark: item.remark ?? '',
})

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useAttributesMutations = (): UseAttributesMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const [valueAttributeId, setValueAttributeId] = useState<number | null>(null)
    const [valueForm, setValueForm] = useState<ValueFormData>(INITIAL_VALUE_FORM)

    const groupDialog = useFormDialog<ProductAttributeGroupItem, GroupFormData>(INITIAL_GROUP_FORM, mapGroupToForm)
    const attrDialog = useFormDialog<ProductAttributeItem, AttributeFormData>(INITIAL_ATTRIBUTE_FORM, mapAttrToForm)

    const invalidateAttributes = async (): Promise<void> => {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['product-attribute-groups'] }),
            queryClient.invalidateQueries({ queryKey: ['product-attributes'] }),
            queryClient.invalidateQueries({ queryKey: ['product-category-attributes'] }),
        ])
    }

    const showError = (error: unknown, fallback: string): void => {
        const message = getErrorText(error, fallback)
        setActionError(message)
        toast.error(message)
    }

    const saveGroupMutation = useMutation({
        mutationFn: (input: { id?: number; data: GroupFormData }) =>
            productService.upsertAttributeGroup({
                ...(input.id === undefined ? {} : { id: input.id }),
                name: input.data.name.trim(),
                sort: input.data.sort,
                status: input.data.status,
                remark: input.data.remark.trim() || null,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidateAttributes()
            groupDialog.close()
            toast.success(groupDialog.editingItem === null ? '属性分组创建成功' : '属性分组更新成功')
        },
        onError: (error: unknown) => showError(error, '属性分组保存失败'),
    })

    const deleteGroupMutation = useMutation({
        mutationFn: (item: ProductAttributeGroupItem) => productService.deleteAttributeGroup(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidateAttributes()
            toast.success('属性分组已删除')
        },
        onError: (error: unknown) => showError(error, '属性分组删除失败'),
    })

    const saveAttrMutation = useMutation({
        mutationFn: (input: { id?: number; data: AttributeFormData }) =>
            productService.upsertAttribute({
                ...(input.id === undefined ? {} : { id: input.id }),
                groupId: input.data.groupId,
                name: input.data.name.trim(),
                inputType: input.data.inputType,
                isRequired: input.data.isRequired,
                sort: input.data.sort,
                status: input.data.status,
                remark: input.data.remark.trim() || null,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidateAttributes()
            attrDialog.close()
            toast.success(attrDialog.editingItem === null ? '属性创建成功' : '属性更新成功')
        },
        onError: (error: unknown) => showError(error, '属性定义保存失败'),
    })

    const deleteAttrMutation = useMutation({
        mutationFn: (item: ProductAttributeItem) => productService.deleteAttribute(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidateAttributes()
            setValueAttributeId(null)
            toast.success('属性定义已删除')
        },
        onError: (error: unknown) => showError(error, '属性定义删除失败'),
    })

    const saveValueMutation = useMutation({
        mutationFn: (input: { attributeId: number; data: ValueFormData }) =>
            productService.upsertAttributeValue({
                attributeId: input.attributeId,
                value: input.data.value.trim(),
                sort: input.data.sort,
                status: 1,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidateAttributes()
            setValueForm({ value: '', sort: 0 })
            toast.success('预设值已添加')
        },
        onError: (error: unknown) => showError(error, '预设值添加失败'),
    })

    const deleteValueMutation = useMutation({
        mutationFn: (item: ProductAttributeValueItem) => productService.deleteAttributeValue(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidateAttributes()
            toast.success('预设值已移除')
        },
        onError: (error: unknown) => showError(error, '预设值移除失败'),
    })

    const handleSubmitGroup = (): void => {
        if (groupDialog.formData.name.trim().length === 0) {
            setActionError('属性分组名称不能为空')
            toast.error('属性分组名称不能为空')
            return
        }
        setActionError(null)
        saveGroupMutation.mutate({
            ...(groupDialog.editingItem === null ? {} : { id: groupDialog.editingItem.id }),
            data: groupDialog.formData,
        })
    }

    const handleToggleGroupStatus = (item: ProductAttributeGroupItem): void => {
        setActionError(null)
        saveGroupMutation.mutate({
            id: item.id,
            data: { ...mapGroupToForm(item), status: item.status === 1 ? 0 : 1 },
        })
    }

    const handleOpenCreateAttr = (groupId: number): void => {
        setActionError(null)
        attrDialog.openCreate()
        attrDialog.setFormData((previous) => ({ ...previous, groupId }))
    }

    const handleOpenEditAttr = (item: ProductAttributeItem): void => {
        setActionError(null)
        attrDialog.openEdit(item)
    }

    const handleSubmitAttr = (): void => {
        if (attrDialog.formData.name.trim().length === 0) {
            setActionError('属性名称不能为空')
            toast.error('属性名称不能为空')
            return
        }
        if (attrDialog.formData.groupId <= 0) {
            setActionError('请选择所属分组')
            toast.error('请选择所属分组')
            return
        }
        setActionError(null)
        saveAttrMutation.mutate({
            ...(attrDialog.editingItem === null ? {} : { id: attrDialog.editingItem.id }),
            data: attrDialog.formData,
        })
    }

    const handleToggleAttrStatus = (item: ProductAttributeItem): void => {
        setActionError(null)
        saveAttrMutation.mutate({
            id: item.id,
            data: { ...mapAttrToForm(item), status: item.status === 1 ? 0 : 1 },
        })
    }

    const handleAddValue = (): void => {
        if (valueAttributeId === null) return
        if (valueForm.value.trim().length === 0) {
            setActionError('预设值不能为空')
            toast.error('预设值不能为空')
            return
        }
        setActionError(null)
        saveValueMutation.mutate({ attributeId: valueAttributeId, data: valueForm })
    }

    return {
        isGroupOpen: groupDialog.isOpen,
        editingGroup: groupDialog.editingItem,
        groupForm: groupDialog.formData,
        updateGroupForm: (patch) => groupDialog.setFormData((previous) => ({ ...previous, ...patch })),
        openCreateGroup: () => {
            setActionError(null)
            groupDialog.openCreate()
        },
        openEditGroup: (item) => {
            setActionError(null)
            groupDialog.openEdit(item)
        },
        closeGroupDialog: () => {
            setActionError(null)
            groupDialog.close()
        },
        handleSubmitGroup,
        handleToggleGroupStatus,
        handleDeleteGroup: (item) => deleteGroupMutation.mutate(item),
        isAttrOpen: attrDialog.isOpen,
        editingAttr: attrDialog.editingItem,
        attrForm: attrDialog.formData,
        updateAttrForm: (patch) => attrDialog.setFormData((previous) => ({ ...previous, ...patch })),
        openCreateAttr: handleOpenCreateAttr,
        openEditAttr: handleOpenEditAttr,
        closeAttrDialog: () => {
            setActionError(null)
            attrDialog.close()
        },
        handleSubmitAttr,
        handleToggleAttrStatus,
        handleDeleteAttr: (item) => deleteAttrMutation.mutate(item),
        valueAttributeId,
        openValues: (item) => {
            setActionError(null)
            setValueAttributeId(item.id)
            setValueForm(INITIAL_VALUE_FORM)
        },
        closeValues: () => {
            setActionError(null)
            setValueAttributeId(null)
        },
        valueForm,
        updateValueForm: (patch) => setValueForm((previous) => ({ ...previous, ...patch })),
        handleAddValue,
        handleDeleteValue: (value) => deleteValueMutation.mutate(value),
        isPending: saveGroupMutation.isPending || saveAttrMutation.isPending,
        isDeleting: deleteGroupMutation.isPending || deleteAttrMutation.isPending,
        isValuePending: saveValueMutation.isPending || deleteValueMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
