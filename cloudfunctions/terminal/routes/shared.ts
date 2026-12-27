/**
 * 路由公共构造：终端打印函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：管理面按 product:update 鉴权，内部面按内部管理密钥鉴权；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import { PermissionCode } from '@packages/contracts'
import { createTerminalOrSessionGuard, readEnvString } from '@packages/fn'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { normalizeRouteError, type TerminalPayload } from '../lib/response'
import {
    createCidrGuard,
    createInternalGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type TerminalScope,
} from '../middleware'

export type TerminalRoute = RouteDefinition<TerminalScope, TerminalPayload>

/** 管理读写守卫组合：来源 → JSON → 限流 → 会话 product:update → 租户 */
export function adminGuards(): readonly HttpGuard<TerminalScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createTerminalOrSessionGuard(
            readEnvString('TERMINAL_SESSION_KEY'),
            PermissionCode.PRODUCT_UPDATE,
            createSessionGuard(PermissionCode.PRODUCT_UPDATE),
        ),
        createTenantGuard(),
    ]
}

/** 内部守卫组合：来源 → JSON → 限流 → 内部密钥 → 租户 */
export function internalGuards(): readonly HttpGuard<TerminalScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('internal'),
        createInternalGuard(),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: TerminalScope,
    action: string,
    run: () => Promise<DispatchResult<TerminalPayload>>,
): Promise<DispatchResult<TerminalPayload>> {
    scope.action = action
    return run()
}

export const terminalNormalizer = createEnvelopeNormalizer<TerminalPayload, TerminalScope>({
    mapError: (error, scope): NormalizedFailure<TerminalPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<TerminalPayload> => normalizeRouteError(error, scope),
})

/** 函数内路由路径：与 pathPrefix=/terminal 拼接后对应契约端点 */
export const TERMINAL_PATHS = {
    internalPrintCreateTask: '/internal/print/create-task',
    internalPrintPending: '/internal/print/pending',
    internalPrintReport: '/internal/print/report',
    adminPrinterList: '/admin/printer/list',
    adminPrinterUpsert: '/admin/printer/upsert',
    adminTemplatesList: '/admin/print-templates/list',
    adminTemplatesUpsert: '/admin/print-templates/upsert',
    adminPrintReprint: '/admin/print/reprint',
    adminMallOrderData: '/admin/print/mall-order-data',
    businessPrintPending: '/business/print/pending',
    businessPrintReport: '/business/print/report',
    businessPrintReprint: '/business/print/reprint',
} as const
