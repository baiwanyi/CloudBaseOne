/**
 * 会员函数部署配置：name 与目录名一致，envKeys 声明必填变量，构建脚本据此生成网关路由。
 * 复用约定：CloudBase 环境 ID、服务 API Key 与内部管理 Bearer 密钥必填，经 RDB RPC 访问 PG。
 * 关键约束：HTTP 网关挂载 /member，会话身份经 CloudBase Auth Bearer 解析；内部路由另需管理密钥。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'member',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/member' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY', 'MEMBER_ADMIN_KEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'MEMBER_ADMIN_KEY_NEXT', 'MEMBER_ALLOWED_CIDRS'],
    sync: 'optional',
})
