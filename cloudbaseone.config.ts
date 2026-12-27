/**
 * 站点配置：声明启用的套件大模块、扩展模块白名单与登录方式，未列出模块时加载已启用套件下全部小模块。
 * 复用约定：框架启动期读取本配置并按 groups 与模块名过滤 modules 下的自定义模块，内置功能页不受其影响；登录页按 loginMethods 决定是否渲染对应登录按钮。
 * 关键约束：文件名与导出结构固定，启停模块名须与 defineModule 的 name 一致且属于 groups；groups 为空即纯默认项目；loginMethods 为空则仅保留密码登录。
 */
import type { CloudbaseOneConfig } from '@packages/shared-types/cloudbaseone-config'

export const cloudbaseOneConfig: CloudbaseOneConfig = {
    groups: ['miniprogram', 'display', 'mall'],
    enabledModules: [],
    loginMethods: ['email', 'sms', 'google', 'wechat', 'github'],
}

export default cloudbaseOneConfig
