/**
 * 终端打印函数部署配置：name 与目录名一致，构建脚本据此生成网关路由。
 * 复用约定：CloudBase 环境 ID 与服务 API Key 必填，经 RDB RPC 访问 PG。
 * 关键约束：HTTP 网关挂载 /terminal，内部端点经 TERMINAL_INTERNAL_KEY 鉴权。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'terminal',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/terminal' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY', 'TERMINAL_SESSION_KEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'TERMINAL_ALLOWED_CIDRS', 'TERMINAL_INTERNAL_KEY'],
    sync: 'optional',
})
