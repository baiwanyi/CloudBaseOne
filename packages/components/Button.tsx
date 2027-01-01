/**
 * 通用按钮：在 @components/ui/button 之上补齐悬停提示、加载态与点击时序。
 * 复用约定：variant / size / render 透传底座 Button，图标与文案由调用方经 children 给出；
 * variant 额外支持 primary——配色沿用 default，尺寸与圆角按页面主操作放大为 rounded h-10 px-4；
 * 传 tooltip 时用 @components/ui/tooltip 的受控 Tooltip 包裹，指针进入或键盘聚焦即开，停留超时自动收起，避免遮挡相邻控件；
 * 关键约束：disabled 与指针处理器须显式解构后再声明，避免被 {...rest} 覆盖；
 * render 复用唯一元素，加载态只置 aria-busy 且保留 children 占位，不替换内容以免破坏渲染契约；
 * 加载态由本文件导出的 ButtonSpinner 占位并覆盖 Spinner，避免按钮随文本消失而塌缩、工具栏跟着重排。
 */
'use client'

import { cn } from 'cn'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button as ShadcnButton, buttonVariants } from '@components/ui/button'
import { Spinner } from '@components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@components/ui/tooltip'
import type { VariantProps } from 'class-variance-authority'
import type { ComponentProps, JSX, ReactNode } from 'react'

type ButtonComponentProps = ComponentProps<typeof ShadcnButton>
type ButtonPointerEvent = Parameters<NonNullable<ButtonComponentProps['onPointerEnter']>>[0]
type ButtonFocusEvent = Parameters<NonNullable<ButtonComponentProps['onFocus']>>[0]
type ButtonClickEvent = Parameters<NonNullable<ButtonComponentProps['onClick']>>[0]

/** 主按钮变体名：不属于底座的变体表，由本层映射到 default 后追加自定义类 */
type PrimaryButtonVariant = 'primary'

/** 按钮变体：底座自带取值 + 主按钮 */
type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>['variant']> | PrimaryButtonVariant

/** 主按钮的尺寸与圆角：排在 size 类之后，覆盖默认的 h-8 / px-2.5 / rounded-lg */
const PRIMARY_BUTTON_CLASS = 'rounded h-10 px-4 font-light'

/** 主按钮 + 图标：icon 补 w-10 与 h-10 凑成 40×40；icon-xs 压回 32×32，避免被 h-10 拉高 */
const PRIMARY_ICON_BUTTON_CLASS = 'w-10'
const PRIMARY_ICON_XS_BUTTON_CLASS = 'w-8 h-8'

/** 提示自动收起时长：够读完一句话，又不会长期悬在图标上方遮挡相邻控件 */
const TOOLTIP_AUTO_HIDE_MS = 3000

/**
 * 按钮加载占位内容：加载中用不可见文案占位，默认以 Spinner 绝对居中覆盖，也可改用调用方给的自定义图标。
 * 供 Button 自身的加载态与确认对话框等需要保留按钮宽度的场景复用。
 */
export interface ButtonSpinnerProps {
    /** 按钮文案，加载时作为占位保留按钮宽度 */
    label: ReactNode
    /** 是否处于加载态 */
    isLoading: boolean
    /** 自定义加载图标：给出时替代默认 Spinner，默认按普通内容排布 */
    icon?: ReactNode
    /** 加载图标是否绝对覆盖按钮内容区；省略时按 icon 是否给出推导 */
    overlay?: boolean
    /** 占位文案类名：省略时按 overlay 推导（覆盖用 invisible，内联用 contents invisible） */
    placeholderClassName?: string
}

/**
 * 按钮加载占位内容：加载中用不可见文案占位，默认以 Spinner 绝对居中覆盖，也可改用调用方给的自定义图标。
 * 关键约束：绝对覆盖要求调用方给按钮容器加 relative；占位文案不可见且不进无障碍树，读屏名称由 aria-label 提供；
 * 默认值按 icon 是否给出推导（无 icon 用覆盖层 + invisible，有 icon 用内联 + contents invisible），显式传入可覆盖；
 * Spinner 的 block + origin-center + transform-fill 是居中与旋转轴口径，缺一不可。
 */
export function ButtonSpinner({
    label,
    isLoading,
    icon,
    overlay,
    placeholderClassName,
}: ButtonSpinnerProps): JSX.Element {
    if (!isLoading) {
        return <>{label}</>
    }

    const isOverlay = overlay ?? icon === undefined
    const placeholderClass = placeholderClassName ?? (isOverlay ? 'invisible' : 'contents invisible')
    const placeholder = <span className={placeholderClass}>{label}</span>
    const indicator = icon ?? <Spinner className="block origin-center transform-fill" aria-hidden />

    if (!isOverlay) {
        return (
            <>
                {placeholder}
                {indicator}
            </>
        )
    }

    return (
        <>
            {placeholder}
            <span className="absolute inset-0 flex items-center justify-center">{indicator}</span>
        </>
    )
}

