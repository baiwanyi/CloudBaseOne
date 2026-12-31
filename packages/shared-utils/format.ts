/**
 * 展示格式化工具：文件大小、绝对时间与相对时间转为可读文本。
 * 复用约定：供文件页面、详情弹窗与内容列表等展示场景复用，不参与服务端校验与数据存储。
 * 关键约束：大小按 B/KB/MB 展示；时间非法时原样返回避免空白；相对时间未来值按「刚刚」处理，超过 30 天回落本地日期。
 */
export function formatFileSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${bytes} B`
}

export function formatFileTime(value: string): string {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN')
}

/** 相对时间：10 秒内为「刚刚」，60 秒内按秒、1 小时内按分钟、24 小时内按小时、30 天内按天，更早显示本地日期 */
export function formatRelativeTime(value: string): string {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return value
    const diffMs = Date.now() - date.getTime()
    if (diffMs < 0) return '刚刚'
    const seconds = Math.floor(diffMs / 1000)
    if (seconds < 10) return '刚刚'
    if (seconds < 60) return `${seconds}秒前`
    const minutes = Math.floor(seconds / 60)
    if (minutes < 60) return `${minutes}分钟前`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}小时前`
    const days = Math.floor(hours / 24)
    if (days < 30) return `${days}天前`
    return date.toLocaleDateString('zh-CN')
}
