/**
 * 金额整数分工具单元测试：覆盖元分转换、格式化、乘算、求和与异常边界。
 * 复用约定：直接调用 packages/shared-utils/amount 的纯函数，不依赖运行时环境。
 * 关键约束：非法输入与溢出必须显式抛错；元文本拒绝负号、千分位、前导零与三位以上小数。
 */
import { describe, expect, it } from 'vitest'
import {
    formatCentsToYuan,
    isAmountCents,
    MAX_AMOUNT_CENTS,
    multiplyCents,
    parseYuanToCents,
    sumCents,
    toAmountCents,
} from '@packages/shared-utils/amount'

describe('金额分值判定', () => {
    it('接受非负安全整数与上限值', () => {
        expect(isAmountCents(0)).toBe(true)
        expect(isAmountCents(1)).toBe(true)
        expect(isAmountCents(MAX_AMOUNT_CENTS)).toBe(true)
    })

    it('拒绝负数、小数、超限与非数字', () => {
        expect(isAmountCents(-1)).toBe(false)
        expect(isAmountCents(1.5)).toBe(false)
        expect(isAmountCents(MAX_AMOUNT_CENTS + 1)).toBe(false)
        expect(isAmountCents(Number.MAX_SAFE_INTEGER + 1)).toBe(false)
        expect(isAmountCents(Number.NaN)).toBe(false)
        expect(isAmountCents(Number.POSITIVE_INFINITY)).toBe(false)
        expect(isAmountCents('1234')).toBe(false)
        expect(isAmountCents(null)).toBe(false)
    })
})

describe('toAmountCents 收窄', () => {
    it('接受合法数字与整数字符串', () => {
        expect(toAmountCents(0)).toBe(0)
        expect(toAmountCents(1234)).toBe(1234)
        expect(toAmountCents('1234')).toBe(1234)
        expect(toAmountCents('0')).toBe(0)
    })

    it('拒绝非法文本与非法数字', () => {
        expect(() => toAmountCents('12.34')).toThrow('格式不正确')
        expect(() => toAmountCents('-1')).toThrow('格式不正确')
        expect(() => toAmountCents('01')).toThrow('格式不正确')
        expect(() => toAmountCents('')).toThrow('格式不正确')
        expect(() => toAmountCents('abc')).toThrow('格式不正确')
        expect(() => toAmountCents('9999999999999')).toThrow('超出允许范围')
        expect(() => toAmountCents(-1)).toThrow('非负安全整数')
        expect(() => toAmountCents(1.5)).toThrow('非负安全整数')
    })
})

describe('parseYuanToCents 元转分', () => {
    it('接受整数与一至两位小数', () => {
        expect(parseYuanToCents('0')).toBe(0)
        expect(parseYuanToCents('12')).toBe(1200)
        expect(parseYuanToCents('12.3')).toBe(1230)
        expect(parseYuanToCents('12.34')).toBe(1234)
        expect(parseYuanToCents(' 0.05 ')).toBe(5)
        expect(parseYuanToCents('9999999999.99')).toBe(MAX_AMOUNT_CENTS)
    })

    it('拒绝非法元文本', () => {
        expect(() => parseYuanToCents('')).toThrow('格式不正确')
        expect(() => parseYuanToCents('-1')).toThrow('格式不正确')
        expect(() => parseYuanToCents('1.234')).toThrow('格式不正确')
        expect(() => parseYuanToCents('1.')).toThrow('格式不正确')
        expect(() => parseYuanToCents('.5')).toThrow('格式不正确')
        expect(() => parseYuanToCents('01')).toThrow('格式不正确')
        expect(() => parseYuanToCents('1,000')).toThrow('格式不正确')
        expect(() => parseYuanToCents('abc')).toThrow('格式不正确')
    })

    it('超出金额上限时抛错', () => {
        expect(() => parseYuanToCents('10000000000')).toThrow('超出允许范围')
        expect(() => parseYuanToCents('999999999999999999999')).toThrow('超出允许范围')
    })
})

describe('formatCentsToYuan 分转元文本', () => {
    it('补足两位小数并保留整数部分', () => {
        expect(formatCentsToYuan(0)).toBe('0.00')
        expect(formatCentsToYuan(5)).toBe('0.05')
        expect(formatCentsToYuan(50)).toBe('0.50')
        expect(formatCentsToYuan(1234)).toBe('12.34')
        expect(formatCentsToYuan(MAX_AMOUNT_CENTS)).toBe('9999999999.99')
    })

    it('非法分值抛错', () => {
        expect(() => formatCentsToYuan(-1)).toThrow('非负安全整数')
        expect(() => formatCentsToYuan(1.5)).toThrow('非负安全整数')
    })
})

describe('multiplyCents 数量乘算', () => {
    it('按单价与数量返回整数分', () => {
        expect(multiplyCents(0, 1)).toBe(0)
        expect(multiplyCents(3100, 3)).toBe(9300)
    })

    it('拒绝非法数量与溢出', () => {
        expect(() => multiplyCents(3100, 0)).toThrow('数量必须为正整数')
        expect(() => multiplyCents(3100, -1)).toThrow('数量必须为正整数')
        expect(() => multiplyCents(3100, 1.5)).toThrow('数量必须为正整数')
        expect(() => multiplyCents(MAX_AMOUNT_CENTS, 2)).toThrow('超出允许范围')
        expect(() => multiplyCents(-1, 1)).toThrow('非负安全整数')
    })
})

describe('sumCents 合计', () => {
    it('空列表返回 0 与正常求和', () => {
        expect(sumCents()).toBe(0)
        expect(sumCents(1, 2, 3)).toBe(6)
        expect(sumCents(0, 0)).toBe(0)
    })

    it('非法项与累计溢出抛错', () => {
        expect(() => sumCents(1, -1)).toThrow('非负安全整数')
        expect(() => sumCents(1, 1.5)).toThrow('非负安全整数')
        expect(() => sumCents(MAX_AMOUNT_CENTS, 1)).toThrow('超出允许范围')
    })
})
