/**
 * 主题读取 Hook，从 ThemeContext 获取当前主题与切换函数。
 * 复用约定：主题 Provider 由业务层提供，Hook 只负责读取与契约校验。
 * 关键约束：脱离 Provider 使用时立即报错，避免静默返回无效状态。
 */
'use client'

import { useContext } from 'react'
import { ThemeContext } from '@apps/types/themes'

export const useTheme = () => {
    const context = useContext(ThemeContext)
    if (!context) throw new Error('useTheme 必须在 ThemeProvider 内部使用')
    return context
}
