/**
 * CSV 导出工具：白名单字段序列化与公式注入防护。
 * 复用约定：导出列由 constants 的白名单提供，本模块只负责转义与拼接。
 * 关键约束：以 = + - @ tab CR 开头的单元格前置单引号，防止表格软件执行公式；字段内双引号转义为两个双引号。
 */
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/u

export function escapeCsvCell(value: unknown): string {
    const raw = value === null || value === undefined ? '' : String(value)
    const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw
    return `"${safe.replace(/"/gu, '""')}"`
}

export function toCsv(
    columns: readonly string[],
    rows: readonly Record<string, unknown>[],
): string {
    const header = columns.map(escapeCsvCell).join(',')
    const lines = rows.map((row) => columns.map((column) => escapeCsvCell(row[column])).join(','))
    return [header, ...lines].join('\r\n')
}

export function buildExportFilename(now: Date = new Date()): string {
    return `operation-logs-${now.toISOString().slice(0, 10)}.csv`
}
