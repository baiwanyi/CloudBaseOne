/**
 * 站点配置：声明启用的扩展模块与登录方式，未列出模块时加载全部已发现扩展模块。
 * 复用约定：框架启动期读取本配置并按模块名过滤 extensions 下的自定义模块，内置功能页不受其影响；登录页按 loginMethods 决定是否渲染对应登录按钮。
 * 关键约束：文件名与导出结构固定，启停模块名须与 defineModule 的 name 一致；loginMethods 为空则仅保留密码登录。
 */
import type { CloudBaseOneConfig } from '@packages/shared-types/cloudbaseone-config'

export const cloudBaseOneConfig: CloudBaseOneConfig = {
    enabledModules: [],
    loginMethods: ['email', 'sms', 'google', 'wechat', 'github'],
}

export default cloudBaseOneConfig
