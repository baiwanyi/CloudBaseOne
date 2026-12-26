/**
 * 金额整数分工具：提供分与元的解析、格式化、数量乘算与求和，金额运算全程不使用浮点。
 * 复用约定：全链路金额统一整数分（后缀 _cents），后台录入的元文本经 parseYuanToCents 转分，
 * 页面展示经 formatCentsToYuan，数据库 BIGINT 返回的字符串分值经 toAmountCents 收窄。
 * 关键约束：只接受非负安全整数且不超过 MAX_AMOUNT_CENTS；非法输入与溢出必须抛错，不做静默兜底；
 * 元文本仅接受最多两位小数的十进制写法，拒绝负号、千分位、前导零与空串。
 */

/** 单笔金额分值上限：10 亿元，远小于安全整数上限，避免金额合计溢出 */
export const MAX_AMOUNT_CENTS = 999_999_999_999

const INTEGER_PATTERN = /^(0|[1-9]\d*)$/u
const YUAN_PATTERN = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/u

/** 判断是否为合法金额分值：非负安全整数且不超过上限 */
export function isAmountCents(value: unknown): value is number {
    return (
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value >= 0 &&
        value <= MAX_AMOUNT_CENTS
    )
}

/** 把数据库返回的整数字符串或数字分值收窄为安全整数分值 */
export function toAmountCents(value: number | string): number {
    if (typeof value === 'number') {
        if (!isAmountCents(value)) throw new Error('金额分值必须是非负安全整数')
        return value
    }
    if (!INTEGER_PATTERN.test(value)) throw new Error('金额分值文本格式不正确')
    const cents = Number(value)
    if (!isAmountCents(cents)) throw new Error('金额分值超出允许范围')
    return cents
}

/** 把元文本转换为整数分：如 "12.34" → 1234；非法格式或超限抛错 */
export function parseYuanToCents(text: string): number {
    const match = YUAN_PATTERN.exec(text.trim())
    if (match === null) throw new Error('金额元文本格式不正确')
    const yuan = Number(match[1])
    if (!Number.isSafeInteger(yuan) || yuan > Math.floor(MAX_AMOUNT_CENTS / 100)) {
        throw new Error('金额元文本超出允许范围')
    }
    const fraction = (match[2] ?? '').padEnd(2, '0')
    const cents = yuan * 100 + Number(fraction)
    if (!isAmountCents(cents)) throw new Error('金额元文本超出允许范围')
    return cents
}

/** 把整数分格式化为两位小数的元文本：如 1234 → "12.34"；超出分值范围抛错 */
export function formatCentsToYuan(cents: number): string {
    if (!isAmountCents(cents)) throw new Error('金额分值必须是非负安全整数')
    const raw = String(cents).padStart(3, '0')
    return `${raw.slice(0, -2)}.${raw.slice(-2)}`
}

/** 单价分值乘正整数数量：校验入参与结果范围，溢出抛错 */
export function multiplyCents(unitCents: number, quantity: number): number {
    if (!isAmountCents(unitCents)) throw new Error('单价分值必须是非负安全整数')
    if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new Error('数量必须为正整数')
    const total = unitCents * quantity
    if (!isAmountCents(total)) throw new Error('金额乘积超出允许范围')
    return total
}

/** 多个分值求和：逐项校验并检查累计上限，溢出抛错 */
export function sumCents(...values: readonly number[]): number {
    let total = 0
    for (const value of values) {
        if (!isAmountCents(value)) throw new Error('金额分值必须是非负安全整数')
        total += value
        if (!isAmountCents(total)) throw new Error('金额合计超出允许范围')
    }
    return total
}
