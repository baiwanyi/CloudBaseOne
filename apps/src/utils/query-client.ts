/**
 * TanStack Query 全局单例，管理服务端数据缓存与请求状态。
 * 复用约定：应用入口挂载 QueryClientProvider 时直接复用本实例。
 * 关键约束：管理后台场景关闭窗口聚焦重取，30 秒内数据视为新鲜。
 */
import { QueryClient } from '@tanstack/react-query'

export const queryClient: QueryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry: 1,
            refetchOnWindowFocus: false,
            staleTime: 30 * 1000,
        },
    },
})
