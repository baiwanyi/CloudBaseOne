/**
 * 模块多选筛选下拉：展示已启用模块及已选但失效的模块项，并汇总当前筛选标签。
 * 复用约定：菜单组件取 @components/ui/dropdown-menu，触发器取 @packages/components/Button；
 * 已选模块与标签映射由 FileFilterToolbar 注入，本组件不持有筛选状态。
 * 关键约束：任一项选择后收起菜单；多选通过重新打开继续累加并去重；失效模块项保留在菜单中以便单独取消。
 */
'use client'

import { IconChevronDown } from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import { Button } from '@packages/components/Button'
import type { FileModule, FileModuleOption } from '@packages/contracts'
import type { Dispatch, ReactElement, SetStateAction } from 'react'

/** 生成模块筛选按钮的摘要文案 */
function buildModuleFilterLabel(
    selected: readonly FileModule[],
    labels: ReadonlyMap<string, string>,
    allModulesLabel: string,
    selectedLabel: (count: number) => string,
): string {
    if (selected.length === 0) return allModulesLabel
    if (selected.length === 1) {
        const key = selected[0] ?? ''
        return labels.get(key) ?? key
    }
    return selectedLabel(selected.length)
}

export interface ModuleFilterDropdownProps {
    modules: readonly FileModuleOption[]
    moduleLabels: ReadonlyMap<string, string>
    selectedModules: readonly FileModule[]
    onModulesChange: Dispatch<SetStateAction<FileModule[]>>
}

export function ModuleFilterDropdown({
    modules,
    moduleLabels,
    selectedModules,
    onModulesChange,
}: ModuleFilterDropdownProps): ReactElement {
    const { t } = useTranslation()
    const moduleFilterLabel = buildModuleFilterLabel(selectedModules, moduleLabels, t('files.filter.all'), (count) =>
        t('files.filter.selected', { count }),
    )
    const staleSelected = selectedModules.filter((key) => !modules.some((item) => item.key === key))
    const handleModuleCheckedChange = (key: FileModule, isChecked: boolean): void => {
        onModulesChange((previous) => {
            if (isChecked) {
                return previous.includes(key) ? previous : [...previous, key]
            }
            return previous.filter((item) => item !== key)
        })
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-full rounded-l-none rounded-r-lg px-2.5 text-foreground hover:bg-muted/50"
                        aria-label={t('files.filter.byModule')}
                    />
                }
            >
                <span className="max-w-24 truncate">{moduleFilterLabel}</span>
                <IconChevronDown className="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>{t('files.filter.byModule')}</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuCheckboxItem
                        checked={selectedModules.length === 0}
                        closeOnClick
                        onCheckedChange={() => onModulesChange([])}
                    >
                        {t('files.filter.all')}
                    </DropdownMenuCheckboxItem>
                    {modules.map((item) => (
                        <DropdownMenuCheckboxItem
                            key={item.key}
                            checked={selectedModules.includes(item.key)}
                            closeOnClick
                            onCheckedChange={(isChecked) => handleModuleCheckedChange(item.key, isChecked)}
                        >
                            {item.label}
                        </DropdownMenuCheckboxItem>
                    ))}
                    {staleSelected.map((key) => (
                        <DropdownMenuCheckboxItem
                            key={key}
                            checked
                            closeOnClick
                            onCheckedChange={(isChecked) => handleModuleCheckedChange(key, isChecked)}
                        >
                            {moduleLabels.get(key) ?? t('files.filter.stale', { key })}
                        </DropdownMenuCheckboxItem>
                    ))}
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
