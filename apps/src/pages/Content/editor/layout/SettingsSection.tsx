/**
 * 文档设置折叠分区：默认展开的可折叠标题与内容容器，统一面板内字段分组的间距。
 * 复用约定：折叠交互取 @components/ui/collapsible，用于文档设置面板的别名摘要、封面、分类与标签分组；
 * 调用方只传标题与 children，内部容器负责内容间距。
 * 关键约束：默认展开，收起状态由组件内部维护，面板重挂载后回到展开态。
 */
'use client'

import { IconChevronDown } from '@tabler/icons-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@components/ui/collapsible'
import type { ReactElement, ReactNode } from 'react'

export interface SettingsSectionProps {
    readonly title: string
    readonly children: ReactNode
}

export function SettingsSection({ title, children }: SettingsSectionProps): ReactElement {
    return (
        <Collapsible defaultOpen className="flex flex-col gap-2">
            <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-1 text-left text-xs font-medium text-muted-foreground">
                <span className="flex-1">{title}</span>
                <IconChevronDown
                    className="size-3.5 transition-transform group-aria-expanded:rotate-180"
                    aria-hidden="true"
                />
            </CollapsibleTrigger>
            <CollapsibleContent className="h-(--collapsible-panel-height) min-w-0 overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0">
                <div className="flex flex-col gap-3 pt-0.5">{children}</div>
            </CollapsibleContent>
        </Collapsible>
    )
}
