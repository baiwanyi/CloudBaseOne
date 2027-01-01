/**
 * 通用排序菜单：按钮下拉切换排序选项，供列表页头部 DataTableAction 使用。
 * 复用约定：菜单取 @components/ui/dropdown-menu，触发器取 @packages/components/Button，选项与文案经 config 由调用方注入；
 * 排序值与各后端列表 RPC 的 p_sort 白名单一一对应。
 * 关键约束：本组件只回传所选排序值，不持有排序状态；当前项以 checked 标记，点击后菜单自动收起。
 */
'use client'

import { IconChevronDown } from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import { Button } from '@packages/components/Button'
import type { ReactElement } from 'react'

export interface SortMenuConfig<TSort extends string> {
    readonly options: readonly TSort[]
    readonly labels: Readonly<Record<TSort, string>>
}

export interface SortMenuProps<TSort extends string> {
    readonly sort: TSort
    readonly config: SortMenuConfig<TSort>
    readonly onSortChange: (sort: TSort) => void
}

export function SortMenu<TSort extends string>({ sort, config, onSortChange }: SortMenuProps<TSort>): ReactElement {
    const { t } = useTranslation()

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
                <span>{t(config.labels[sort])}</span>
                <IconChevronDown className="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuGroup>
                    {config.options.map((value) => (
                        <DropdownMenuCheckboxItem
                            key={value}
                            checked={sort === value}
                            closeOnClick
                            onCheckedChange={() => onSortChange(value)}
                        >
                            {t(config.labels[value])}
                        </DropdownMenuCheckboxItem>
                    ))}
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
