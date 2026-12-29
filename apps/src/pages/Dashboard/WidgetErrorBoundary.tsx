/**
 * 小部件错误边界：隔离单个小部件动态加载与渲染异常，避免整页崩溃。
 * 复用约定：包裹 LazyWidget 的 Suspense 内容，复用 Alert 与 Button 原语展示错误和重试入口。
 * 关键约束：React 仅支持通过类组件实现 getDerivedStateFromError，此处为函数组件规范的技术例外；重试须由外层重建 lazy 组件以重新触发动态导入。
 */
'use client'

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Alert, AlertDescription } from '@components/ui/alert'
import { Button } from '@components/ui/button'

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
                <Alert variant="destructive">
                    <AlertDescription className="flex items-center justify-between gap-2">
                        <span>{this.props.title}加载失败，请重试</span>
                        <Button variant="outline" size="sm" onClick={this.handleRetry}>
                            重试
                        </Button>
                    </AlertDescription>
                </Alert>
            )
        }
        return this.props.children
    }
}
