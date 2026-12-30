/**
 * 网络状态探测 Hook：每 5 秒调用 health 路由并保留最近 24 次探测样本。
 * 复用约定：使用 TanStack Query 轮询与取消信号，请求统一经 dashboardService 发出。
 * 关键约束：单次探测在 4 秒内超时，避免跨周期堆积；异常归一为失败样本以反映真实链路状态，不额外重试。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useEffect, useReducer } from 'react'
import { dashboardService } from '@apps/services'

const PROBE_INTERVAL_MS = 5000
const MAX_SAMPLES = 24

export interface NetworkHealthSample {
    time: string
    latencyMs: number | null
    isHealthy: boolean
}

export interface UseNetworkHealthResult {
    samples: NetworkHealthSample[]
    latest: NetworkHealthSample | undefined
    isLoading: boolean
}

async function probeHealth(signal: AbortSignal): Promise<NetworkHealthSample> {
    const startedAt = performance.now()
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    try {
        const response = await dashboardService.health(signal)
        return {
            time,
            latencyMs: Math.round(performance.now() - startedAt),
            isHealthy: response.status === 'ok',
        }
    } catch {
        return { time, latencyMs: null, isHealthy: false }
    }
}

interface AppendSampleAction {
    type: 'append'
    sample: NetworkHealthSample
}

function appendSample(samples: NetworkHealthSample[], action: AppendSampleAction): NetworkHealthSample[] {
    return [...samples, action.sample].slice(-MAX_SAMPLES)
}

export const useNetworkHealth = (): UseNetworkHealthResult => {
    const query = useQuery({
        queryKey: ['monitor', 'health', 'list'],
        queryFn: ({ signal }) => probeHealth(signal),
        refetchInterval: PROBE_INTERVAL_MS,
        staleTime: 0,
        retry: false,
    })
    const [samples, dispatch] = useReducer(appendSample, [])

    useEffect(() => {
        const sample = query.data
        if (sample === undefined) return
        dispatch({ type: 'append', sample })
    }, [query.data])

    return {
        samples,
        latest: samples[samples.length - 1],
        isLoading: query.isLoading && samples.length === 0,
    }
}
