/**
 * 文件筛选工具条：组合关键词搜索输入与模块多选下拉菜单。
 * 复用约定：搜索框取 @components/ui/input-group，多选菜单复用 ModuleFilterDropdown；
 * 关键词与已选模块由 FilesPage 经受控 props 注入，本组件不持有状态。
 * 关键约束：关键词上限 255 与服务端 fileListSchema 一致；模块选择行为由 ModuleFilterDropdown 负责。
 */
'use client'

import { IconSearch } from '@tabler/icons-react'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@components/ui/input-group'
import type { FileModule, FileModuleOption } from '@packages/contracts'
import { ModuleFilterDropdown } from './ModuleFilterDropdown'
import type { Dispatch, ReactElement, SetStateAction } from 'react'

export interface FileFilterToolbarProps {
    keyword: string
    modules: readonly FileModuleOption[]
    moduleLabels: ReadonlyMap<string, string>
    selectedModules: readonly FileModule[]
    onKeywordChange: (value: string) => void
    onModulesChange: Dispatch<SetStateAction<FileModule[]>>
}

export function FileFilterToolbar({
    keyword,
    modules,
    moduleLabels,
    selectedModules,
    onKeywordChange,
    onModulesChange,
}: FileFilterToolbarProps): ReactElement {
    return (
        <InputGroup className="w-96 max-w-full">
            <InputGroupAddon align="inline-start">
                <IconSearch />
            </InputGroupAddon>
            <InputGroupInput
                aria-label="搜索文件名或存储名"
                maxLength={255}
                placeholder="搜索文件名或存储名..."
                value={keyword}
                onChange={(event) => onKeywordChange(event.target.value)}
            />
            <InputGroupAddon align="inline-end" className="h-full border-l border-input p-0 has-[>button]:mr-0">
                <ModuleFilterDropdown
                    modules={modules}
                    moduleLabels={moduleLabels}
                    selectedModules={selectedModules}
                    onModulesChange={onModulesChange}
                />
            </InputGroupAddon>
        </InputGroup>
    )
}
