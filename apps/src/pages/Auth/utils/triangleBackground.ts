/**
 * 登录页三角形背景的几何与灰阶计算：按等腰三角形网格平铺生成面片，并按行把同色三角形合并为路径。
 * 复用约定：纯函数无 React 依赖，由 LoginTriangleBackground 调用，宽高由调用方以 px 传入。
 * 关键约束：底边长度、行高固定为模块常量，网格共边密铺且相邻行错开半个底边；每行仅输出朝上、朝下两条 path。
 */

type ToneColor = readonly [number, number, number]

export interface BackgroundSize {
    readonly width: number
    readonly height: number
}

export interface TriangleBand {
    readonly path: string
    readonly fill: string
}

export const EMPTY_SIZE: BackgroundSize = { width: 0, height: 0 }

// 等腰三角形底边长（px），决定横向平铺周期
const TRIANGLE_SIDE = 80
// 半个底边长（px），用于计算底边端点偏移以及相邻行的水平错位
const HALF_TRIANGLE_SIDE = TRIANGLE_SIDE / 2
// 等腰三角形的高（px）为底边的 0.75 倍，决定行高与纵向平铺周期
const TRIANGLE_HEIGHT = TRIANGLE_SIDE * 0.75

const TONE_ANCHORS: readonly ToneColor[] = [
    [240, 240, 241],
    [235, 235, 236],
    [228, 228, 229],
    [217, 217, 218],
    [204, 204, 205],
    [195, 195, 196],
    [188, 188, 189],
]

function mixChannel(start: number, end: number, ratio: number): number {
    return Math.round(start + (end - start) * ratio)
}

// 两个共边的等腰三角形拼成一个菱形，菱形上半（朝下三角）取本行灰阶，下半（朝上三角）取下一档灰阶
function resolveTone(rowIndex: number, rowCount: number): string {
    const position = (rowIndex / rowCount) * (TONE_ANCHORS.length - 1)
    const segment = Math.min(TONE_ANCHORS.length - 2, Math.floor(position))
    const ratio = position - segment
    const start = TONE_ANCHORS[segment]
    const end = TONE_ANCHORS[segment + 1]
    return `rgb(${mixChannel(start[0], end[0], ratio)}, ${mixChannel(start[1], end[1], ratio)}, ${mixChannel(start[2], end[2], ratio)})`
}

function formatVertex(x: number, y: number): string {
    return `${x.toFixed(2)},${y.toFixed(2)}`
}

export function buildTriangleBands(width: number, height: number): readonly TriangleBand[] {
    if (width <= 0 || height <= 0) return []
    const rowCount = Math.ceil(height / TRIANGLE_HEIGHT)
    const columnCount = Math.ceil(width / TRIANGLE_SIDE) + 1
    const bands: TriangleBand[] = []
    for (let row = 0; row < rowCount; row += 1) {
        const rowTop = row * TRIANGLE_HEIGHT
        const rowBottom = rowTop + TRIANGLE_HEIGHT
        const phase = row % 2 === 0 ? 0 : HALF_TRIANGLE_SIDE
        const upwardSegments: string[] = []
        const downwardSegments: string[] = []
        for (let column = -1; column <= columnCount; column += 1) {
            const center = phase + column * TRIANGLE_SIDE
            upwardSegments.push(
                `M${formatVertex(center, rowTop)}L${formatVertex(center - HALF_TRIANGLE_SIDE, rowBottom)}L${formatVertex(center + HALF_TRIANGLE_SIDE, rowBottom)}Z`,
            )
            downwardSegments.push(
                `M${formatVertex(center, rowTop)}L${formatVertex(center + TRIANGLE_SIDE, rowTop)}L${formatVertex(center + HALF_TRIANGLE_SIDE, rowBottom)}Z`,
            )
        }
        bands.push(
            { path: upwardSegments.join(''), fill: resolveTone(row + 1, rowCount) },
            { path: downwardSegments.join(''), fill: resolveTone(row, rowCount) },
        )
    }
    return bands
}
