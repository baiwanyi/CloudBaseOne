/**
 * 登录页右侧轮播面板：自动播放客户故事并支持圆点、键盘与悬停暂停。
 * 复用约定：基于项目 Carousel（Embla）实现，数据由 useLoginCarouselQuery 获取并经 props 注入。
 * 关键约束：仅在桌面宽屏展示；单条数据不启动自动播放与指示器，鼠标悬停暂停避免阅读中断。
 */
'use client'

import { cn } from 'cn'
import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from '@components/ui/carousel'
import type { CarouselPostItem } from '@packages/contracts'
import { LoginCarouselSlide } from '../block/LoginCarouselSlide'

interface LoginCarouselPanelProps {
    items: readonly CarouselPostItem[]
}

const AUTO_PLAY_INTERVAL_MS = 5000

export function LoginCarouselPanel({ items }: LoginCarouselPanelProps): ReactElement {
    const { t } = useTranslation()
    const [api, setApi] = useState<CarouselApi>()
    const [selectedIndex, setSelectedIndex] = useState(0)
    const [isPaused, setIsPaused] = useState(false)

    const handleSetApi = useCallback((next: CarouselApi): void => {
        setApi(next)
    }, [])

    useEffect(() => {
        if (api === undefined) return
        const onSelect = (): void => setSelectedIndex(api.selectedScrollSnap())
        onSelect()
        api.on('select', onSelect)
        api.on('reInit', onSelect)
        return () => {
            api.off('select', onSelect)
            api.off('reInit', onSelect)
        }
    }, [api])

    useEffect(() => {
        if (api === undefined || isPaused || items.length <= 1) return
        const timer = setInterval(() => api.scrollNext(), AUTO_PLAY_INTERVAL_MS)
        return () => clearInterval(timer)
    }, [api, isPaused, items.length])

    const handleMouseEnter = useCallback((): void => setIsPaused(true), [])
    const handleMouseLeave = useCallback((): void => setIsPaused(false), [])

    return (
        <section
            className="hidden w-2/5 flex-col justify-between border-l bg-white lg:flex"
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
        >
            <span className="w-fit rounded bg-primary/10 m-6 px-2.5 py-1 text-xs font-medium text-primary lg:left-10">
                {t('auth.carousel.customerStories')}
            </span>
            <Carousel opts={{ loop: true }} setApi={handleSetApi} className="w-full">
                <CarouselContent className="ml-0">
                    {items.map((item) => (
                        <CarouselItem key={item.id} className="pl-0">
                            <LoginCarouselSlide item={item} />
                        </CarouselItem>
                    ))}
                </CarouselContent>
            </Carousel>
            {items.length > 1 && (
                <div
                    className="my-6 flex justify-center gap-2"
                    role="tablist"
                    aria-label={t('auth.carousel.carouselLabel')}
                >
                    {items.map((item, index) => (
                        <button
                            key={item.id}
                            type="button"
                            role="tab"
                            aria-selected={selectedIndex === index}
                            aria-label={t('auth.carousel.slideLabel', { index: index + 1 })}
                            onClick={() => api?.scrollTo(index)}
                            className={cn(
                                'size-2 rounded-full transition-all',
                                selectedIndex === index
                                    ? 'bg-primary w-5'
                                    : 'bg-muted-foreground/30 hover:bg-muted-foreground/60',
                            )}
                        />
                    ))}
                </div>
            )}
        </section>
    )
}
