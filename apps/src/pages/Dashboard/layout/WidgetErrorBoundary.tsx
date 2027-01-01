/**
 * 小部件错误边界：隔离单个小部件动态加载与渲染异常，避免整页崩溃。
 * 复用约定：包裹 DashboardWidgetHost 的 Suspense 内容，复用通用 Alert 展示错误与重试入口。
 * 关键约束：React 仅支持通过类组件实现 getDerivedStateFromError，此处为函数组件规范的技术例外；重试须由外层重建 lazy 组件以重新触发动态导入。
 */
'use client'

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Alert } from '@packages/components/Alert'

interface WidgetErrorBoundaryProps {
    /** 已由调用方翻译的小部件名称：用于日志与错误标题拼接 */
    title: string
    /** 已由调用方翻译的错误标题与重试文案：类组件无法使用 useTranslation，由函数组件调用方传入 */
    errorTitle: string
    retryLabel: string
    onRetry: () => void
    children: ReactNode
}

interface WidgetErrorBoundaryState {
    error: Error | null
}

export class WidgetErrorBoundary extends Component<WidgetErrorBoundaryProps, WidgetErrorBoundaryState> {
    state: WidgetErrorBoundaryState = { error: null }

    static getDerivedStateFromError(error: Error): WidgetErrorBoundaryState {
        return { error }
    }

    componentDidCatch(error: Error, info: ErrorInfo): void {
        console.error('[dashboard] 小部件加载失败', this.props.title, error.message, info.componentStack)
    }

    private readonly handleRetry = (): void => {
        this.setState({ error: null })
        this.props.onRetry()
    }

    render(): ReactNode {
        if (this.state.error !== null) {
            return (
                <Alert
                    title={this.props.errorTitle}
                    variant="destructive"
                    callback={this.handleRetry}
                    actionText={this.props.retryLabel}
                    actionStatus="outline"
                />
            )
        }
        return this.props.children
    }
}
