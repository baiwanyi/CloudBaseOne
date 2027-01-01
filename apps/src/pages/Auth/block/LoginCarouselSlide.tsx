/**
 * 登录轮播单页：渲染「客户故事」角标、封面、标题、摘要与详情入口。
 * 复用约定：直接接收公开轮播项 CarouselPostItem，详情入口指向对应文章编辑页。
 * 关键约束：不渲染正文 HTML；未设置封面或摘要为空时不输出对应节点，日期不作为展示信息。
 */
'use client'

import { IconArrowUpRight } from '@tabler/icons-react'
import { Link } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { buildPostEditorPath } from '@apps/utils'
import type { CarouselPostItem } from '@packages/contracts'
import type { ReactElement } from 'react'

interface LoginCarouselSlideProps {
    item: CarouselPostItem
}

export function LoginCarouselSlide({ item }: LoginCarouselSlideProps): ReactElement {
    const { t } = useTranslation()
    return (
        <div className="relative flex h-full min-h-104 flex-col px-8 py-8 lg:px-10">
            <div className="flex flex-1 flex-col justify-center py-6">
                <div className="mx-auto flex w-full max-w-lg flex-col">
                    {Boolean(item.thumbnail) && (
                        <img src={item.thumbnail} className="mb-6 h-40 w-full rounded-lg object-cover" />
                    )}
                    <h2 className="text-3xl font-semibold leading-snug tracking-tight text-foreground">{item.title}</h2>
                    {Boolean(item.excerpt) && (
                        <p className="mt-4 text-base leading-relaxed text-muted-foreground">{item.excerpt}</p>
                    )}
                </div>
            </div>
            <Link
                to={buildPostEditorPath(item.publicId, 'post')}
                className="inline-flex w-fit shrink-0 items-center gap-1 rounded-md border px-3 py-1.5 text-sm text-foreground hover:bg-muted"
            >
                <span>{t('auth.carousel.viewCase')}</span>
                <IconArrowUpRight className="size-4" />
            </Link>
        </div>
    )
}
