/**
 * 全局提示工具：统一收口 shadcn Base Toast 的全部提示状态，页面不各自直接操作 ToastManager。
 * 复用约定：各状态函数基于 @components/ui/toast 的 toast.add 构造提示，异常提示经 @packages/shared-utils/errorText 的 toErrorText 归一口径。
 * 关键约束：本文件顶层依赖 ToastManager（客户端状态），仅在客户端调用；提示 ID 为 string，自动关闭时长字段为 timeout。
 */
'use client'

import { toast } from '@components/ui/toast'
import { toErrorText } from '@packages/shared-utils/errorText'
import type { ToastManagerAddOptions } from '@base-ui/react/toast'
import type { ReactNode } from 'react'

/** 提示标题：字符串或可渲染节点 */
type ToastMessage = ReactNode

/** 提示选项：透传 Base UI 的 ID、超时、描述等配置，不允许覆盖标题与类型 */
type ToastOptions = Omit<ToastManagerAddOptions<object>, 'title' | 'type'>

/** 异步提示配置：保留调用侧既有形状，内部转换为 Base UI toast.promise 选项 */
interface ToastPromiseData<Data> {
    readonly loading?: string
    readonly success?: string | ((data: Data) => string)
    readonly error?: string
    readonly description?: string
    readonly timeout?: number
    readonly id?: string
}

/** 普通提示：无语义图标，用于中性通知 */
export function toastMessage(message: ToastMessage, options?: ToastOptions): void {
    toast.add({ title: message, ...options })
}

/** 成功提示 */
export function toastSuccess(message: ToastMessage, options?: ToastOptions): void {
    toast.add({ title: message, type: 'success', ...options })
}

/** 信息提示 */
export function toastInfo(message: ToastMessage, options?: ToastOptions): void {
    toast.add({ title: message, type: 'info', ...options })
}

/** 警告提示 */
export function toastWarning(message: ToastMessage, options?: ToastOptions): void {
    toast.add({ title: message, type: 'warning', ...options })
}

/** 加载提示：常配 id 与后续状态提示复用同一条，返回提示 id */
export function toastLoading(message: ToastMessage, options?: ToastOptions): string {
    return toast.add({ title: message, type: 'loading', ...options })
}

/** 关闭指定提示；不传 id 时关闭当前提示 */
export function toastDismiss(id?: string): void {
    toast.close(id)
}

/** 异常提示：文案口径与 toErrorText 一致 */
export function toastError(cause: unknown, options?: ToastOptions): void {
    toast.add({ title: toErrorText(cause), type: 'error', ...options })
}

/** 直接错误文案提示：调用方已有可展示文案时使用 */
export function toastFailure(message: ToastMessage, options?: ToastOptions): void {
    toast.add({ title: message, type: 'error', ...options })
}

/** 异步流程提示：加载 → 成功 / 失败自动切换 */
export function toastPromise<Data>(
    promise: Promise<Data>,
    data: ToastPromiseData<Data>,
): Promise<Data> {
    return toast.promise(promise, {
        loading: {
            title: data.loading,
            ...(data.description === undefined ? {} : { description: data.description }),
            ...(data.timeout === undefined ? {} : { timeout: data.timeout }),
            ...(data.id === undefined ? {} : { id: data.id }),
            type: 'loading',
        },
        success: (result) => {
            const value = typeof data.success === 'function' ? data.success(result) : data.success
            return value === undefined ? { type: 'success' } : { title: value, type: 'success' }
        },
        error: () => (data.error === undefined ? { type: 'error' } : { title: data.error, type: 'error' }),
    })
}
