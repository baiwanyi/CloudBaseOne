/**
 * 系统配置函数部署配置：唯一来源，构建脚本据此生成 cloudbaserc 并注入环境变量。
 * 复用约定：name 与目录名一致；envKeys 声明必填变量，optionalEnvKeys 是密钥轮换下一槽。
 * 关键约束：管理 Bearer 密钥与加密主密钥均为必填，缺失时构建期 fail-fast；
 * OPTIONS_ADMIN_KEY 复用框架管理密钥约定，CIDR 白名单为可选。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'options',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/options' }],
    envKeys: [
        'CLOUDBASE_ENV_ID',
        'OPTIONS_ENCRYPTION_KEY',
        'OPTIONS_ADMIN_KEY',
    ],
    optionalEnvKeys: [
        'CLOUDBASE_REGION',
        'CLOUDBASE_APIKEY',
        'CSRF_TOKEN_SECRET',
        'OPTIONS_ENCRYPTION_KEY_NEXT',
        'OPTIONS_ADMIN_KEY_NEXT',
        'OPTIONS_ALLOWED_CIDRS',
    ],
    sync: 'optional',
})
