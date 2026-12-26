/**
 * 登录日志前端服务：经 /auth/admin/loginLogs 查询租户登录流水（Bearer 身份 + system:log）。
 * 复用约定：走 @apps/utils 统一请求内核并解析 V4 包络，Bearer 令牌由请求层从 CloudBase Auth 注入。
 * 关键约束：仅展示脱敏 DTO，不传输或缓存用户原始凭证。
 */
import { request } from '@apps/utils'
import {
    AdminEndpoint,
    type LoginLogListResult,
    type LoginLogStatus,
    type LoginType,
} from '@packages/contracts'

export interface LoginLogQueryInput {
    readonly keyword?: string
    readonly status?: LoginLogStatus
    readonly loginType?: LoginType
    readonly page?: number
    readonly pageSize?: number
}

export const loginLogService = {
    list: (input: LoginLogQueryInput, signal?: AbortSignal): Promise<LoginLogListResult> =>
        request<LoginLogListResult>(AdminEndpoint.LOGIN_LOGS, {
            method: 'POST',
            ...(signal === undefined ? {} : { signal }),
            body: JSON.stringify(input),
        }),
}
