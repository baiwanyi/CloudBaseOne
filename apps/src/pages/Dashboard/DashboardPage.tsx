/**
 * 仪表盘首页：以自适应网格展示小部件，并提供按用户自定义显隐与排序的设置入口。
 * 复用约定：可见小部件与设置回调由 useDashboard 统一提供，页壳由 AppPage 提供，网格与设置弹窗由 layout/ 承载。
 * 关键约束：小部件 id 冲突在启动期抛错、按会话权限与用户偏好过滤；页面级错误由 AppMessage 展示，局部错误由小部件边界隔离。
 */
'use client'

import { IconSettings } from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { useDashboard } from './hook/useDashboard'
import { DashboardSettingsDialog } from './layout/DashboardSettingsDialog'
import { DashboardWidgetGrid } from './layout/DashboardWidgetGrid'
import type { ReactElement } from 'react'

export default function DashboardPage(): ReactElement {
    const {
        visibleWidgets,
        settingsItems,
        isSettingsOpen,
        openSettings,
        closeSettings,
        handleSaveSettings,
        isSavingSettings,
        pageMessage,
    } = useDashboard()
    const { t } = useTranslation()

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('dashboard.title')}</AppTitle>
                <AppAction>
                    <Button variant="ghost" size="icon" tooltip={t('dashboard.settings')} onClick={openSettings}>
                        <IconSettings className="size-4" />
                    </Button>
                </AppAction>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <DashboardWidgetGrid widgets={visibleWidgets} />
                {isSettingsOpen && (
                    <DashboardSettingsDialog
                        items={settingsItems}
                        isSaving={isSavingSettings}
                        onSave={handleSaveSettings}
                        onClose={closeSettings}
                    />
                )}
            </AppContent>
        </AppPage>
    )
}
