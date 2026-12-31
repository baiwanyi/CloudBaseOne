/**
 * 宽屏断点 Hook：以 Tailwind xl（1280px）为准判断当前视口是否展示桌面固定侧栏。
 * 复用约定：设置侧栏据此在固定 aside 与右侧 Sheet 之间二选一挂载，避免同一面板产生重复表单 id。
 * 关键约束：经 useSyncExternalStore 订阅媒体查询，跨断点立即切换且不在 effect 中写状态。
 */
'use client'

import { useSyncExternalStore } from 'react'

const WIDE_VIEWPORT_QUERY = '(min-width: 1280px)'

let mediaQueryList: MediaQueryList | null = null

/** 惰性复用同一个 MediaQueryList：每次读取快照都新建对象会浪费且无法共享变更订阅 */
const getMediaQueryList = (): MediaQueryList => {
    if (mediaQueryList === null) {
        mediaQueryList = window.matchMedia(WIDE_VIEWPORT_QUERY)
    }
    return mediaQueryList
}

const subscribe = (onChange: () => void): (() => void) => {
    const list = getMediaQueryList()
    list.addEventListener('change', onChange)
    return (): void => {
        list.removeEventListener('change', onChange)
    }
}

const getSnapshot = (): boolean => getMediaQueryList().matches

const getServerSnapshot = (): boolean => false

export const useIsWideViewport = (): boolean => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
