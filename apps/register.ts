/**
 * 应用注册入口，集中声明框架默认路由、菜单分组与小部件。
 * 复用约定：业务模块以显式追加方式接入 routes 与 dashboard.widgets。
 * 关键约束：注册项一经声明即参与路由与菜单构建；移除注册项即下线对应能力。
 */
import type { AppRegister } from '@apps/types/register'

export const appRegister: AppRegister = {
    frontend: {
        routes: [
            {
                path: '/',
                title: '仪表盘',
                component: () => import('@apps/pages/Dashboard'),
                group: 'overview',
                isMenu: true,
            },
        ],
        menuGroups: [
            {
                key: 'overview',
                title: '概览',
                order: 10,
            },
        ],
        dashboard: {
            widgets: [],
        },
    },
}

export default appRegister
