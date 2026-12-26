/**
 * 经营看板函数部署配置：name 与目录名一致，envKeys 声明必填变量，构建脚本据此生成网关路由。
 * 复用约定：CloudBase 环境 ID 与服务 API Key 必填，经 RDB RPC 访问 PG。
 * 关键约束：HTTP 网关挂载 /dashboard，内部端点经 DASHBOARD_INTERNAL_KEY 鉴权，会话身份经 CloudBase Auth Bearer 解析。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'dashboard',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/dashboard' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'DASHBOARD_ALLOWED_CIDRS', 'DASHBOARD_INTERNAL_KEY'],
    sync: 'optional',
})
