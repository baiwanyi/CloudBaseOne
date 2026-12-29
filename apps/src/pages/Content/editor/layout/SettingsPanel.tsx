/**
 * 设置侧栏：在块属性与文章字段两个面板间切换，并承载窄屏底部面板与桌面固定侧栏两种形态。
 * 复用约定：块面板与文档面板分别由 BlockSettingsPanel / DocumentSettingsPanel 提供，本组件只负责标签切换。
 * 关键约束：activeTab 由页面传入以在选中块或清空选择时同步切换；面板是否显示由 isPanelOpen 控制。
 */
'use client'

import { cn } from 'cn'
import { BlockSettingsPanel } from './BlockSettingsPanel'
import { DocumentSettingsPanel } from './DocumentSettingsPanel'
import type { ContentFormData } from '../../Content.types'
import type { UseBlockEditorResult } from '../hook/useBlockEditor'
import type { Block } from '../model/types'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

export type SettingsTab = 'block' | 'doc'

export interface SettingsPanelProps {
    isPanelOpen: boolean
    activeTab: SettingsTab
    onTabChange: (tab: SettingsTab) => void
    selectedBlock: Block | null
    formData: ContentFormData
    onFormChange: (updater: (prev: ContentFormData) => ContentFormData) => void
    editor: UseBlockEditorResult
    onRequestImage: () => Promise<string | null>
    t: EditorTranslate
}

const TAB_CLASS = 'h-7 rounded-md text-sm font-medium text-muted-foreground transition-colors'
const TAB_ACTIVE_CLASS = 'bg-card text-foreground shadow-sm'

export function SettingsPanel({
    isPanelOpen,
    activeTab,
    onTabChange,
    selectedBlock,
    formData,
    onFormChange,
    editor,
    onRequestImage,
    t,
}: SettingsPanelProps): ReactElement {
    return (
        <aside
            aria-label={t('content.editor.settings')}
            data-editor-panel
            className={cn(
                'flex-col overflow-hidden bg-card',
                isPanelOpen
                    ? 'fixed inset-x-3 bottom-3 z-40 flex max-h-[55vh] rounded-xl border border-border shadow-xl lg:static lg:inset-auto lg:z-auto lg:max-h-none lg:w-80 lg:shrink-0 lg:rounded-none lg:border-0 lg:border-l lg:border-border lg:shadow-none'
                    : 'hidden lg:flex lg:w-80 lg:shrink-0 lg:border-l lg:border-border',
            )}
        >
            <div
                role="tablist"
                aria-label={t('content.editor.settings')}
                className="m-3 grid shrink-0 grid-cols-2 gap-0.5 rounded-lg bg-secondary p-0.5"
            >
                <button
                    type="button"
                    role="tab"
                    id="editor-tab-block"
                    aria-selected={activeTab === 'block'}
                    aria-controls="editor-panel-block"
                    className={cn(TAB_CLASS, activeTab === 'block' && TAB_ACTIVE_CLASS)}
                    onClick={() => onTabChange('block')}
                >
                    {t('content.editor.tab.block')}
                </button>
                <button
                    type="button"
                    role="tab"
                    id="editor-tab-doc"
                    aria-selected={activeTab === 'doc'}
                    aria-controls="editor-panel-doc"
                    className={cn(TAB_CLASS, activeTab === 'doc' && TAB_ACTIVE_CLASS)}
                    onClick={() => onTabChange('doc')}
                >
                    {t('content.editor.tab.doc')}
                </button>
            </div>
            <div
                id="editor-panel-block"
                role="tabpanel"
                aria-labelledby="editor-tab-block"
                hidden={activeTab !== 'block'}
                className="min-h-0 flex-1 overflow-y-auto"
            >
                <BlockSettingsPanel block={selectedBlock} editor={editor} onRequestImage={onRequestImage} t={t} />
            </div>
            <div
                id="editor-panel-doc"
                role="tabpanel"
                aria-labelledby="editor-tab-doc"
                hidden={activeTab !== 'doc'}
                className="min-h-0 flex-1 overflow-y-auto"
            >
                <DocumentSettingsPanel formData={formData} onFormChange={onFormChange} t={t} />
            </div>
            <div aria-live="polite" className="sr-only">
                {selectedBlock === null
                    ? ''
                    : t('content.editor.announce.selected', {
                          index: String(
                              editor.doc.blocks.findIndex((block) => block.id === selectedBlock.id) + 1,
                          ),
                          type: t(`content.editor.blockType.${selectedBlock.type}`),
                      })}
            </div>
        </aside>
    )
}
