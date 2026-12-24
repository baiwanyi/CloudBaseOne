/**
 * 认证表单字段错误块：以统一内联样式展示单个字段的校验提示。
 * 复用约定：由 layout/ 字段组件经 props 注入错误文案，仅承担展示职责，不持有表单状态。
 * 关键约束：字段级错误保持内联展示，与页面级 AppMessage 消息条职责分离。
 */
'use client'

import { type ReactElement } from 'react'

interface FieldErrorProps {
    message?: string
}

export const FieldError = ({ message }: FieldErrorProps): ReactElement | null => {
    return message ? <p className="text-sm text-destructive">{message}</p> : null
}
