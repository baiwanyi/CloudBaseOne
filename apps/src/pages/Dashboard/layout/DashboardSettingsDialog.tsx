/**
 * 仪表盘设置弹窗：按需勾选小部件显示状态并上下调整排列顺序。
 * 复用约定：由页面入口注入配置项与保存回调，弹窗骨架复用 @packages/components/Dialog，显隐由 Switch 承载。
 * 关键约束：仅维护弹窗局部草稿，点击保存时才经 onSave 提交；由入口按打开状态挂载以确保每次打开载入最新配置。
 */
'use client'

import { IconArrowDown, IconArrowUp } from '@tabler/icons-react'
import { useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import { Switch } from '@packages/components/Switch'
import type { DashboardWidgetItem } from '../Dashboard.types'

interface DashboardSettingsDialogProps {
    items: readonly DashboardWidgetItem[]
    isSaving: boolean
    onSave: (items: readonly DashboardWidgetItem[]) => void
    onClose: () => void
}

export const DashboardSettingsDialog = ({
    items,
    isSaving,
    onSave,
    onClose,
}: DashboardSettingsDialogProps): ReactElement => {
    const { t } = useTranslation()
    const [draft, setDraft] = useState<readonly DashboardWidgetItem[]>(items)

    const handleToggle = (id: string, isVisible: boolean): void => {
        setDraft((current) => current.map((item) => (item.id === id ? { ...item, isVisible } : item)))
    }

    const handleMove = (id: string, direction: -1 | 1): void => {
        setDraft((current) => {
            const index = current.findIndex((item) => item.id === id)
            const target = index + direction
            if (index < 0 || target < 0 || target >= current.length) return current
            const next = [...current]
            const [moved] = next.splice(index, 1)
            if (moved === undefined) return current
            next.splice(target, 0, moved)
            return next
        })
    }

    const handleSave = (): void => onSave(draft)

    return (
        <Dialog
            open
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
            title={t('dashboard.settings.title')}
            description={t('dashboard.settings.description')}
            onConfirm={handleSave}
            isLoading={isSaving}
            confirmLabel={t('common.save')}
        >
            <div className="flex flex-col gap-2">
                {draft.map((item, index) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                        <Switch
                            checked={item.isVisible}
                            onCheckedChange={(checked) => handleToggle(item.id, checked)}
                        />
                        <span className="min-w-0 flex-1 truncate text-sm">{t(item.title)}</span>
                        <div className="flex items-center gap-1">
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={index === 0}
                                onClick={() => handleMove(item.id, -1)}
                            >
                                <IconArrowUp className="size-4" />
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={index === draft.length - 1}
                                onClick={() => handleMove(item.id, 1)}
                            >
                                <IconArrowDown className="size-4" />
                            </Button>
                        </div>
                    </div>
                ))}
            </div>
        </Dialog>
    )
}
