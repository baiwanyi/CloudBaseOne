/**
 * 菜单显示控制：侧边栏图标按钮展开 Popover，用 Switch 切换各菜单项的显示与隐藏。
 * 复用约定：复用 ActionPopover 承载触发按钮与面板，菜单数据与回调由 AppSidebar 经 props 注入，不直接访问服务层。
 * 关键约束：写操作进行中禁用所有开关避免重复提交；读取错误在面板内以 Alert 展示，写操作结果由 Hook 提示。
 */
'use client'

import { IconAdjustmentsHorizontal } from '@tabler/icons-react'
import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import type { MenuVisibilityItem } from '@apps/hooks/useMenuVisibility'
import { Skeleton } from '@components/ui/skeleton'
import { ActionPopover } from '@packages/components/ActionPopover'
import { Alert } from '@packages/components/Alert'
import { Switch } from '@packages/components/Switch'

interface MenuVisibilityControlProps {
    items: MenuVisibilityItem[]
    isLoading: boolean
    error: string | null
    pendingId: number | null
    onToggle: (id: number, isVisible: boolean) => void
}

export const MenuVisibilityControl = ({
    items,
    isLoading,
    error,
    pendingId,
    onToggle,
}: MenuVisibilityControlProps): ReactElement => {
    const { t } = useTranslation()

    return (
        <ActionPopover
            tooltip={t('menu.title')}
            icon={<IconAdjustmentsHorizontal className="size-5" data-icon="inline-start" />}
            size="icon"
            align="start"
            width="md"
            disabled={false}
            buttonProps={{
                'aria-label': t('menu.title'),
                className: 'text-muted-foreground hover:text-sidebar-foreground hover:bg-muted-foreground/15',
            }}
        >
            {() => (
                <div className="flex flex-col gap-2">
                    {error !== null && <Alert title={error} variant="destructive" />}
                    {isLoading ? (
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-6 w-full" />
                            <Skeleton className="h-6 w-full" />
                        </div>
                    ) : (
                        items.map((item) => (
                            <label key={item.id} className="flex items-center justify-between gap-2 text-sm">
                                <span className="truncate">{item.title}</span>
                                <Switch
                                    size="sm"
                                    checked={item.isVisible}
                                    disabled={pendingId !== null}
                                    onCheckedChange={(checked: boolean) => onToggle(item.id, checked)}
                                />
                            </label>
                        ))
                    )}
                </div>
            )}
        </ActionPopover>
    )
}
