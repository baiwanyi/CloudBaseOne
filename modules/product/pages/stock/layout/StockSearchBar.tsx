/**
 * 库存查询栏：提供 SKU ID 或商品编码输入与查询按钮。
 * 复用约定：输入值、输入回调与查询回调由 StockPage 注入，不直接请求数据。
 * 关键约束：输入框回车触发查询；查询进行中禁用按钮，避免重复请求。
 */
'use client'

import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import type { ReactElement } from 'react'

export interface StockSearchBarProps {
    value: string
    isLoading: boolean
    onChange: (value: string) => void
    onSearch: () => void
}

export const StockSearchBar = ({ value, isLoading, onChange, onSearch }: StockSearchBarProps): ReactElement => (
    <div className="flex max-w-md items-center gap-2">
        <Input
            placeholder="输入 SKU ID 或商品编码查询"
            value={value}
            disabled={isLoading}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
                if (event.key === 'Enter') onSearch()
            }}
        />
        <Button disabled={isLoading || value.trim().length === 0} onClick={onSearch}>
            查询
        </Button>
    </div>
)
