/**
 * 仪表盘页面数据 Hook：聚合内置与扩展注册的小部件，按会话权限和用户偏好过滤排序。
 * 复用约定：注册列表来自 useAppRegister，用户偏好由 useDashboardPreferences 提供，页面入口仅依赖本 Hook。
 * 关键约束：无权限的小部件不进入列表；用户偏好可隐藏和重排小部件，保存后按资源键失效缓存。
 */
'use client'

import { useCallback, useMemo, useState } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { useAppRegister } from '@apps/register/context'
import type { DashboardWidget } from '@apps/types/dashboard'
import type { DashboardPreferences } from '@packages/contracts'
import { useDashboardPreferences } from './useDashboardPreferences'
import type { DashboardWidgetItem } from '../Dashboard.types'
import { resolveVisibleWidgets, sortByPreferenceOrder } from '../utils/dashboard-preferences'
import { builtinWidgets } from '../widgets'

export interface UseDashboardResult {
    visibleWidgets: readonly DashboardWidget[]
    settingsItems: readonly DashboardWidgetItem[]
    isSettingsOpen: boolean
    openSettings: () => void
    closeSettings: () => void
    handleSaveSettings: (items: readonly DashboardWidgetItem[]) => void
    isSavingSettings: boolean
    pageMessage: string | null
}

export const useDashboard = (): UseDashboardResult => {
    const { widgets } = useAppRegister()
    const [isSettingsOpen, setSettingsOpen] = useState(false)

    const openSettings = useCallback((): void => setSettingsOpen(true), [])
    const closeSettings = useCallback((): void => setSettingsOpen(false), [])
    const { preferences, isSaving, error, savePreferences } = useDashboardPreferences({ onSaved: closeSettings })

    const permittedWidgets = useMemo<readonly DashboardWidget[]>(() => {
        const permissionKeys = getPermissionKeys()
        return [...builtinWidgets, ...widgets].filter(
            (widget) => widget.permission === undefined || permissionKeys.includes(widget.permission),
        )
    }, [widgets])

    const visibleWidgets = useMemo(
        () => resolveVisibleWidgets(permittedWidgets, preferences),
        [permittedWidgets, preferences],
    )

    const settingsItems = useMemo<readonly DashboardWidgetItem[]>(() => {
        const hidden = new Set(preferences.hidden)
        return sortByPreferenceOrder(permittedWidgets, preferences.order).map((widget) => ({
            id: widget.id,
            title: widget.title,
            isVisible: !hidden.has(widget.id),
        }))
    }, [permittedWidgets, preferences])

    const handleSaveSettings = useCallback(
        (items: readonly DashboardWidgetItem[]): void => {
            const nextPreferences: DashboardPreferences = {
                order: items.map((item) => item.id),
                hidden: items.filter((item) => !item.isVisible).map((item) => item.id),
            }
            savePreferences(nextPreferences)
        },
        [savePreferences],
    )

    return {
        visibleWidgets,
        settingsItems,
        isSettingsOpen,
        openSettings,
        closeSettings,
        handleSaveSettings,
        isSavingSettings: isSaving,
        pageMessage: error,
    }
}
