/**
 * 登录轮播单页：渲染「客户故事」分类文章的角标、标题、摘要、发布日期与详情入口。
 * 复用约定：直接接收公开文章白名单 PublicPostItem，详情入口指向对应文章编辑页。
 * 关键约束：不渲染正文 HTML；摘要为空时不输出空段落，发布日期缺失时不显示日期。
 */
'use client'

import { IconArrowUpRight } from '@tabler/icons-react'
import { Link } from 'react-router'
import type { PublicPostItem } from '@packages/contracts'
import type { ReactElement } from 'react'

interface LoginCarouselSlideProps {
    item: PublicPostItem
}

export function LoginCarouselSlide({ item }: LoginCarouselSlideProps): ReactElement {
    return (
        <div className="flex h-full flex-col justify-center px-8 py-12 lg:px-10">
            <div className="mx-auto flex w-full max-w-lg flex-col">
                <span className="w-fit rounded bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-600">客户故事</span>
                <h2 className="mt-8 text-3xl font-semibold leading-snug tracking-tight text-foreground">
                    {item.title}
                </h2>
                {item.excerpt.length > 0 && (
                    <p className="mt-4 text-base leading-relaxed text-muted-foreground">{item.excerpt}</p>
                )}
                <div className="mt-6 flex items-center justify-between gap-4">
                    <span className="truncate text-sm text-muted-foreground">
                        {item.publishedAt === null ? '' : item.publishedAt.slice(0, 10)}
                    </span>
                    <Link
                        to={`/post/${encodeURIComponent(item.publicId)}?postType=post`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border px-3 py-1.5 text-sm text-foreground hover:bg-muted"
                    >
                        <span>查看案例</span>
                        <IconArrowUpRight className="size-4" />
                    </Link>
                </div>
            </div>
        </div>
    )
}
