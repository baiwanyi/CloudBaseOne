/**
 * 移动端断点判断 Hook，基于 768px 媒体查询。
 * 复用约定：组件据此切换布局形态，不自行监听窗口尺寸。
 * 关键约束：卸载时移除媒体查询监听器，避免跨页面残留。
 */
'use client'

import { useEffect, useState } from 'react'

const MOBILE_BREAKPOINT = 768
const createMql = (): MediaQueryList =>
    window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)

export function useIsMobile(): boolean {
    const [isMobile, setIsMobile] = useState(() => createMql().matches)

    useEffect(() => {
        const mql = createMql()
        const onChange = (): void => setIsMobile(mql.matches)
        mql.addEventListener('change', onChange)
        return () => mql.removeEventListener('change', onChange)
    }, [])

    return isMobile
}
