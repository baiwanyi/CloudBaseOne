/**
 * 展示格式化工具测试：覆盖相对时间分档边界、未来时间、非法输入与日期回落。
 * 复用约定：固定系统时间断言各时间档文本，不依赖真实当前时间。
 * 关键约束：10 秒内为刚刚、60 秒内按秒、整小时/整天边界向上归入较大单位。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatRelativeTime } from '@packages/shared-utils/format'

const NOW = new Date('2026-12-31T12:00:00.000Z')

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
})

afterEach(() => {
    vi.useRealTimers()
})

describe('formatRelativeTime', () => {
    it('10 秒内与未来时间显示刚刚', () => {
        expect(formatRelativeTime(new Date(NOW.getTime() - 9_999).toISOString())).toBe('刚刚')
        expect(formatRelativeTime(NOW.toISOString())).toBe('刚刚')
        expect(formatRelativeTime(new Date(NOW.getTime() + 60_000).toISOString())).toBe('刚刚')
    })

    it('60 秒内按秒显示', () => {
        expect(formatRelativeTime(new Date(NOW.getTime() - 10_000).toISOString())).toBe('10秒前')
        expect(formatRelativeTime(new Date(NOW.getTime() - 59_999).toISOString())).toBe('59秒前')
    })

    it('按分钟与小时分档', () => {
        expect(formatRelativeTime(new Date(NOW.getTime() - 60_000).toISOString())).toBe('1分钟前')
        expect(formatRelativeTime(new Date(NOW.getTime() - 3_599_000).toISOString())).toBe('59分钟前')
        expect(formatRelativeTime(new Date(NOW.getTime() - 3_600_000).toISOString())).toBe('1小时前')
        expect(formatRelativeTime(new Date(NOW.getTime() - 86_399_000).toISOString())).toBe('23小时前')
    })

    it('按天显示并在 30 天后回落本地日期', () => {
        expect(formatRelativeTime(new Date(NOW.getTime() - 86_400_000).toISOString())).toBe('1天前')
        expect(formatRelativeTime(new Date(NOW.getTime() - 29 * 86_400_000).toISOString())).toBe('29天前')
        const earlier = new Date(NOW.getTime() - 30 * 86_400_000)
        expect(formatRelativeTime(earlier.toISOString())).toBe(earlier.toLocaleDateString('zh-CN'))
    })

    it('非法时间原样返回', () => {
        expect(formatRelativeTime('not-a-date')).toBe('not-a-date')
    })
})
