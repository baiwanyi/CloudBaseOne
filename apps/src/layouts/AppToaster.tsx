/**
 * 全局 Toast 容器：挂载 shadcn Base Toast 并保持深色外观。
 * 复用约定：业务侧统一通过 @components/ui/toast 的 toast.add 或 @packages/components/Toast 封装发起提示，由启动入口在 Provider 栈内挂载一次。
 * 关键约束：viewport 上的 dark 类使提示始终使用深色主题变量；圆角与位置通过 toastClassName / viewportClassName 覆盖。
 */
'use client'

import { type ReactElement } from 'react'
import { Toaster } from '@components/ui/toast'

/** 全局 Toast 渲染出口：右下角不居中、深色、小圆角 */
export function AppToaster(): ReactElement {
    return (
        <Toaster
            viewportClassName="dark left-auto mx-0"
            toastClassName="rounded-xl me-3"
        />
    )
}
