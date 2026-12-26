/**
 * 定时任务函数部署配置：name 与目录名一致，timer 触发器按每日 UTC 01:00 执行。
 * 复用约定：CloudBase 环境 ID 与服务 API Key 必填，经 RDB RPC 调用 PG 聚合与过期函数。
 * 关键约束：单项任务失败输出 info 摘要并继续执行后续任务，不让整批定时触发静默失败。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'jobs',
    timeout: 120,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'timer', name: 'daily', schedule: '0 0 1 * * * *' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION'],
    sync: 'optional',
})
