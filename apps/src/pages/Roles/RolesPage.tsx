/**
 * 角色权限内置页组装层：连接 useRoles 与角色矩阵表格，仅提供刷新操作。
 * 复用约定：数据与操作回调由 useRoles 统一提供，展示结构由 layout/RolesTable 承载。
 * 关键约束：平台固定角色字典禁止新增、删除或覆盖权限矩阵；页面级错误单一由 AppMessage 承载，服务端仍独立鉴权。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { useRoles } from './hook/useRoles'
import { RolesTable } from './layout/RolesTable'

export default function RolesPage(): ReactElement {
    const { t } = useTranslation()
    const { roles, isLoading, error, refresh } = useRoles()
    const pageMessage = error

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('roles.title')}</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={refresh}>
                        {t('common.refresh')}
                    </Button>
                </AppAction>
                <AppDescription>{t('roles.description')}</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <RolesTable roles={roles} isLoading={isLoading} />
            </AppContent>
        </AppPage>
    )
}
