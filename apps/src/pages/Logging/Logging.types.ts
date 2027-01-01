/**
 * 日志审计页面共享常量与工具：集中页签元数据、类型文案、日志判别与时间格式化。
 * 复用约定：由页面入口、layout/ 子组件与 hooks 共同导入，避免重复定义常量与类型守卫。
 * 关键约束：仅声明页面级工具与常量，组件 Props 留在各自组件文件内；时间格式化对无效值原样回显。
 */
'use client'

import type { LogTabType, LoginLogDto, OperationLogDto, SystemLogType } from '@packages/contracts'

/** 日志列表每页条数 */
export const LOG_PAGE_SIZE = 20

/** 页签元数据：label 存 i18n key，由消费方经 useTranslation 翻译 */
export const LOG_TABS: readonly { readonly key: LogTabType; readonly label: string }[] = [
    { key: 'operation', label: 'logging.type.operation' },
    { key: 'error', label: 'logging.type.error' },
    { key: 'security', label: 'logging.type.security' },
    { key: 'login', label: 'logging.type.login' },
]

/** 系统日志类型文案（i18n key），由消费方经 useTranslation 翻译 */
export const LOG_TYPE_LABELS: Readonly<Record<SystemLogType, string>> = {
    operation: 'logging.tab.operation',
    error: 'logging.tab.error',
    security: 'logging.tab.security',
}

/** 判别登录流水与系统日志 */
export function isLoginLog(row: OperationLogDto | LoginLogDto): row is LoginLogDto {
    return 'loginType' in row
}

/** 格式化时间戳字符串，无法解析时原样展示 */
export function formatLogTime(value: string): string {
    const numeric = Number(value)
    const date = value.length > 0 && Number.isFinite(numeric) ? new Date(numeric) : new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN')
}
