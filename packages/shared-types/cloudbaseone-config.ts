/**
 * 站点配置契约：定义扩展模块启停列表与登录方式开关。
 * 复用约定：配置结构由框架统一校验，消费端只填写纯数据；登录方式类型复用 @apps/types/oauth。
 * 关键约束：空模块数组表示加载全部扩展模块；loginMethods 仅列出已开启的登录方式，空数组表示仅保留密码登录。
 */
import type { LoginMethod } from '@apps/types/oauth'

export interface CloudbaseOneConfig {
    enabledModules: string[]
    loginMethods: LoginMethod[]
}
