/**
 * 站点配置契约：定义启用的大模块套件、小模块白名单与登录方式开关。
 * 复用约定：配置结构由框架统一校验，消费端只填写纯数据；登录方式类型复用 @apps/types/oauth。
 * 关键约束：enabledModules 中的小模块必须属于 groups 中的大模块；groups 为空表示仅加载默认项目；loginMethods 为空则仅保留密码登录。
 */
import type { LoginMethod } from '@apps/types/oauth'

export interface CloudbaseOneConfig {
    groups: readonly ('miniprogram' | 'display' | 'mall')[]
    enabledModules: string[]
    loginMethods: LoginMethod[]
}
