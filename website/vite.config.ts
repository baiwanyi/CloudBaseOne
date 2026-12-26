/**
 * 官网 Vite 配置：独立 root，esbuild 自动 JSX 转换，构建产物输出到 website/dist。
 * 复用约定：与 apps 共用工作区根依赖，不引入额外 React 插件；预渲染由 scripts/prerender.mjs 驱动。
 * 关键约束：构建期按 PRERENDER_PATHS 生成静态 HTML，客户端以 createBrowserRouter 接管交互。
 */
import { defineConfig } from 'vite'

export default defineConfig({
    root: new URL('.', import.meta.url).pathname,
    esbuild: { jsx: 'automatic' },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        rollupOptions: {
            input: new URL('index.html', import.meta.url).pathname,
        },
    },
})
