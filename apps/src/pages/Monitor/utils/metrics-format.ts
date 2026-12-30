/**
 * 网关指标展示格式化：统一运行时间文案与告警色档位判定。
 * 复用约定：纯函数与纯类型，供 Monitor 页面展示组件复用，不持有状态也不发起请求。
 * 关键约束：色档位沿用严格大于阈值口径；运行时间对非有限值或负值返回占位符。
 */

export type MetricTone = 'default' | 'warn' | 'danger'

export function toneClass(tone: MetricTone): string {
    if (tone === 'danger') return 'text-red-600'
    if (tone === 'warn') return 'text-amber-600'
    return 'text-foreground'
}

export function formatUptime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '—'
    const total = Math.floor(seconds)
    const days = Math.floor(total / 86400)
    const hours = Math.floor((total % 86400) / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    if (days > 0) return `${days}d ${hours}h`
    if (hours > 0) return `${hours}h ${minutes}m`
    return `${minutes}m`
}

export function resolveMetricTone(value: number, warnAbove: number, dangerAbove: number): MetricTone {
    if (value > dangerAbove) return 'danger'
    if (value > warnAbove) return 'warn'
    return 'default'
}
