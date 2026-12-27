/**
 * 文件模块展示格式化：文件大小与 ISO 时间转为可读文本。
 * 复用约定：仅服务文件页面与详情弹窗，不参与服务端校验与数据存储。
 * 关键约束：大小按 B/KB/MB 展示；时间非法时原样返回避免空白。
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
