/**
 * 外向屏轮播函数部署配置：name 与目录名一致，构建脚本据此生成网关路由。
 * 复用约定：CloudBase 环境 ID 与服务 API Key 必填，经 RDB RPC 访问 PG。
 * 关键约束：HTTP 网关挂载 /display，管理端点经会话权限守卫；播放端由常驻服务单条 WebSocket 承载。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'display',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/display' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'DISPLAY_ALLOWED_CIDRS'],
})
