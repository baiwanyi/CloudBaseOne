/**
 * 错误文案归一：零依赖纯函数，供提示工具与内联提示条共用。
 * 复用约定：只做「异常对象 / 详情串 → 可展示文案」的收窄，不依赖 sonner、React 或 DOM；
 * 界面提示出口由 Toast 单独承担，避免把前端环境拖进非 UI 调用方。
 * 关键约束：toErrorText 保留异常原始 message，toErrorDetail 仅在渲染前兜底空详情串。
 */

/** 错误文案归一：Error 取 message，其余形态兜底转字符串 */
export function toErrorText(cause: unknown): string {
    return cause instanceof Error ? cause.message : String(cause)
}

/**
 * 界面错误详情兜底：null 与空白串都视为「未给详情」，返回可展示文案。
 * 与 toErrorText 的分工：toErrorText 归一异常对象，本函数归一「即将渲染到界面」的详情串。
 */
export function toErrorDetail(error: string | null, fallback = '未返回错误详情'): string {
    return error === null || error.trim() === '' ? fallback : error
}
