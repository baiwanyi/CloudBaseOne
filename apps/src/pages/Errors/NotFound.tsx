/**
 * 未匹配路由的兜底页面。
 * 复用约定：作为 data router 的通配路由渲染，不参与注册契约。
 * 关键约束：仅展示通用提示，不回显未知路径内容。
 */
'use client'

import { useNavigate } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { Button } from '@packages/components/Button'
import type { ReactElement } from 'react'

export default function NotFoundPage(): ReactElement {
    const navigate = useNavigate()
    const { t } = useTranslation()

    return (
        <main className="flex min-h-screen flex-col items-center justify-center gap-4">
            <h1 className="text-2xl font-semibold">404</h1>
            <p className="text-muted-foreground">{t('error.notFoundDesc')}</p>
            <Button onClick={() => navigate('/')}>{t('common.backHome')}</Button>
        </main>
    )
}
