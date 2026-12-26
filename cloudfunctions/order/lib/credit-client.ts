/**
 * 积分内部调用客户端：在订单流程中向 credit 云函数发起预留、提交与回滚。
 * 复用约定：经 CREDIT_SERVICE_URL 构造网关地址并携带 CREDIT_INTERNAL_KEY Bearer，全局 fetch 5 秒超时中止。
 * 关键约束：未配置服务地址或密钥时 enabled=false 且不发起请求；422 INSUFFICIENT_CREDIT 抛余额不足，其余异常归一为服务不可用。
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

const CREDIT_TIMEOUT_MS = 5000

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isReserveStatus(value: unknown): value is CreditReserveStatus {
    return value === 'AUTH' || value === 'COMMIT' || value === 'SKIPPED' || value === 'ROLLBACK'
}

export function createCreditClient(
    options: CreditClientOptions,
    fetcher: Fetcher = globalThis.fetch,
): CreditClient {
    const baseUrl = options.baseUrl === null ? null : options.baseUrl.replace(/\/+$/u, '')
    const internalKey = options.internalKey
    const isEnabled = baseUrl !== null && baseUrl.length > 0 && internalKey !== null && internalKey.length > 0

    const post = async (path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> => {
        if (!isEnabled || baseUrl === null || internalKey === null) throw new CreditUnavailableError('积分服务未配置')
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), CREDIT_TIMEOUT_MS)
        let response: Response
        try {
            response = await fetcher(`${baseUrl}/credit/internal/${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${internalKey}` },
                body: JSON.stringify(body),
                signal: controller.signal,
            })
        } catch (error) {
            const reason =
                error instanceof Error && error.name === 'AbortError' ? '积分服务请求超时' : '积分服务请求失败'
            throw new CreditUnavailableError(reason)
        } finally {
            clearTimeout(timer)
        }
        let payload: unknown
        try {
            payload = await response.json()
        } catch {
            payload = null
        }
        if (response.ok && isRecord(payload) && isRecord(payload['result'])) {
            return payload['result']
        }
        const code = isRecord(payload) && typeof payload['code'] === 'string' ? payload['code'] : ''
        const message = isRecord(payload) && typeof payload['message'] === 'string' ? payload['message'] : ''
        if (response.status === 422 && code === 'INSUFFICIENT_CREDIT') {
            throw new CreditInsufficientError(message.length > 0 ? message : '积分余额不足')
        }
        throw new CreditUnavailableError(
            message.length > 0 ? message : `积分服务异常（HTTP ${response.status}）`,
        )
    }

    return {
        enabled: isEnabled,
        reserve: async (input) => {
            if (!isEnabled) return null
            const result = await post('reserve', {
                eventType: input.eventType,
                units: input.units,
                idempotencyKey: input.idempotencyKey,
                ...(input.refId === undefined ? {} : { refId: input.refId }),
            })
            const status = result['status']
            const rawId = result['consumptionId']
            return {
                consumptionId: typeof rawId === 'number' ? rawId : null,
                status: isReserveStatus(status) ? status : 'AUTH',
                isIdempotent: result['isIdempotent'] === true,
            }
        },
        commit: async (idempotencyKey) => {
            if (!isEnabled) return
            await post('commit', { idempotencyKey })
        },
        rollback: async (idempotencyKey) => {
            if (!isEnabled) return
            await post('rollback', { idempotencyKey })
        },
    }
}
