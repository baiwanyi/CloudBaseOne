/**
 * 页级骨架：以组合式插槽组织页头、标题与操作、说明、消息、菜单、主体与底栏，同一文件导出整族组件。
 * 复用约定：各槽位透传 ComponentProps 并经 cn 合并类名，以 data-slot 标记部件；消息槽复用 @packages/components/Alert 展示内联提示；
 * 页面按 Title → Action → Description → Message → Menu 书写：AppMessage 必须置于 AppHeader 内且为最后一个子组件，禁止放在 AppHeader 与 AppContent 之间；
 * 底栏渐变遮罩由 AppContent 测量宿主 #app-scroll 的溢出与滚动位置后按需挂载。
 * 关键约束：滚动由根布局 #app-scroll 承担，AppPage 不另建滚动容器；标题双击复制取整条文本并先取出再 await；
 * 非受控 Tooltip 沿用 @components/ui/tooltip 的无 Provider 用法（与 Badge、Button 一致）。
 */
'use client'

import { cn } from 'cn'
import { createContext, use, useEffect, useMemo, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@components/ui/tooltip'
import { Alert, type AlertProps } from '@packages/components/Alert'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { ComponentProps, MouseEvent, ReactElement } from 'react'

/** 底栏上方的渐变遮罩：滚动内容在按钮下方淡出，只在此处声明一次 */
const FOOTER_MASK_CLASS =
    'before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-10 before:bg-linear-to-t before:from-background before:to-transparent'

/** 滚动容器的测量精度：亚像素布局会让「恰好填满」被判成溢出、「恰好到底」被判成未到底 */
const SCROLL_TOLERANCE = 1

/** 底栏遮罩的可见性：AppContent 测量后写入，AppFooter 读取后决定是否挂渐变 */
interface FooterMaskState {
    isVisible: boolean
    setIsVisible: (visible: boolean) => void
}

/** 缺省为 null：页面未套 AppPage 时保持始终显示遮罩 */
const FooterMaskContext = createContext<FooterMaskState | null>(null)

function AppPage({ className, children, ...props }: ComponentProps<'div'>): ReactElement {
    // 首帧还不知道内容是否溢出，先按「不需要」渲染，避免无溢出时先闪一下渐变
    const [isFooterMaskVisible, setIsFooterMaskVisible] = useState(false)
    const footerMask = useMemo<FooterMaskState>(
        () => ({ isVisible: isFooterMaskVisible, setIsVisible: setIsFooterMaskVisible }),
        [isFooterMaskVisible],
    )
    return (
        <FooterMaskContext value={footerMask}>
            <div
                data-slot="app-page"
                className={cn('@container flex flex-1 min-h-0 flex-col relative gap-6', className)}
                {...props}
            >
                {children}
            </div>
        </FooterMaskContext>
    )
}

/** 标题与操作区的左右位置：end 为标题在左、操作区在右；start 为操作区夹持标题（首个在左、第二个在右） */
type AppHeaderAlign = 'start' | 'end'

interface AppHeaderProps extends ComponentProps<'header'> {
    align?: AppHeaderAlign
}

/** start 对齐的三列网格：标题钉在第 2 列第 1 行，说明与菜单等其余子元素一律跨满整行 */
const HEADER_START_CLASS = [
    'grid grid-cols-[auto_minmax(0,1fr)_auto]',
    '[&>[data-slot=app-title]]:col-start-2 [&>[data-slot=app-title]]:row-start-1',
    '[&>*:not([data-slot=app-title]):not([data-slot=app-action])]:col-span-full',
].join(' ')

function AppHeader({ className, align = 'end', ...props }: AppHeaderProps): ReactElement {
    return (
        <header
            data-slot="app-header"
            data-align={align}
            className={cn(
                'relative shrink-0 items-center gap-4',
                align === 'start' ? HEADER_START_CLASS : 'flex flex-wrap justify-between',
                className,
            )}
            {...props}
        />
    )
}

interface AppTitleProps extends ComponentProps<'h1'> {
    /** 悬停提示文案：标题单行截断时用完整文案补充，未传则不引入任何提示层 */
    tooltip?: string
    /** 提示框方位，省略时由底层按可用空间自动选择 */
    tooltipSide?: ComponentProps<typeof TooltipContent>['side']
}

async function copyTitleText(text: string): Promise<void> {
    // 双击会顺手选中一个词，先清掉选区，避免复制后标题仍带高亮
    window.getSelection()?.removeAllRanges()
    try {
        await navigator.clipboard.writeText(text)
        toastSuccess('已复制标题')
    } catch {
        toastFailure('复制标题失败')
    }
}

function AppTitle({ className, tooltip, tooltipSide, children, onDoubleClick, ...props }: AppTitleProps): ReactElement {
    /** 双击复制整条标题：截断后的标题选不全，事件对象在 await 后 currentTarget 会被置空，文本须先取出 */
    async function handleDoubleClick(event: MouseEvent<HTMLHeadingElement>): Promise<void> {
        const text = event.currentTarget.textContent?.trim() ?? ''
        onDoubleClick?.(event)
        if (text.length === 0) return
        await copyTitleText(text)
    }

    const title = (
        <h1
            data-slot="app-title"
            className={cn('min-w-0 flex-1 cursor-pointer truncate font-heading text-2xl select-none', className)}
            onDoubleClick={(event) => void handleDoubleClick(event)}
            {...props}
        >
            {children}
        </h1>
    )

    if (!tooltip) return title

    return (
        <Tooltip>
            <TooltipTrigger render={title} />
            <TooltipContent side={tooltipSide}>{tooltip}</TooltipContent>
        </Tooltip>
    )
}

function AppDescription({ className, ...props }: ComponentProps<'p'>): ReactElement {
    return <p data-slot="app-description" className={cn('w-full lead text-base', className)} {...props} />
}

function AppAction({ className, ...props }: ComponentProps<'div'>): ReactElement {
    return (
        <div
            data-slot="app-action"
            className={cn('flex shrink-0 flex-wrap items-center justify-end gap-2', className)}
            {...props}
        />
    )
}

function AppMenu({ className, ...props }: ComponentProps<'div'>): ReactElement {
    return <div data-slot="app-menu" className={cn('flex w-full flex-wrap items-center gap-2', className)} {...props} />
}

/** 页级内联提示条属性：直接复用通用 Alert 的消息与动作契约 */
type AppMessageProps = AlertProps

function AppMessage({ className, ...props }: AppMessageProps): ReactElement {
    return (
        <div data-slot="app-message" className="shrink-0">
            <Alert className={className} {...props} />
        </div>
    )
}

/**
 * 底栏遮罩联动：测量宿主滚动容器「是否溢出且未到底」，把结论写回 AppPage 的共享状态。
 * 关键约束：依赖里只放稳定的 setter —— 若把整个 Context 值放进来，遮罩每次开关都会重建监听。
 */
function useFooterMaskSync(isScrollable: boolean): void {
    const footerMask = use(FooterMaskContext)
    const setIsFooterMaskVisible = footerMask?.setIsVisible

    useEffect(() => {
        if (setIsFooterMaskVisible === undefined) return
        if (!isScrollable) {
            setIsFooterMaskVisible(false)
            return
        }
        const viewport = document.getElementById('app-scroll')
        if (viewport === null) return
        const update = (): void => {
            const { clientHeight, scrollHeight, scrollTop } = viewport
            const hasOverflow = scrollHeight - clientHeight > SCROLL_TOLERANCE
            const isAtBottom = scrollTop + clientHeight >= scrollHeight - SCROLL_TOLERANCE
            setIsFooterMaskVisible(hasOverflow && !isAtBottom)
        }
        update()
        viewport.addEventListener('scroll', update, { passive: true })
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
        if (observer !== null) {
            observer.observe(viewport)
            const contentShell = document.getElementById('app-content')
            if (contentShell !== null) observer.observe(contentShell)
        }
        return (): void => {
            viewport.removeEventListener('scroll', update)
            observer?.disconnect()
        }
    }, [isScrollable, setIsFooterMaskVisible])
}

interface AppContentProps extends ComponentProps<'div'> {
    /** 是否联动底栏遮罩：主体区传 true 时测量 #app-scroll 滚动状态，滚动本身仍由宿主承担 */
    isScrollable?: boolean
}

function AppContent({ className, isScrollable = false, children, ...props }: AppContentProps): ReactElement {
    useFooterMaskSync(isScrollable)

    return (
        <div data-slot="app-content" className={cn('flex min-h-0 flex-1 flex-col', className)} {...props}>
            {children}
        </div>
    )
}

function AppFooter({ className, children, ...props }: ComponentProps<'footer'>): ReactElement {
    const footerMask = use(FooterMaskContext)
    // 未套 AppPage（Context 缺位）时保持始终显示遮罩
    const isMaskVisible = footerMask === null || footerMask.isVisible

    return (
        <footer
            data-slot="app-footer"
            className={cn(
                'relative flex w-full shrink-0 items-center justify-end gap-2',
                isMaskVisible ? FOOTER_MASK_CLASS : null,
                className,
            )}
            {...props}
        >
            {children}
        </footer>
    )
}

export { AppAction, AppContent, AppDescription, AppFooter, AppHeader, AppMenu, AppMessage, AppPage, AppTitle }
export type { AppContentProps, AppHeaderAlign, AppHeaderProps, AppMessageProps, AppTitleProps }
