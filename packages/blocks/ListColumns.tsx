/**
 * 列表列工厂：为列表表格生成状态、图标、排序、时间与操作五类统一列配置。
 * 复用约定：交互块复用 ./ListButtons 的按钮与开关，排序列沿用 @apps/hooks 的 SortableItem 约束，
 * 时间列展示复用 @components/ui/tooltip 与 @packages/shared-utils/format 的时间格式化。
 * 关键约束：各工厂只产出列配置与 render，不发起请求、不持有状态；图标列记录须提供 image / cover / avatar 之一。
 */
'use client'

import type { SortableItem } from '@apps/hooks'
import { Tooltip, TooltipContent, TooltipTrigger } from '@components/ui/tooltip'
import { formatFileTime, formatRelativeTime } from '@packages/shared-utils/format'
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
    key: 'status' | 'icon' | 'sort' | 'time' | 'actions'
    header: string
    className: string
    render: (record: T) => ReactNode
}

/** 状态列工厂：生成启用开关列；开关切换经 onToggleStatus 上报，disabledCheck 为真时禁用开关。 */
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

/** 图标列工厂：生成固定方形图标列；记录的 image / cover / avatar 任一非空即展示，否则回落占位图。 */
export const createIconColumn = <T extends IconAvatarRecord>(header: string = '图标'): ListColumn<T> => ({
    key: 'icon' as const,
    header,
    className: 'w-25',
    render: (record: T) => <IconAvatar record={record} />,
})

/** 排序列工厂：生成上下移动按钮列，点击经 onUpdateSort 上报目标排序值。 */
export const createSortColumn = <T extends SortableItem>(
    list: T[],
    onUpdateSort: (id: number, sort: number) => void,
): ListColumn<T> => ({
    key: 'sort' as const,
    header: '排序',
    className: 'w-25',
    render: (record: T) => <ListSortButtons list={list} record={record} onUpdateSort={onUpdateSort} />,
})

/** 时间列工厂：按 getValue 取时间生成时间列，非空展示相对时间并经 Tooltip 展示完整本地时间，空值展示占位符。 */
export const createTimeColumn = <T,>(header: string, getValue: (record: T) => string | null): ListColumn<T> => ({
    key: 'time' as const,
    header,
    className: 'w-25 whitespace-nowrap',
    render: (record: T) => {
        const value = getValue(record)
        if (value === null || value === '') {
            return <span>—</span>
        }
        const label = <span>{formatRelativeTime(value)}</span>
        return (
            <Tooltip>
                <TooltipTrigger render={label} />
                <TooltipContent>{formatFileTime(value)}</TooltipContent>
            </Tooltip>
        )
    },
})

/** 操作列工厂：生成操作列，先渲染调用方自定义的 renderActions 再排编辑与删除按钮，disabledCheck 为真时禁用删除。 */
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
