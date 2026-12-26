/**
 * 定时任务函数部署配置：name 与目录名一致，HTTP 网关挂载 /jobs 供外部调度调用。
 * 复用约定：CloudBase 环境 ID 与服务 API Key 必填，经 RDB RPC 访问 PG 聚合与过期函数。
 * 关键约束：CBF 环境不支持 timer 触发器，外部调度经 JOBS_INTERNAL_KEY 调用 /jobs/internal/run。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'jobs',
    timeout: 120,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/jobs' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'JOBS_INTERNAL_KEY', 'JOBS_ALLOWED_CIDRS'],
    sync: 'optional',
})
