/**
 * 多选搜索组合框：长列表按分组渲染并支持按名称搜索，选中项以数组回传，可连续勾选。
 * 复用约定：结构取 @components/ui/combobox，选项及其分组由调用方给定；本组件只按 label 过滤，
 * 不持有业务选项或哨兵值，触发区文案由选中项的 label 拼出。
 * 关键约束：下拉面板由底座按触发区自动定位并决定展开方向；选中后清空搜索词但保留面板以便连续勾选，
 * 空分组展示调用方给定的空态文案。
 */
'use client'

import { useState } from 'react'
import {
    Combobox,
    ComboboxContent,
    ComboboxGroup,
    ComboboxInput,
    ComboboxItem,
    ComboboxLabel,
    ComboboxList,
    ComboboxTrigger,
} from '@components/ui/combobox'
import type { JSX } from 'react'

/** 下拉选项：value 为回传值，label 同时用于展示与搜索 */
export interface SearchableOption {
    value: string
    label: string
}

/** 下拉分组：label 为空时不渲染组标题，用于「未定 / 未指定」置顶项 */
export interface SearchableGroup {
    label: string
    options: SearchableOption[]
}

export interface SearchComboboxProps {
    /** 无障碍标签，用于触发按钮与搜索框 */
    label: string
    value: readonly string[]
    groups: readonly SearchableGroup[]
    placeholder: string
    emptyText: string
    onChange: (values: string[]) => void
}

interface SearchableOptionListProps {
    groups: readonly SearchableGroup[]
    emptyText: string
}

/** 触发区外观：与 ui/input 同一套类名，保证长下拉与短下拉对齐 */
const COMBOBOX_TRIGGER_CLASS =
    'flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-input bg-transparent px-2.5 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30'

/** 覆盖底座自带的 no-scrollbar：长列表限高、横向不溢出且保留可见纵向滚动条 */
const COMBOBOX_LIST_CLASS =
    'mt-2.5 w-full min-w-0 [overflow-x:hidden] max-h-64 [scrollbar-width:auto]! [&::-webkit-scrollbar]:block! [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border'

/** 长列表内容：空态提示与按分组渲染的选项，选项文本单行省略 */
function SearchableOptionList({ groups, emptyText }: SearchableOptionListProps): JSX.Element {
    return (
        <ComboboxList className={COMBOBOX_LIST_CLASS}>
            {groups.length === 0 ? (
                <div className="px-2 py-2 text-center text-sm text-muted-foreground">{emptyText}</div>
            ) : (
                groups.map((group) => (
                    <ComboboxGroup key={group.label || 'ungrouped'} className="w-full min-w-0">
                        {group.label.length > 0 ? (
                            <ComboboxLabel className="px-1.5 py-2 block truncate border-t mt-2">
                                {group.label}
                            </ComboboxLabel>
                        ) : null}
                        {group.options.map((option) => (
                            <ComboboxItem
                                key={option.value}
                                value={option.value}
                                className="flex-nowrap overflow-hidden"
                            >
                                <span className="block min-w-0 flex-1 truncate">{option.label}</span>
                            </ComboboxItem>
                        ))}
                    </ComboboxGroup>
                ))
            )}
        </ComboboxList>
    )
}

/** 多选搜索组合框：顶部搜索、列表限高滚动，面板不参与所在滚动区高度 */
export function SearchCombobox({
    label,
    value,
    groups,
    placeholder,
    emptyText,
    onChange,
}: SearchComboboxProps): JSX.Element {
    const [query, setQuery] = useState('')
    const normalizedQuery = query.trim().toLowerCase()
    const visibleGroups = groups
        .map((group) => ({
            ...group,
            options: group.options.filter((option) => option.label.toLowerCase().includes(normalizedQuery)),
        }))
        .filter((group) => group.options.length > 0)
    // 把过滤后的分组同步给底座，保证键盘导航与可选项集合一致；内置过滤交由本组件控制
    const items = visibleGroups.map((group) => ({ label: group.label, items: group.options }))
    const options = groups.flatMap((group) => group.options)
    const selectedLabels = value
        .map((selected) => options.find((option) => option.value === selected)?.label)
        .filter((optionLabel): optionLabel is string => optionLabel !== undefined)

    return (
        <Combobox
            multiple
            filter={null}
            items={items}
            value={value}
            onOpenChange={(isOpen): void => {
                if (isOpen) {
                    setQuery('')
                }
            }}
            onValueChange={(next): void => {
                onChange(next)
                setQuery('')
            }}
        >
            <ComboboxTrigger className={COMBOBOX_TRIGGER_CLASS} aria-label={label}>
                <span className="block min-w-0 flex-1 truncate text-left">{selectedLabels.join('、')}</span>
            </ComboboxTrigger>
            <ComboboxContent className="max-w-88 p-1 whitespace-nowrap">
                <ComboboxInput
                    aria-label={`搜索${label}`}
                    placeholder={placeholder}
                    showTrigger={false}
                    className="w-full"
                    onChange={(event): void => setQuery(event.target.value)}
                />
                <SearchableOptionList groups={visibleGroups} emptyText={emptyText} />
            </ComboboxContent>
        </Combobox>
    )
}
