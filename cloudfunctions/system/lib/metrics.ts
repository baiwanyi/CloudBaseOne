/**
 * 网关内存指标收集器：在云函数实例内存内聚合请求量、延迟分位与异常计数。
 * 复用约定：指标类型取自 @packages/contracts，由 system 云函数入口的 createScope 与 onCompleted 驱动采集。
 * 关键约束：延迟样本与 QPS 窗口使用固定容量环形缓冲，避免无界增长；
 * 指标仅代表当前实例存活期间的数据，实例回收后重新计数，不用于精确计费。
 */
import type { MetricsSnapshot, SlowRequest } from '@packages/contracts'

interface MutableStatusBreakdown {
    '2xx': number
    '4xx': number
    '5xx': number
}

const MAX_LATENCY_SAMPLES = 1000
const MAX_SLOW_REQUESTS = 20
const QPS_WINDOW_MS = 10_000
const QPS_RING_SIZE = 200
const SNAPSHOT_CACHE_TTL_MS = 2000
const SLOW_REQUEST_MS = 1000

export class GatewayMetrics {
    private totalRequests = 0
    private activeRequests = 0
    private rateLimited = 0
    private unauthorized = 0
    private statusBreakdown: MutableStatusBreakdown = { '2xx': 0, '4xx': 0, '5xx': 0 }
    private readonly latencyRing = new Float64Array(MAX_LATENCY_SAMPLES)
    private latencyWritePos = 0
    private latencyCount = 0
    private readonly qpsRing = new Float64Array(QPS_RING_SIZE)
    private qpsWritePos = 0
    private qpsCount = 0
    private slowRequests: SlowRequest[] = []
    private readonly startTime = Date.now()
    private snapshotCache: MetricsSnapshot | null = null
    private snapshotCacheTime = 0

    /** 请求开始：与 recordRequest 配对 */
    requestStart(): void {
        this.activeRequests++
    }

    /** 请求完成：更新计数、延迟样本、QPS 与慢请求 */
    recordRequest(
        statusCode: number,
        durationMs: number,
        requestId: string,
        method: string,
        path: string,
        timestamp: number,
    ): void {
        this.totalRequests++
        if (this.activeRequests > 0) this.activeRequests--
        if (statusCode >= 500) this.statusBreakdown['5xx']++
        else if (statusCode >= 400) this.statusBreakdown['4xx']++
        else this.statusBreakdown['2xx']++

        if (statusCode === 429) this.rateLimited++
        if (statusCode === 401 || statusCode === 403) this.unauthorized++

        this.latencyRing[this.latencyWritePos] = durationMs
        this.latencyWritePos = (this.latencyWritePos + 1) % MAX_LATENCY_SAMPLES
        if (this.latencyCount < MAX_LATENCY_SAMPLES) this.latencyCount++

        this.qpsRing[this.qpsWritePos] = timestamp
        this.qpsWritePos = (this.qpsWritePos + 1) % QPS_RING_SIZE
        if (this.qpsCount < QPS_RING_SIZE) this.qpsCount++

        if (durationMs >= SLOW_REQUEST_MS) {
            this.slowRequests.unshift({ requestId, timestamp, path, method, durationMs })
            if (this.slowRequests.length > MAX_SLOW_REQUESTS) this.slowRequests.pop()
        }
        this.snapshotCache = null
    }

    /** 读取快照：2 秒内复用排序结果，避免高频轮询反复排序 */
    getSnapshot(): MetricsSnapshot {
        const now = Date.now()
        if (this.snapshotCache !== null && now - this.snapshotCacheTime < SNAPSHOT_CACHE_TTL_MS) {
            return this.snapshotCache
        }
        const sorted = this.readLatencySamples().sort((a, b) => a - b)
        this.snapshotCache = {
            totalRequests: this.totalRequests,
            currentQPS: this.calcQPS(now),
            activeRequests: this.activeRequests,
            statusBreakdown: { ...this.statusBreakdown },
            errorRate:
                this.totalRequests > 0
                    ? Math.round((this.statusBreakdown['5xx'] / this.totalRequests) * 10000) / 10000
                    : 0,
            latencyP50: sorted[Math.floor(sorted.length * 0.5)] ?? 0,
            latencyP90: sorted[Math.floor(sorted.length * 0.9)] ?? 0,
            latencyP95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
            latencyP99: sorted[Math.floor(sorted.length * 0.99)] ?? 0,
            rateLimited: this.rateLimited,
            unauthorized: this.unauthorized,
            uptime: Math.floor((now - this.startTime) / 1000),
            memoryUsageMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
            slowRequests: [...this.slowRequests],
        }
        this.snapshotCacheTime = now
        return this.snapshotCache
    }

    /** 从环形缓冲提取有效延迟样本 */
    private readLatencySamples(): number[] {
        const samples = new Array<number>(this.latencyCount)
        for (let i = 0; i < this.latencyCount; i++) {
            const index = (this.latencyWritePos - this.latencyCount + i + MAX_LATENCY_SAMPLES) % MAX_LATENCY_SAMPLES
            samples[i] = this.latencyRing[index]
        }
        return samples
    }

    /** 计算最近 10 秒 QPS；单样本时按 1 秒下限抑制数值爆炸 */
    private calcQPS(now: number): number {
        if (this.qpsCount === 0) return 0
        const cutoff = now - QPS_WINDOW_MS
        let inWindow = 0
        let oldest = Infinity
        for (let i = 0; i < this.qpsCount; i++) {
            const index = (this.qpsWritePos - this.qpsCount + i + QPS_RING_SIZE) % QPS_RING_SIZE
            const timestamp = this.qpsRing[index]
            if (timestamp >= cutoff) {
                inWindow++
                if (timestamp < oldest) oldest = timestamp
            }
        }
        if (inWindow === 0 || oldest === Infinity) return 0
        const elapsed = Math.max((now - oldest) / 1000, 1)
        return Math.round((inWindow / elapsed) * 10) / 10
    }
}

/** 进程内单例 */
export const metrics = new GatewayMetrics()
