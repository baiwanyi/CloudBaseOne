/**
 * 小部件错误边界：隔离单个小部件动态加载与渲染异常，避免整页崩溃。
 * 复用约定：包裹 DashboardWidgetHost 的 Suspense 内容，复用通用 Alert 展示错误与重试入口。
 * 关键约束：React 仅支持通过类组件实现 getDerivedStateFromError，此处为函数组件规范的技术例外；重试须由外层重建 lazy 组件以重新触发动态导入。
 */
'use client'

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Alert } from '@packages/components/Alert'

interface WidgetErrorBoundaryProps {
    title: string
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
                    title={`${this.props.title}加载失败，请重试`}
                    variant="destructive"
                    callback={this.handleRetry}
                    actionText="重试"
                    actionStatus="outline"
                />
            )
        }
        return this.props.children
    }
}
