/**
 * 列表行内操作按钮集合：提供状态开关、图标头像、预览 / 编辑 / 删除 / 回滚按钮与上下排序按钮组。
 * 复用约定：按钮取 @packages/components/Button、头像取 @packages/components/Image、开关取 @packages/components/Switch，
 * 排序复用 @apps/hooks 的 useSortSwap，提示统一走 @packages/components/Toast。
 * 关键约束：图标按钮没有可见文字，tooltip 与 aria-label 必须成对给出；排序按钮在首尾项禁用，点击即提示排序已更新；
 * 组件依赖浏览器交互与 Hook，须在客户端上下文中使用。
 */
'use client'

import {
    IconChevronDown,
    IconChevronUp,
    IconEye,
    IconPencil,
    IconRotateClockwise,
    IconTrash,
} from '@tabler/icons-react'
import { useSortSwap, type SortableItem } from '@apps/hooks'
import { ButtonGroup } from '@components/ui/button-group'
import { Button } from '@packages/components/Button'
import { Image } from '@packages/components/Image'
import { Switch } from '@packages/components/Switch'
import { toastSuccess } from '@packages/components/Toast'
import type { JSX } from 'react'

/** 状态开关记录：以 id 定位、以 status === 1 判定启用 */
export interface StatusRecord {
    id: number
    status: number
}

/** 图标头像记录：三类图片字段任意提供一个即可，按 image → cover → avatar 顺序取第一个非空值 */
export interface IconAvatarRecord {
    image?: string | null
    cover?: string | null
    avatar?: string | null
}

/* ── 状态切换开关 ─────────────────────────── */

export interface StatusToggleProps<T extends StatusRecord> {
    record: T
    onToggleStatus: (id: number, currentStatus: number) => void
    disabled?: boolean
}

export const StatusToggle = <T extends StatusRecord>({
    record,
    onToggleStatus,
    disabled,
}: StatusToggleProps<T>): JSX.Element => (
    <Switch
        checked={record.status === 1}
        onCheckedChange={() => onToggleStatus(record.id, record.status)}
        disabled={disabled}
        aria-label={record.status === 1 ? '停用' : '启用'}
    />
)

/* ── 图标头像 ───────────────────────────── */

export interface IconAvatarProps<T extends IconAvatarRecord> {
    record: T
}

export const IconAvatar = <T extends IconAvatarRecord>({ record }: IconAvatarProps<T>): JSX.Element => {
    const src = record.image ?? record.cover ?? record.avatar
    return <Image src={src ?? undefined} className="size-10 aspect-square max-w-none shrink-0 border rounded" />
}

/* ── 编辑按钮 ────────────────────────────── */

export interface EditButtonProps {
    onClick: () => void
}

export const EditButton = ({ onClick }: EditButtonProps): JSX.Element => (
    <Button variant="outline" size="icon" onClick={onClick} tooltip="编辑" aria-label="编辑">
        <IconPencil />
    </Button>
)

/* ── 预览按钮 ────────────────────────────── */

export interface PreviewButtonProps {
    onClick: () => void
    disabled?: boolean
    isLoading?: boolean
    label: string
}

/** 模板预览入口：点击由调用方触发渲染与展示，请求进行中禁用并显示加载态 */
export const PreviewButton = ({
    onClick,
    disabled = false,
    isLoading = false,
    label,
}: PreviewButtonProps): JSX.Element => (
    <Button
        variant="outline"
        size="icon"
        disabled={disabled || isLoading}
        isLoading={isLoading}
        tooltip={label}
        aria-label={label}
        onClick={onClick}
    >
        <IconEye />
    </Button>
)

/* ── 删除按钮 ────────────────────────────── */

export interface DeleteButtonProps {
    onClick: () => void
    disabled?: boolean
}

export const DeleteButton = ({ onClick, disabled }: DeleteButtonProps): JSX.Element => (
    <Button variant="destructive" size="icon" onClick={onClick} disabled={disabled} tooltip="删除" aria-label="删除">
        <IconTrash />
    </Button>
)

/* ── 回滚按钮 ────────────────────────────── */

export interface RestoreButtonProps {
    onClick: () => void
    disabled?: boolean
}

export const RestoreButton = ({ onClick, disabled }: RestoreButtonProps): JSX.Element => (
    <Button variant="outline" size="icon" onClick={onClick} disabled={disabled} tooltip="回滚" aria-label="回滚">
        <IconRotateClockwise />
    </Button>
)

/* ── 排序按钮组 ─────────────────────────── */

export interface ListSortButtonsProps<T extends SortableItem> {
    list: T[]
    record: T
    onUpdateSort: (id: number, sort: number) => void
}

export const ListSortButtons = <T extends SortableItem>({
    list,
    record,
    onUpdateSort,
}: ListSortButtonsProps<T>): JSX.Element => {
    const { handleMoveUp, handleMoveDown, canMoveUp, canMoveDown } = useSortSwap(list, onUpdateSort)

    return (
        <ButtonGroup key={record.id + '-' + record.sort}>
            <Button
                variant="outline"
                size="icon"
                disabled={!canMoveUp(record.id)}
                tooltip="上移"
                aria-label="上移"
                onClick={() => {
                    handleMoveUp(record.id, record.sort)
                    toastSuccess('排序已更新', { id: 'sort-update' })
                }}
            >
                <IconChevronUp />
            </Button>
            <Button
                variant="outline"
                size="icon"
                disabled={!canMoveDown(record.id)}
                tooltip="下移"
                aria-label="下移"
                onClick={() => {
                    handleMoveDown(record.id, record.sort)
                    toastSuccess('排序已更新', { id: 'sort-update' })
                }}
            >
                <IconChevronDown />
            </Button>
        </ButtonGroup>
    )
}
