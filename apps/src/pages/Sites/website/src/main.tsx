/**
 * 官网客户端入口：以 createBrowserRouter 接管预渲染 HTML，提供后续导航与表单交互。
 * 复用约定：与构建期预渲染共用 routes.tsx，避免服务端与客户端路由漂移。
 * 关键约束：仅在存在挂载节点时执行 hydration，SSR 结果由构建期写入 #root。
 */
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { routes } from './routes'

const container = document.getElementById('root')
if (container !== null) {
    createRoot(container).render(<RouterProvider router={createBrowserRouter(routes)} />)
}
