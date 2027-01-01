/**
 * 登录页左侧三角形装饰背景：按容器实际尺寸生成等腰三角形拼贴图案并平铺填满。
 * 复用约定：几何与灰阶计算来自 utils/triangleBackground，尺寸监听由 hook/useElementSize 提供。
 * 关键约束：尺寸变化通过 useDeferredValue 延迟重建网格以避免阻塞；每行合并为两条 path 控制节点数量；memo 避免父级重渲染时的无谓比对；装饰层不拦截指针事件且对辅助技术隐藏。
 */
'use client'

import { memo, useDeferredValue, useMemo, type ReactElement } from 'react'
import { useElementSize } from '../hook/useElementSize'
import { buildTriangleBands } from '../utils/triangleBackground'

export const LoginTriangleBackground = memo(function LoginTriangleBackground(): ReactElement {
    const { ref, size } = useElementSize()
    const deferredSize = useDeferredValue(size)
    const bands = useMemo(
        () => buildTriangleBands(deferredSize.width, deferredSize.height),
        [deferredSize.width, deferredSize.height],
    )

    return (
        <div ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0">
            <svg className="size-full">
                {bands.map((band, index) => (
                    <path
                        key={index}
                        d={band.path}
                        fill={band.fill}
                        stroke={band.fill}
                        strokeWidth={1}
                        strokeLinejoin="round"
                    />
                ))}
            </svg>
        </div>
    )
})
