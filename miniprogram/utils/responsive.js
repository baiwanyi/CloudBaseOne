/**
 * 响应式断点与设备类判定：在 Page.onResize 中防抖计算，并通过 16px 滞回抑制宽度抖动。
 * 复用约定：状态写入 getApp().globalData.responsive 并经 behaviors/store 发布，断点切换不清空业务草稿。
 * 关键约束：断点对齐 768/992/1200/1920px，缓存键不含视口尺寸；150ms 防抖避免频繁重排。
 */
import { setStoreValue } from '../behaviors/store'

export const BREAKPOINTS = [
    { name: 'xs', min: 0 },
    { name: 'sm', min: 768 },
    { name: 'md', min: 992 },
    { name: 'lg', min: 1200 },
    { name: 'xl', min: 1920 },
]

const HYSTERESIS = 16
const DEBOUNCE_MS = 150

function indexOfBreakpoint(name) {
    return Math.max(0, BREAKPOINTS.findIndex((item) => item.name === name))
}

export function computeResponsive(windowWidth, windowHeight, currentBreakpoint) {
    let index = 0
    for (let i = BREAKPOINTS.length - 1; i >= 0; i--) {
        if (windowWidth >= BREAKPOINTS[i].min) {
            index = i
            break
        }
    }
    if (currentBreakpoint) {
        const currentIndex = indexOfBreakpoint(currentBreakpoint)
        const boundary = BREAKPOINTS[Math.max(index, currentIndex)].min
        if (index !== currentIndex && Math.abs(windowWidth - boundary) <= HYSTERESIS) index = currentIndex
    }
    const breakpoint = BREAKPOINTS[index].name
    const deviceClass = breakpoint === 'xs' ? 'phone' : breakpoint === 'lg' || breakpoint === 'xl' ? 'pc' : 'tablet'
    return {
        breakpoint,
        orientation: windowWidth >= windowHeight ? 'landscape' : 'portrait',
        deviceClass,
        windowWidth,
        windowHeight,
    }
}

export function handleResponsiveResize(page, event, onUpdate) {
    if (page._responsiveTimer) clearTimeout(page._responsiveTimer)
    const windowInfo = event?.size || (typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync())
    const current = getApp().globalData.responsive?.breakpoint
    page._responsiveTimer = setTimeout(() => {
        const state = computeResponsive(windowInfo.windowWidth, windowInfo.windowHeight, current)
        setStoreValue('responsive', state)
        if (typeof onUpdate === 'function') onUpdate(state)
    }, DEBOUNCE_MS)
}
