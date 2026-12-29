/**
 * 认证表单字段容器：统一字段说明、输入控件与内联错误文案的垂直排布。
 * 复用约定：由登录与注册字段区经 props 注入错误文案与输入控件，输入框的 aria-invalid 由调用方设置。
 * 关键约束：仅承担布局与错误展示职责，不持有表单值或校验状态。
 */
'use client'

import { type ReactElement, type ReactNode } from 'react'
import { FieldError } from './FieldError'

interface FormFieldProps {
    error?: string
    hint?: string
    children: ReactNode
}

export const FormField = ({ error, hint, children }: FormFieldProps): ReactElement => (
    <div className="flex flex-col gap-1">
        {hint !== undefined && <p className="text-xs text-muted-foreground">{hint}</p>}
        {children}
        <FieldError message={error} />
    </div>
)
