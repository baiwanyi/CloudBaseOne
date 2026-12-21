/**
 * 站点配置：声明启用的扩展模块，未列出时加载全部已发现模块。
 * 复用约定：框架启动期读取本配置并按模块名过滤，配置只承载纯数据不执行逻辑。
 * 关键约束：文件名与导出结构固定，启停模块名须与 defineModule 的 name 一致，否则该模块不加载。
 */
import type { CloudBaseOneConfig } from './types'

export const cloudBaseOneConfig: CloudBaseOneConfig = {
    enabledModules: [],
}

export default cloudBaseOneConfig
