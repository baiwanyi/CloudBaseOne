/**
 * 权限不足页面，供权限守卫重定向使用。
 * 复用约定：作为独立路由渲染，不参与注册契约。
 * 关键约束：不展示任何用户或权限明细，避免泄露权限配置。
 */
'use client'

import { useNavigate } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { Button } from '@packages/components/Button'
import type { ReactElement } from 'react'

export default function ForbiddenPage(): ReactElement {
    const navigate = useNavigate()
    const { t } = useTranslation()

    return (
        <main className="flex min-h-screen flex-col items-center justify-center gap-4">
            <h1 className="text-2xl font-semibold">403</h1>
            <p className="text-muted-foreground">{t('error.forbiddenDesc')}</p>
            <Button onClick={() => navigate('/')}>{t('common.backHome')}</Button>
        </main>
    )
}
