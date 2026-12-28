/**
 * 审计失败哨兵部署配置：唯一来源，构建脚本据此生成 cloudbaserc 并注入环境变量。
 * 复用约定：name 与目录名一致；V2 底座不支持原生 timer 触发器，由按需或外部定时方式调用。
 * 关键约束：仅依赖文档库读取凭据，不注入前端变量；同步策略为 optional。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'auditor',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'event' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'SYSTEM_SERVICE_URL', 'SYSTEM_OPS_KEY', 'MEDIA_STORAGE_BUCKET'],
    sync: 'optional',
})
