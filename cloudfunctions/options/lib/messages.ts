/**
 * 系统配置对外文案：失败消息与提示统一收敛，便于审计与一致性校验。
 * 复用约定：敏感信息不进入文案，错误码由 response 层单独指定。
 * 关键约束：不回显密钥、环境 ID 或数据库内部错误细节。
 */

export const OPTION_MESSAGES = {
    internal: '系统配置服务异常',
    notFound: '资源不存在',
    authMissing: '缺少管理凭据',
    authInvalid: '管理凭据无效',
    permissionDenied: '权限不足，无法执行该操作',
    sourceForbidden: '来源不在白名单',
    contentTypeInvalid: '请求必须使用 application/json',
    rateLimited: '请求过于频繁，请稍后重试',
    keyRequired: '配置键名不能为空',
    keyInvalid: '配置键名不合法',
    keyDuplicate: '配置键名已存在',
    valueEmpty: '配置值不能为空',
    valueTooLarge: '配置值超过大小上限',
    valueNotCandidate: '配置值不在可选参数中',
    batchInvalid: '批量键名数量不合法或存在重复',
    versionConflict: '配置项已被修改，请刷新后重试',
    encryptKeyMissing: '加密密钥不可用，无法保存敏感配置',
    systemImmutable: '系统内置配置项不可删除',
    rollbackUnavailable: '该历史记录没有可回滚的旧值',
} as const
