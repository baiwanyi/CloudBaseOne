/**
 * 列表列工厂：按统一列结构生成状态、图标、排序与操作四类列定义。
 * 复用约定：列渲染复用 ./ListButtons 的交互块，排序列沿用 @apps/hooks 的 SortableItem 约束。
 * 关键约束：各工厂只产出列配置与 render，不发请求、不持有状态；图标列记录须提供 image / cover / avatar 字段之一；
 * 操作列先渲染调用方自定义的 renderActions，再排编辑与删除按钮，写操作禁用态由 disabledCheck 注入。
 */
'use client'

import type { SortableItem } from '@apps/hooks'
import {
    DeleteButton,
    EditButton,
    IconAvatar,
    ListSortButtons,
    StatusToggle,
    type IconAvatarRecord,
    type StatusRecord,
} from './ListButtons'
import type { ReactNode } from 'react'

/** 列表列配置：key 标识列类型，render 按记录产出单元格内容 */
export interface ListColumn<T> {
    key: 'status' | 'icon' | 'sort' | 'actions'
    header: string
    className: string
    render: (record: T) => ReactNode
}

/* ── 列工厂函数 ──────────────────────────── */

export const createStatusColumn = <T extends StatusRecord>(
    onToggleStatus: (id: number, currentStatus: number) => void,
    disabledCheck?: (record: T) => boolean,
): ListColumn<T> => ({
    key: 'status' as const,
    header: '状态',
    className: 'w-25',
    render: (record: T) => (
        <StatusToggle record={record} onToggleStatus={onToggleStatus} disabled={disabledCheck?.(record)} />
    ),
})

export const createIconColumn = <T extends IconAvatarRecord>(header: string = '图标'): ListColumn<T> => ({
    key: 'icon' as const,
    header,
    className: 'w-25',
    render: (record: T) => <IconAvatar record={record} />,
})

export const createSortColumn = <T extends SortableItem>(
    list: T[],
    onUpdateSort: (id: number, sort: number) => void,
): ListColumn<T> => ({
    key: 'sort' as const,
    header: '排序',
    className: 'w-25',
    render: (record: T) => <ListSortButtons list={list} record={record} onUpdateSort={onUpdateSort} />,
})

export const createActionsColumn = <T,>(
    onEdit: (record: T) => void,
    onDelete: (record: T) => void,
    renderActions?: (record: T) => ReactNode,
    disabledCheck?: (record: T) => boolean,
): ListColumn<T> => ({
    key: 'actions' as const,
    header: '操作',
    className: 'w-50',
    render: (record: T) => (
        <div className="flex items-center gap-1">
            {renderActions?.(record)}
            <EditButton onClick={() => onEdit(record)} />
            <DeleteButton onClick={() => onDelete(record)} disabled={disabledCheck?.(record)} />
        </div>
    ),
})
