/**
 * 内容排序菜单：按钮下拉切换标题与发布时间升降序，供内容列表头部 DataTableAction 使用。
 * 复用约定：菜单取 @components/ui/dropdown-menu，触发器取 @packages/components/Button，文案经 useTranslation 注入；
 * 排序值与后端 content_admin_list 的 p_sort 白名单一一对应。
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
import type { ContentListSort } from '@packages/contracts'
import type { ReactElement } from 'react'

const SORT_OPTIONS: readonly ContentListSort[] = ['title_asc', 'title_desc', 'time_asc', 'time_desc']

const SORT_LABEL_KEYS: Readonly<Record<ContentListSort, string>> = {
    title_asc: 'content.sort.titleAsc',
    title_desc: 'content.sort.titleDesc',
    time_asc: 'content.sort.timeAsc',
    time_desc: 'content.sort.timeDesc',
}

export interface ContentSortMenuProps {
    readonly sort: ContentListSort
    readonly onSortChange: (sort: ContentListSort) => void
}

export function ContentSortMenu({ sort, onSortChange }: ContentSortMenuProps): ReactElement {
    const { t } = useTranslation()

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
                <span>{t(SORT_LABEL_KEYS[sort])}</span>
                <IconChevronDown className="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuGroup>
                    {SORT_OPTIONS.map((value) => (
                        <DropdownMenuCheckboxItem
                            key={value}
                            checked={sort === value}
                            closeOnClick
                            onCheckedChange={() => onSortChange(value)}
                        >
                            {t(SORT_LABEL_KEYS[value])}
                        </DropdownMenuCheckboxItem>
                    ))}
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
