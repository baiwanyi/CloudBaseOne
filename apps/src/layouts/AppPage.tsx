/**
 * 页级容器：统一页头、操作按钮与编辑态底部操作栏。
 * 复用约定：标题、描述、主次操作与返回回调全部通过 props 注入；编辑态切换时滚动内容区到顶部。
 * 关键约束：编辑态隐藏顶部操作，仅在底部展示操作栏；滚动复位依赖根布局的 #app-content 容器。
 */
'use client'

import { ChevronLeft, LoaderCircle } from 'lucide-react'
import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type ReactElement,
    type ReactNode,
} from 'react'
import { cn } from '@apps/utils'
import { Button } from '@components/ui/button'

interface ButtonConfig {
    label: string
    onClick?: () => void
    disabled?: boolean
}

interface AppPageProps {
    title?: string
    description?: string
    handlePrimary?: ButtonConfig
    handleSecondary?: ButtonConfig
    onBack?: () => void
    children?: ReactNode
    message?: ReactNode
    isEditMode?: boolean
    isLoading?: boolean
}

interface PageActionsRenderProps {
    handlePrimary?: ButtonConfig
    handleSecondary?: ButtonConfig
    onBack?: () => void
    isLoading?: boolean
    className?: string
}

function PageActionsRender({
    handlePrimary,
    handleSecondary,
    onBack,
    isLoading,
    className,
}: PageActionsRenderProps): ReactElement {
    return (
        <div className={cn('flex items-center gap-2', className)}>
            {onBack && (
                <Button
                    variant="outline"
                    size="icon"
                    title="返回"
                    onClick={onBack}
                    disabled={isLoading}>
                    <ChevronLeft />
                </Button>
            )}
            {handleSecondary && (
                <Button
                    variant="outline"
                    onClick={handleSecondary.onClick}
                    disabled={isLoading || handleSecondary.disabled}>
                    {handleSecondary.label}
                </Button>
            )}
            {handlePrimary && (
                <Button
                    onClick={handlePrimary.onClick}
                    disabled={isLoading || handlePrimary.disabled}>
                    {handlePrimary.label}
                </Button>
            )}
        </div>
    )
}

export function AppPage({
    title,
    description,
    handlePrimary,
    handleSecondary,
    onBack,
    children,
    message,
    isEditMode = false,
    isLoading = false,
}: AppPageProps): ReactElement {
    const previousEditMode = useRef(isEditMode)
    const [isTransitioning, setTransitioning] = useState(false)
    const mountedRef = useRef(false)

    useLayoutEffect(() => {
        if (previousEditMode.current !== isEditMode) {
            previousEditMode.current = isEditMode
            setTransitioning(true)
            queueMicrotask(() => {
                if (!mountedRef.current) return
                const element = document.getElementById('app-content')
                if (element) {
                    void element.scrollHeight
                    element.scrollTop = 0
                }
                setTransitioning(false)
            })
        }
    }, [isEditMode])

    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])

    return (
        <div
            className={cn(
                'flex flex-col flex-1 space-y-6 relative',
                isTransitioning && 'invisible',
            )}>
            <header className="flex items-center justify-between">
                <div className="space-y-1">
                    {title && <h1 className="text-2xl font-heading">{title}</h1>}
                    {description && <p className="lead text-base">{description}</p>}
                </div>
                {!isEditMode && (
                    <PageActionsRender
                        handlePrimary={handlePrimary}
                        handleSecondary={handleSecondary}
                        onBack={onBack}
                        isLoading={isLoading}
                    />
                )}
            </header>
            <section
                aria-label={title ?? '页面内容'}
                className="flex flex-col flex-1 space-y-6">
                {children}
            </section>
            {isEditMode && (
                <div className="flex items-center justify-between border-t sticky bg-white/50 backdrop-blur-xs -mx-6 -mb-6 px-6 py-3 -bottom-6 left-0 right-0 z-50">
                    <div>
                        {isLoading ? (
                            <LoaderCircle className="animate-spin size-5" />
                        ) : (
                            message
                        )}
                    </div>
                    <PageActionsRender
                        handlePrimary={handlePrimary}
                        handleSecondary={handleSecondary}
                        onBack={onBack}
                        isLoading={isLoading}
                    />
                </div>
            )}
        </div>
    )
}
