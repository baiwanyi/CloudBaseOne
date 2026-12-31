/**
 * 通用数据表格：按列配置渲染表头与数据行，统一加载、错误、空态与分页展示。
 * 复用约定：容器与表格取 @components/ui/card、@components/ui/table，加载指示取 @components/ui/spinner，
 * 分页复用 @packages/blocks/Pagination，大列表虚拟滚动取 @tanstack/react-virtual，样式合并用 cn；
 * 列值支持字段名、取值函数与自定义 render；卡片头部由 DataTableTitle / DataTableDescription /
 * DataTableAction 子组件组装 CardHeader，三者均未设定时不渲染 CardHeader。
 * 关键约束：调用方须保证 data 为数组且 rowKey 可唯一标识行；sticky 列配合表格横向滚动生效；
 * 虚拟滚动仅在 virtualized、maxHeight 与数据量超过阈值同时满足时启用；组件不代发请求，三态互斥。
 */
'use client'

import { useVirtualizer } from '@tanstack/react-virtual'
import { cn } from 'cn'
import { Children, isValidElement, useEffect, useRef, useState } from 'react'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@components/ui/card'
import { Spinner } from '@components/ui/spinner'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Pagination } from '@packages/blocks/Pagination'
import type { ComponentProps, ReactElement, ReactNode } from 'react'

// 虚拟滚动激活阈值：数据行数超过此值时启用虚拟滚动
const VIRTUAL_THRESHOLD = 100

export interface Column<T extends object> {
    key: string
    header: ReactNode
    className?: string
    /** 列宽（数字 px 或 CSS 宽度字符串） */
    width?: number | string
    /** 数据字段名或取值函数，与 render 二选一 */
    dataIndex?: keyof T | string | ((record: T, index: number) => string | number)
    render?: (record: T, index: number) => ReactNode
    /** 内容超长省略显示 */
    ellipsis?: boolean
    sticky?: 'start' | 'end'
}

export interface DataTableProps<T extends object> {
    children?: ReactNode
    /** 卡片尺寸，透传至 Card 的 size */
    size?: ComponentProps<typeof Card>['size']
    /** 卡片附加类名，与内置类名合并 */
    className?: string
    /** 行附加类名，用于承载悬停命名组等行级交互 */
    rowClassName?: (record: T, index: number) => string | undefined
    captionText?: string
    columns: Column<T>[]
    data: readonly T[]
    isLoading?: boolean
    isError?: boolean
    errorMessage?: string
    emptyText?: string
    rowKey?: string | ((record: T, index: number) => string | number)
    page?: number
    totalPages?: number
    onPageChange?: (page: number) => void
    /** 固定表格体高度（如 '400px'），超出后垂直滚动 */
    maxHeight?: string
    /**
     * 启用虚拟滚动（仅当 data.length > 100 且 maxHeight 设置时生效）
     * 开启后仅渲染视口内可见的行，大幅减少 DOM 节点，提升大列表性能
     */
    virtualized?: boolean
}

/** 生成 sticky 列的 Tailwind 类名，背景沿用表头与数据行默认样式，表头与数据行复用 */
function stickyCellClass<T extends object>(col: Column<T>): string {
    const classes: string[] = []
    if (col.sticky === 'end') {
        classes.push('sticky end-0 z-10 bg-card')
    }
    if (col.sticky === 'start') {
        classes.push('sticky start-0 z-10 bg-card ')
    }
    return classes.join(' ')
}

/** 按列配置读取单元格内容，未配置 render 与 dataIndex 时取 key 字段 */
function getCellValue<T extends object>(record: T, index: number, col: Column<T>): ReactNode {
    if (col.render) return col.render(record, index)
    if (typeof col.dataIndex === 'function') {
        const computed = col.dataIndex(record, index)
        return computed != null ? String(computed) : '-'
    }
    const field = col.dataIndex != null ? String(col.dataIndex) : col.key
    const value: unknown = Reflect.get(record, field)
    return value != null ? String(value) : '-'
}