interface ButtonProps extends Omit<ComponentProps<typeof ShadcnButton>, 'variant'> {
    /** 变体：除底座自带取值外，另支持主按钮 primary */
    variant?: ButtonVariant | null
    /** 悬停 / 聚焦提示文案：传入后按钮由受控 Tooltip 包裹，未传则不引入任何提示层 */
    tooltip?: string
    /** 提示框方位，省略时由底座按可用空间自动选择 */
    tooltipSide?: ComponentProps<typeof TooltipContent>['side']
    isLoading?: boolean
    children?: ReactNode
}

function Button({
    className,
    variant,
    size,
    render,
    tooltip,
    tooltipSide,
    children,
    onClick,
    onFocus,
    onBlur,
    onPointerEnter,
    onPointerLeave,
    disabled = false,
    isLoading = false,
    ...rest
}: ButtonProps): JSX.Element {
    const [isTooltipOpen, setIsTooltipOpen] = useState(false)
    /** 自动收起的定时器：指针离开、点击与卸载都要清掉，避免对已关闭的提示重复 setState */
    const hideTimerRef = useRef<number | null>(null)

    const clearHideTimer = useCallback((): void => {
        if (hideTimerRef.current !== null) {
            window.clearTimeout(hideTimerRef.current)
            hideTimerRef.current = null
        }
    }, [])

    /** 打开提示并排定自动收起：指针停在按钮上不移动时，气泡也不会长期挡住相邻控件 */
    const showTooltip = useCallback((): void => {
        setIsTooltipOpen(true)
        clearHideTimer()
        hideTimerRef.current = window.setTimeout(() => {
            hideTimerRef.current = null
            setIsTooltipOpen(false)
        }, TOOLTIP_AUTO_HIDE_MS)
    }, [clearHideTimer])

    // 卸载时清掉定时器：组件已消失，回调再跑只会做一次无效的状态更新
    useEffect(() => {
        return (): void => {
            clearHideTimer()
        }
    }, [clearHideTimer])

    // primary 不在底座变体表里：映射成 default 取配色，再补主按钮的尺寸与圆角
    const isPrimary = variant === 'primary'
    // 图标尺寸下 h-10 会把按钮拉高：icon 补宽度凑 40×40，icon-xs 直接收成 32×32
    const isPrimaryIcon = isPrimary && size === 'icon'
    const isPrimaryIconXs = isPrimary && size === 'icon-xs'
    const resolvedVariant = isPrimary ? 'default' : variant

    // 悬停与键盘聚焦都算「指向按钮」：触摸设备没有 hover，键盘用户也应有提示
    function handlePointerEnter(event: ButtonPointerEvent): void {
        if (tooltip) {
            showTooltip()
        }
        onPointerEnter?.(event)
    }

    function handlePointerLeave(event: ButtonPointerEvent): void {
        clearHideTimer()
        setIsTooltipOpen(false)
        onPointerLeave?.(event)
    }

    function handleFocus(event: ButtonFocusEvent): void {
        if (tooltip) {
            showTooltip()
        }
        onFocus?.(event)
    }

    function handleBlur(event: ButtonFocusEvent): void {
        clearHideTimer()
        setIsTooltipOpen(false)
        onBlur?.(event)
    }

    const handleClick = useCallback(
        (event: ButtonClickEvent): void => {
            // 加载态直接丢弃点击：render 等无法靠 disabled 兜住的场景同样能防重复提交
            if (isLoading) {
                return
            }
            clearHideTimer()
            setIsTooltipOpen(false)
            onClick?.(event)
        },
        [clearHideTimer, isLoading, onClick],
    )

    // 加载态复用 ButtonSpinner：原 children 以 contents invisible 占位、Spinner 绝对居中覆盖，
    // 避免按钮随文案消失而塌缩；render 由底座渲染唯一元素，替换 children 会破坏该契约，故只在普通按钮下启用
    const content =
        isLoading && render === undefined ? (
            <ButtonSpinner label={children} isLoading placeholderClassName="contents invisible" />
        ) : (
            children
        )

    const button = (
        <ShadcnButton
            {...rest}
            variant={resolvedVariant}
            size={size}
            render={render}
            className={cn(
                'relative',
                isPrimary && PRIMARY_BUTTON_CLASS,
                isPrimaryIcon && PRIMARY_ICON_BUTTON_CLASS,
                isPrimaryIconXs && PRIMARY_ICON_XS_BUTTON_CLASS,
                className,
            )}
            onClick={handleClick}
            onFocus={handleFocus}
            onBlur={handleBlur}
            onPointerEnter={handlePointerEnter}
            onPointerLeave={handlePointerLeave}
            disabled={isLoading || disabled}
            aria-busy={isLoading || undefined}
        >
            {content}
        </ShadcnButton>
    )

    if (tooltip) {
        return (
            <Tooltip open={isTooltipOpen} onOpenChange={setIsTooltipOpen}>
                <TooltipTrigger render={button} />
                <TooltipContent side={tooltipSide}>{tooltip}</TooltipContent>
            </Tooltip>
        )
    }

    return button
}

export { Button, type ButtonProps }
