/**
 * 内容筛选菜单：按标题关键词搜索并按分类筛选，供内容列表页 AppMenu 使用。
 * 复用约定：搜索框取 @components/ui/input-group，分类下拉取 @packages/components/OptionSelect，文案经 useTranslation 注入；
 * 容器复用 @apps/layouts/AppPage 的 AppMenu。
 * 关键约束：本组件不持有筛选状态，值由调用方注入；分类下拉空值表示全部分类，选择后转换为数字 id 或 null 回传。
 */
'use client'

import { IconSearch } from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import { AppMenu } from '@apps/layouts/AppPage'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@components/ui/input-group'
import { OptionSelect, type OptionSelectOption } from '@packages/components/OptionSelect'
import type { ReactElement } from 'react'

export interface ContentFilterMenuProps {
    readonly keyword: string
    readonly categoryId: number | null
    readonly categoryOptions: readonly OptionSelectOption<string>[]
    readonly onKeywordChange: (keyword: string) => void
    readonly onCategoryChange: (categoryId: number | null) => void
}

export function ContentFilterMenu({
    keyword,
    categoryId,
    categoryOptions,
    onKeywordChange,
    onCategoryChange,
}: ContentFilterMenuProps): ReactElement {
    const { t } = useTranslation()

    return (
        <AppMenu>
            <InputGroup className="w-64 max-w-full">
                <InputGroupAddon align="inline-start">
                    <IconSearch />
                </InputGroupAddon>
                <InputGroupInput
                    aria-label={t('content.filter.titleSearch')}
                    maxLength={100}
                    placeholder={t('content.filter.titleSearch')}
                    value={keyword}
                    onChange={(event) => onKeywordChange(event.target.value)}
                />
            </InputGroup>
            <OptionSelect
                size="sm"
                className="w-40"
                label={t('content.filter.category')}
                value={categoryId === null ? '' : String(categoryId)}
                options={categoryOptions}
                onChange={(next) => onCategoryChange(next === '' ? null : Number(next))}
            />
        </AppMenu>
    )
}
