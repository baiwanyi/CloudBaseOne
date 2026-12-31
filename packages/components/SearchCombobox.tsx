/**
 * 多选搜索组合框：输入区展示已选 chips（可移除，超出上限汇总为 +n），下拉限高滚动并支持按名称搜索，选中项可连续勾选。
 * 复用约定：结构取 @components/ui/combobox（Base UI），选项及其分组由调用方给定；本组件只按 label 过滤，
 * 不持有业务选项，值以字符串数组回传；已选 chips 最多展示 3 个，其余以 +n 汇总。
 * 关键约束：下拉面板以 chips 容器为锚点自动定位；选中后清空搜索词但保留面板以便连续勾选；
 * 空分组展示调用方给定的空态文案；输入框受控于 Root 的 inputValue，不在 Input 上重复绑定 onChange。
 */
'use client'

import { useMemo, useState } from 'react'
import {
    Combobox,
    ComboboxChip,
    ComboboxChips,
    ComboboxChipsInput,
    ComboboxContent,
    ComboboxGroup,
    ComboboxItem,
    ComboboxLabel,
    ComboboxList,
    ComboboxValue,
    useComboboxAnchor,
} from '@components/ui/combobox'
import type { JSX } from 'react'

/** 已选 chips 的最大展示数：超出部分汇总为 +n，避免输入区撑高 */
const VISIBLE_CHIP_LIMIT = 3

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
    /** 无障碍标签，用于输入框 */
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

/** 输入区外观：与 ui/input 保持同一套圆角与聚焦环，已选 chip 沿用浅主色 */
const COMBOBOX_CHIPS_CLASS = 'w-full gap-1 has-data-[slot=combobox-chip]:px-1 has-data-[slot=combobox-chip]:py-1'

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

/** 多选搜索组合框：输入区展示 chips 并可搜索过滤，列表限高滚动，面板不参与所在滚动区高度 */
export function SearchCombobox({
    label,
    value,
    groups,
    placeholder,
    emptyText,
    onChange,
}: SearchComboboxProps): JSX.Element {
    const anchor = useComboboxAnchor()
    const [query, setQuery] = useState('')
    const normalizedQuery = query.trim().toLowerCase()
    const visibleGroups = useMemo(
        () =>
            groups
                .map((group) => ({
                    ...group,
                    options: group.options.filter((option) => option.label.toLowerCase().includes(normalizedQuery)),
                }))
                .filter((group) => group.options.length > 0),
        [groups, normalizedQuery],
    )
    // 把过滤后的分组同步给底座，保证键盘导航与可选项集合一致；内置过滤交由本组件控制
    const items = useMemo(
        () => visibleGroups.map((group) => ({ label: group.label, items: group.options })),
        [visibleGroups],
    )
    const labelByValue = useMemo(() => {
        const map = new Map<string, string>()
        for (const group of groups) {
            for (const option of group.options) {
                map.set(option.value, option.label)
            }
        }
        return map
    }, [groups])

    return (
        <Combobox
            multiple
            filter={null}
            items={items}
            value={[...value]}
            inputValue={query}
            onInputValueChange={(nextValue): void => {
                setQuery(nextValue)
            }}
            onOpenChange={(isOpen): void => {
                if (!isOpen) setQuery('')
            }}
            onValueChange={(next): void => {
                onChange(next)
                setQuery('')
            }}
        >
            <ComboboxChips ref={anchor} className={COMBOBOX_CHIPS_CLASS}>
                <ComboboxValue>
                    {(selected: readonly string[]) => {
                        const visibleValues = selected.slice(0, VISIBLE_CHIP_LIMIT)
                        const hiddenCount = selected.length - visibleValues.length
                        return (
                            <>
                                {visibleValues.map((selectedValue) => (
                                    <ComboboxChip
                                        key={selectedValue}
                                        className="bg-primary/10 text-primary [&_[data-slot=combobox-chip-remove]]:hover:text-destructive"
                                    >
                                        {labelByValue.get(selectedValue) ?? selectedValue}
                                    </ComboboxChip>
                                ))}
                                {hiddenCount > 0 && (
                                    <span className="px-1 text-xs text-muted-foreground">+{hiddenCount}</span>
                                )}
                                <ComboboxChipsInput
                                    aria-label={label}
                                    placeholder={selected.length === 0 ? placeholder : ''}
                                    className="text-sm placeholder:text-muted-foreground"
                                />
                            </>
                        )
                    }}
                </ComboboxValue>
            </ComboboxChips>
            <ComboboxContent anchor={anchor} className="max-w-88 p-1 whitespace-nowrap">
                <SearchableOptionList groups={visibleGroups} emptyText={emptyText} />
            </ComboboxContent>
        </Combobox>
    )
}
