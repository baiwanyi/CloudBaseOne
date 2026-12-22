/**
 * 主题偏好解析单测：覆盖 light/dark 直取、system 回退与非法值降级。
 * 复用约定：只测纯函数 resolveTheme，不依赖 DOM 与 Provider 挂载。
 * 关键约束：对外解析结果必须是 light/dark 二元值，避免 system 或脏值泄漏到业务层。
 */
import { describe, expect, it } from 'vitest'
import { resolveTheme } from '../apps/src/layouts/theme-context'

describe('resolveTheme', () => {
    it('light 偏好直接返回 light', () => {
        expect(resolveTheme('light', 'dark')).toBe('light')
    })

    it('dark 偏好直接返回 dark', () => {
        expect(resolveTheme('dark', 'light')).toBe('dark')
    })

    it('system 偏好回退系统主题 dark', () => {
        expect(resolveTheme('system', 'dark')).toBe('dark')
    })

    it('system 偏好回退系统主题 light', () => {
        expect(resolveTheme('system', 'light')).toBe('light')
    })

    it('空值回退系统主题', () => {
        expect(resolveTheme(null, 'dark')).toBe('dark')
    })

    it('非法值回退系统主题', () => {
        expect(resolveTheme('invalid', 'light')).toBe('light')
    })
})
