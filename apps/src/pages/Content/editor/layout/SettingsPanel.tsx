/**
 * 设置侧栏：在块属性与文章字段两个面板间切换，宽屏为固定侧栏，窄屏使用 Sheet 自右侧滑出。
 * 复用约定：块/文档面板分别由 BlockSettingsPanel 与 DocumentSettingsPanel 提供；窄屏容器复用 shadcn Sheet；
 * 块信息取自编辑器当前块快照，类型文案由 block-meta 映射。
 * 关键约束：宽屏侧栏与窄屏 Sheet 按 1280px 断点二选一挂载，避免同一面板出现重复表单 id；
 * activeTab 由页面传入，面板开关与顶栏设置按钮经 isPanelOpen / onPanelOpenChange 联动。
 */
'use client'

import { IconX } from '@tabler/icons-react'
import { cn } from 'cn'
import { Sheet, SheetContent, SheetTitle } from '@components/ui/sheet'
import { Button } from '@packages/components/Button'
import { BlockSettingsPanel } from './BlockSettingsPanel'
import { DocumentSettingsPanel } from './DocumentSettingsPanel'
import type { ContentFormData } from '../../Content.types'
import type { EditorTranslate } from '../translate'
import type { EditorActiveBlock, EditorBlockAttrsPatch } from '@baiwanyi/mdeditor'
import type { ReactElement } from 'react'
import { readBlockMeta } from '../block-meta'
import { useIsWideViewport } from '../hook/useIsWideViewport'

export type SettingsTab = 'block' | 'doc'

export interface SettingsPanelProps {
    isPanelOpen: boolean
    onPanelOpenChange: (isOpen: boolean) => void
    activeTab: SettingsTab
    onTabChange: (tab: SettingsTab) => void
    activeBlock: EditorActiveBlock | null
    onApplyBlockAttrs: (patch: EditorBlockAttrsPatch) => void
    formData: ContentFormData
    onFormChange: (updater: (prev: ContentFormData) => ContentFormData) => void
    onRequestImage: () => Promise<string | null>
    t: EditorTranslate
}

const TAB_CLASS = 'h-7 rounded-md text-sm font-medium text-muted-foreground transition-colors'
const TAB_ACTIVE_CLASS = 'bg-card text-foreground shadow-sm'

export function SettingsPanel({
    isPanelOpen,
    onPanelOpenChange,
    activeTab,
    onTabChange,
    activeBlock,
    onApplyBlockAttrs,
    formData,
    onFormChange,
    onRequestImage,
    t,
}: SettingsPanelProps): ReactElement {
    const isWideViewport = useIsWideViewport()
    const activeLabel = activeBlock === null ? '' : t(readBlockMeta(activeBlock.type).labelKey)

    const panelBody = (
        <>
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
                <BlockSettingsPanel
                    block={activeBlock}
                    onApplyBlockAttrs={onApplyBlockAttrs}
                    onRequestImage={onRequestImage}
                    t={t}
                />
            </div>
            <div
                id="editor-panel-doc"
                role="tabpanel"
                aria-labelledby="editor-tab-doc"
                hidden={activeTab !== 'doc'}
                className="min-h-0 flex-1 overflow-y-auto"
            >
                <DocumentSettingsPanel
                    formData={formData}
                    onFormChange={onFormChange}
                    onRequestImage={onRequestImage}
                    t={t}
                />
            </div>
            <div aria-live="polite" className="sr-only">
                {activeBlock === null
                    ? ''
                    : t('content.editor.announce.selected', {
                          index: String(activeBlock.index + 1),
                          type: activeLabel,
                      })}
            </div>
        </>
    )

    if (!isWideViewport) {
        return (
            <Sheet open={isPanelOpen} onOpenChange={onPanelOpenChange}>
                <SheetContent side="right" showCloseButton={false} className="gap-0 bg-card p-0">
                    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                        <SheetTitle className="text-sm font-semibold">{t('content.editor.settings')}</SheetTitle>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="-mr-1 text-muted-foreground"
                            aria-label={t('content.editor.closePanel')}
                            onClick={() => onPanelOpenChange(false)}
                        >
                            <IconX aria-hidden="true" />
                        </Button>
                    </div>
                    <div data-editor-panel className="flex min-h-0 flex-1 flex-col overflow-hidden">
                        {panelBody}
                    </div>
                </SheetContent>
            </Sheet>
        )
    }

    return (
        <aside
            aria-label={t('content.editor.settings')}
            data-editor-panel
            className="flex w-80 shrink-0 flex-col overflow-hidden border-l border-border bg-card"
        >
            {panelBody}
        </aside>
    )
}