/** 卡片头部标题插槽：渲染为 CardTitle，须作为 DataTable 的直接子元素使用 */
export function DataTableTitle(props: ComponentProps<typeof CardTitle>): ReactElement {
    return <CardTitle {...props} />
}

/** 卡片头部说明插槽：渲染为 CardDescription，须作为 DataTable 的直接子元素使用 */
export function DataTableDescription(props: ComponentProps<typeof CardDescription>): ReactElement {
    return <CardDescription {...props} />
}

/** 卡片头部操作插槽：渲染为 CardAction，须作为 DataTable 的直接子元素使用 */
export function DataTableAction(props: ComponentProps<typeof CardAction>): ReactElement {
    return <CardAction {...props} />
}

/** 判断子节点是否为声明式头部插槽三件套之一，用于决定是否渲染 CardHeader */
function isDataTableHeaderSlot(node: ReactNode): boolean {
    return (
        isValidElement(node) &&
        (node.type === DataTableTitle || node.type === DataTableDescription || node.type === DataTableAction)
    )
}

export function DataTable<T extends object>({
    children,
    size,
    className,
    captionText,
    columns,
    data,
    isLoading = false,
    isError = false,
    errorMessage,
    emptyText = '暂无数据',
    rowKey = 'id',
    page,
    totalPages,
    onPageChange,
    maxHeight,
    virtualized = false,
    rowClassName,
}: DataTableProps<T>): ReactElement {
    const scrollRef = useRef<HTMLDivElement>(null)
    const tableRef = useRef<HTMLDivElement>(null)
    const [stickyWidths, setStickyWidths] = useState<{ start: number | null; end: number | null }>({
        start: null,
        end: null,
    })

    const hasHeaderSlot = Children.toArray(children).some(isDataTableHeaderSlot)

    const shouldVirtualize =
        virtualized && maxHeight != null && data.length > VIRTUAL_THRESHOLD && !isLoading && !isError

    const virtualizer = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
        count: shouldVirtualize ? data.length : 0,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => 48,
        overscan: 15,
        enabled: shouldVirtualize,
    })

    // 测量左右固定列宽度，使整列阴影与实际列边界对齐
    useEffect(() => {
        const container = tableRef.current
        if (container === null) return
        const measure = (): void => {
            const nextStart = container.querySelector<HTMLElement>('[data-sticky-start]')?.getBoundingClientRect().width ?? null
            const nextEnd = container.querySelector<HTMLElement>('[data-sticky-end]')?.getBoundingClientRect().width ?? null
            setStickyWidths((prev) =>
                prev.start === nextStart && prev.end === nextEnd ? prev : { start: nextStart, end: nextEnd },
            )
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(container)
        return () => observer.disconnect()
    }, [columns])

    const getRowKey = (record: T, idx: number): string => {
        if (typeof rowKey === 'function') return String(rowKey(record, idx))
        const value: unknown = Reflect.get(record, rowKey)
        return String(value ?? idx)
    }

    const renderHeader = (): ReactElement => (
        <TableRow>
            {columns.map((col) => (
                <TableHead
                    key={col.key}
                    data-sticky-start={col.sticky === 'start' ? '' : undefined}
                    data-sticky-end={col.sticky === 'end' ? '' : undefined}
                    style={col.width != null ? { width: col.width } : undefined}
                    className={cn(
                        'px-5 py-2.5 bg-card text-base font-light',
                        stickyCellClass(col),
                        col.className,
                    )}
                >
                    {col.header}
                </TableHead>
            ))}
        </TableRow>
    )

    const renderStatusRow = (content: ReactNode, className: string): ReactElement => (
        <TableRow>
            <TableCell colSpan={columns.length} className={cn('py-12 text-center', className)}>
                {content}
            </TableCell>
        </TableRow>
    )

    const renderCell = (record: T, idx: number, col: Column<T>): ReactElement => (
        <TableCell
            key={col.key}
            style={col.width != null ? { width: col.width } : undefined}
            className={cn('px-5', col.ellipsis && 'max-w-0 truncate', stickyCellClass(col), col.className)}
        >
            {getCellValue(record, idx, col)}
        </TableCell>
    )

    const renderDataRow = (record: T, idx: number): ReactElement => (
        <TableRow key={getRowKey(record, idx)} className={rowClassName?.(record, idx)}>
            {columns.map((col) => renderCell(record, idx, col))}
        </TableRow>
    )

    const renderVirtualRows = (): ReactElement[] => {
        // 只调用一次 getVirtualItems，避免 map 内重复计算；
        // 基准偏移先做空值兜底再参与减法，规避 undefined 参与运算产生 NaN
        const virtualItems = virtualizer.getVirtualItems()
        const baseStart = virtualItems[0]?.start ?? 0
        return virtualItems.map((virtualRow) => {
            const idx = virtualRow.index
            const record = data[idx]
            return (
                <TableRow
                    key={getRowKey(record, idx)}
                    className={rowClassName?.(record, idx)}
                    ref={virtualizer.measureElement}
                    data-index={idx}
                    style={{
                        transform: `translateY(${virtualRow.start - baseStart}px)`,
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                    }}
                >
                    {columns.map((col) => renderCell(record, idx, col))}
                </TableRow>
            )
        })
    }

    const renderBody = (): ReactElement => {
        if (isLoading) {
            return renderStatusRow(
                <div className="flex items-center justify-center gap-2">
                    <Spinner className="size-4" />
                    <span>加载中…</span>
                </div>,
                'text-muted-foreground',
            )
        }
        if (isError) {
            return renderStatusRow(errorMessage?.trim() ? errorMessage : '加载失败，请稍后重试', 'text-destructive')
        }
        if (data.length === 0) {
            return renderStatusRow(emptyText, 'text-muted-foreground')
        }
        if (shouldVirtualize) {
            return (
                <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
                    {renderVirtualRows()}
                </div>
            )
        }
        return <>{data.map((record, idx) => renderDataRow(record, idx))}</>
    }

    const shouldShowPagination = page !== undefined && totalPages !== undefined && onPageChange !== undefined

    return (
        <Card size={size} className={className}>
            {hasHeaderSlot ? <CardHeader>{children}</CardHeader> : null}
            <CardContent>
                <div
                    ref={shouldVirtualize ? scrollRef : undefined}
                    className="overflow-auto"
                    style={maxHeight ? { maxHeight } : undefined}
                >
                    <div ref={tableRef} className="relative">
                        <Table className="rounded-xl">
                            {captionText && (
                                <TableCaption className="caption-top text-start px-4 py-3 text-base font-medium">
                                    {captionText}
                                </TableCaption>
                            )}
                            <TableHeader>{renderHeader()}</TableHeader>
                            <TableBody>{renderBody()}</TableBody>
                        </Table>
                        {stickyWidths.start !== null && (
                            <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 z-20 w-4 bg-linear-to-b from-transparent via-black/10 to-transparent mask-[linear-gradient(to_right,black,transparent)]"
                                style={{ left: stickyWidths.start }}
                            />
                        )}
                        {stickyWidths.end !== null && (
                            <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 z-20 w-4 bg-linear-to-b from-transparent via-black/10 to-transparent mask-[linear-gradient(to_left,black,transparent)]"
                                style={{ right: stickyWidths.end }}
                            />
                        )}
                    </div>
                </div>
            </CardContent>
            {shouldShowPagination && totalPages > 1 && (
                <CardFooter>
                    <Pagination
                        page={page}
                        totalPages={totalPages}
                        isDisabled={isLoading || isError}
                        onPageChange={onPageChange}
                    />
                </CardFooter>
            )}
        </Card>
    )
}
