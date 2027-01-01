/**
 * 数据快照页面共享类型与工具：集中表单结构、类型与状态文案及状态徽标映射。
 * 复用约定：由 hooks 与 layout/ 子组件共同导入，避免表格与详情弹窗重复定义标签常量。
 * 关键约束：仅声明页面级类型与展示工具，组件 Props 留在各自组件文件内；不引入请求逻辑。
 */
'use client'

import type { SnapshotStatus, SnapshotType } from '@packages/contracts'

/** 快照名称最大长度 */
export const SNAPSHOT_NAME_MAX_LENGTH = 64

/** 快照描述最大长度 */
export const SNAPSHOT_DESCRIPTION_MAX_LENGTH = 200

/** 新建快照表单数据 */
export interface SnapshotFormData {
    name: string
    description: string
}

/** 快照类型文案（i18n key），由消费方经 useTranslation 翻译 */
export const SNAPSHOT_TYPE_LABELS: Readonly<Record<SnapshotType, string>> = {
    MANUAL: 'snapshots.type.manual',
    DAILY: 'snapshots.type.daily',
}

/** 快照状态文案（i18n key），由消费方经 useTranslation 翻译 */
export const SNAPSHOT_STATUS_LABELS: Readonly<Record<SnapshotStatus, string>> = {
    CREATING: 'snapshots.status.creating',
    READY: 'snapshots.status.ready',
    FAILED: 'snapshots.status.failed',
    DELETED: 'snapshots.status.deleted',
}

/** 快照状态徽标变体 */
export function snapshotStatusVariant(status: SnapshotStatus): 'default' | 'secondary' | 'destructive' | 'outline' {
    if (status === 'READY') return 'default'
    if (status === 'FAILED') return 'destructive'
    if (status === 'DELETED') return 'outline'
    return 'secondary'
}
