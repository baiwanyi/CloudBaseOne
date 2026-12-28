/**
 * 服务函数部署配置：name 与目录名一致，envKeys 声明必填变量，构建脚本据此生成网关路由。
 * 复用约定：CloudBase 环境 ID 与服务端 API Key 必填，经 RDB RPC 访问 PG 文件域。
 * 关键约束：HTTP 网关挂载 /service，管理端点经 CloudBase Auth Bearer 解析身份与权限码。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'service',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/service' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'SERVICE_ALLOWED_CIDRS', 'VITE_FILE_DOMAIN', 'MEDIA_STORAGE_BUCKET'],
    sync: 'optional',
})
