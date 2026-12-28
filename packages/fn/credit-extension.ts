/**
 * 基座导出积分扩展桩：基座仓与纯基座构建不启用日志导出积分计费，业务项目通过 @business-credit 解析到业务实现。
 * 复用约定：与业务项目 modules/mall/shared/services/credit.ts 导出同名 API，供基座 system 日志导出链路调用。
 * 关键约束：默认客户端禁用且不发起任何网络请求；积分不足错误类型仍可被基座路由识别，避免删除业务计费分支。
 */
export interface CreditClientOptions {
    readonly baseUrl: string | null
    readonly internalKey: string | null
}

export interface CreditReserveRequest {
    readonly eventType: string
    readonly units: number
    readonly idempotencyKey: string
    readonly refId?: string
}

export type CreditReserveStatus = 'AUTH' | 'COMMIT' | 'SKIPPED' | 'ROLLBACK'

export interface CreditReserveResponse {
    readonly consumptionId: number | null
    readonly status: CreditReserveStatus
    readonly isIdempotent: boolean
}

export interface CreditClient {
    readonly enabled: boolean
    reserve(input: CreditReserveRequest): Promise<CreditReserveResponse | null>
    commit(idempotencyKey: string): Promise<void>
    rollback(idempotencyKey: string): Promise<void>
}

export class CreditInsufficientError extends Error {}

export class CreditUnavailableError extends Error {}

export interface ExportCreditOptions {
    readonly credit: CreditClient | null
    readonly eventType: string
    readonly operator: string
    readonly fingerprint: string
    readonly action: string
}

export function createCreditClient(_options: CreditClientOptions): CreditClient {
    return {
        enabled: false,
        reserve: async () => null,
        commit: async () => undefined,
        rollback: async () => undefined,
    }
}

export function buildExportIdempotencyKey(eventType: string, operator: string, fingerprint: string): string {
    return `${eventType}:${operator}:${fingerprint}`
}

export async function runWithExportCredit<T>(_options: ExportCreditOptions, run: () => Promise<T>): Promise<T> {
    return run()
}
