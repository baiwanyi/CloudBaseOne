/**
 * 设置侧栏页签栏：在「块」与「文档」两个页签间切换，仅发出切换事件不持有选中状态。
 * 复用约定：页签按钮遵循 ARIA tab 约定并通过 aria-controls 关联对应面板，文案经 EditorTranslate 注入；
 * 选中项由 SettingsPanel 作为受控值传入。
 * 关键约束：DOM id 固定为 editor-tab-{block|doc}，面板侧 aria-labelledby 依赖这两个 id。
 */
'use client'

import { cn } from 'cn'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

export type SettingsTab = 'block' | 'doc'

const TAB_CLASS = 'h-7 rounded-md text-sm font-medium text-muted-foreground transition-colors'
const TAB_ACTIVE_CLASS = 'bg-card text-foreground shadow-sm'

const TABS: readonly { readonly id: SettingsTab; readonly labelKey: string }[] = [
    { id: 'block', labelKey: 'content.editor.tab.block' },
    { id: 'doc', labelKey: 'content.editor.tab.doc' },
]

export interface SettingsTabsProps {
    readonly activeTab: SettingsTab
    readonly onTabChange: (tab: SettingsTab) => void
    readonly t: EditorTranslate
}

export function SettingsTabs({ activeTab, onTabChange, t }: SettingsTabsProps): ReactElement {
    return (
        <div
            role="tablist"
            aria-label={t('content.editor.settings')}
            className="m-3 grid shrink-0 grid-cols-2 gap-0.5 rounded-lg bg-secondary p-0.5"
        >
            {TABS.map((tab) => (
                <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`editor-tab-${tab.id}`}
                    aria-selected={activeTab === tab.id}
                    aria-controls={`editor-panel-${tab.id}`}
                    className={cn(TAB_CLASS, activeTab === tab.id && TAB_ACTIVE_CLASS)}
                    onClick={() => onTabChange(tab.id)}
                >
                    {t(tab.labelKey)}
                </button>
            ))}
        </div>
    )
}
