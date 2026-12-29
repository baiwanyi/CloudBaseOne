/**
 * 登录轮播单页：渲染客户故事的角标、标题、描述、配图、作者与跳转按钮。
 * 复用约定：仅展示公开端点下发的白名单字段，站内链接用 react-router Link，外链用原生 a。
 * 关键约束：拒绝非 http/https 与非法站内路径；标题强调词以 React 节点渲染，不使用 HTML 注入。
 */
'use client'

import { IconArrowUpRight } from '@tabler/icons-react'
import { Link } from 'react-router'
import type { CarouselStoryItem } from '@packages/contracts'
import type { ReactElement, ReactNode } from 'react'

interface LoginCarouselSlideProps {
    item: CarouselStoryItem
}

const HTTP_URL_PATTERN = /^https?:\/\/\S+$/u
const INTERNAL_PATH_PATTERN = /^\/[^/]\S*$/u

function isSafeLink(url: string): boolean {
    return HTTP_URL_PATTERN.test(url) || INTERNAL_PATH_PATTERN.test(url)
}

function renderTitle(title: string, emphasis: string): ReactNode {
    if (emphasis.length === 0) return title
    const index = title.indexOf(emphasis)
    if (index < 0) return title
    return (
        <>
            {title.slice(0, index)}
            <span className="text-blue-600">{emphasis}</span>
            {title.slice(index + emphasis.length)}
        </>
    )
}

export function LoginCarouselSlide({ item }: LoginCarouselSlideProps): ReactElement {
    const isLinkSafe = isSafeLink(item.linkUrl)
    const linkContent = (
        <>
            <span>{item.linkLabel.length > 0 ? item.linkLabel : '查看案例'}</span>
            <IconArrowUpRight className="size-4" />
        </>
    )

    return (
        <div className="flex h-full flex-col justify-center px-8 py-12 lg:px-10">
            <div className="mx-auto flex w-full max-w-lg flex-col">
                {item.badge.length > 0 && (
                    <span className="w-fit rounded bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-600">
                        {item.badge}
                    </span>
                )}
                <h2 className="mt-8 text-3xl font-semibold leading-snug tracking-tight text-foreground">
                    {renderTitle(item.title, item.emphasisText)}
                </h2>
                {item.description.length > 0 && (
                    <p className="mt-4 text-base leading-relaxed text-muted-foreground">{item.description}</p>
                )}
                {item.imageUrl.length > 0 && (
                    <div className="mt-8 overflow-hidden rounded-xl border bg-muted/30">
                        <img
                            src={item.imageUrl}
                            alt={item.title}
                            className="aspect-[16/10] w-full object-cover"
                            loading="lazy"
                        />
                    </div>
                )}
                <div className="mt-6 flex items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-2">
                        {item.authorAvatarUrl.length > 0 && (
                            <img
                                src={item.authorAvatarUrl}
                                alt=""
                                className="size-7 shrink-0 rounded-full object-cover"
                                loading="lazy"
                            />
                        )}
                        <span className="truncate text-sm text-muted-foreground">{item.authorName}</span>
                    </div>
                    {isLinkSafe && (HTTP_URL_PATTERN.test(item.linkUrl)
                        ? (
                            <a
                                href={item.linkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex shrink-0 items-center gap-1 rounded-md border px-3 py-1.5 text-sm text-foreground hover:bg-muted"
                            >
                                {linkContent}
                            </a>
                        )
                        : (
                            <Link
                                to={item.linkUrl}
                                className="inline-flex shrink-0 items-center gap-1 rounded-md border px-3 py-1.5 text-sm text-foreground hover:bg-muted"
                            >
                                {linkContent}
                            </Link>
                        ))}
                </div>
            </div>
        </div>
    )
}
