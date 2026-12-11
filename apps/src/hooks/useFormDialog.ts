/**
 * 增删改表单对话框状态 Hook，统一管理新建与编辑入口。
 * 复用约定：初始值由调用方提供，编辑项通过映射函数转换为表单数据。
 * 关键约束：打开编辑时若提供覆盖值，则优先使用覆盖值而非同步映射结果。
 */
'use client'

import { useCallback, useState } from 'react'

export function useFormDialog<TItem, TForm>(
    initialForm: TForm,
    mapItemToForm: (item: TItem) => TForm,
) {
    const [isOpen, setOpen] = useState(false)
    const [editingItem, setEditingItem] = useState<TItem | null>(null)
    const [formData, setFormData] = useState<TForm>(initialForm)

    const openCreate = useCallback(() => {
        setEditingItem(null)
        setFormData(initialForm)
        setOpen(true)
    }, [initialForm])

    const openEdit = useCallback(
        (item: TItem, formOverride?: TForm) => {
            setEditingItem(item)
            setFormData(formOverride ?? mapItemToForm(item))
            setOpen(true)
        },
        [mapItemToForm],
    )

    const close = useCallback(() => {
        setOpen(false)
        setEditingItem(null)
    }, [])

    return {
        isOpen,
        setOpen,
        editingItem,
        formData,
        setFormData,
        openCreate,
        openEdit,
        close,
    }
}
