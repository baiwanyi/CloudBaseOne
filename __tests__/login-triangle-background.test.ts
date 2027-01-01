/**
 * 登录页三角形背景纯计算测试：覆盖非法尺寸、按行合并路径条数与首尾行灰阶锚点。
 * 复用约定：只测 triangleBackground 的纯函数，不挂载 React 与 DOM。
 * 关键约束：底边 80、行高 60 固定；行相位隔行错开 40；每行输出朝上、朝下两条 path；首行朝下取顶部锚点，末行朝上取底部锚点。
 */
import { describe, expect, it } from 'vitest'
import { buildTriangleBands } from '../apps/src/pages/Auth/utils/triangleBackground'

describe('buildTriangleBands', () => {
    it('宽或高非正时返回空数组', () => {
        expect(buildTriangleBands(0, 400)).toEqual([])
        expect(buildTriangleBands(400, 0)).toEqual([])
        expect(buildTriangleBands(-10, 400)).toEqual([])
    })

    it('400×400 生成 7 行共 14 条 path，每行仅两条', () => {
        const bands = buildTriangleBands(400, 400)
        expect(bands).toHaveLength(14)
        expect(bands[0]?.path.startsWith('M-80.00,0.00L-120.00,60.00L-40.00,60.00Z')).toBe(true)
    })

    it('首行朝下三角取顶部锚点，末行朝上三角取底部锚点', () => {
        const bands = buildTriangleBands(400, 400)
        expect(bands[1]?.fill).toBe('rgb(240, 240, 241)')
        expect(bands[bands.length - 2]?.fill).toBe('rgb(188, 188, 189)')
    })
})
