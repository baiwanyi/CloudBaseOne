/**
 * 应用启动入口：读取 CloudBase 配置、构建路由并挂载全局 Provider。
 * 复用约定：使用本地 register.ts 作为唯一注册源，配置缺失时仍渲染框架页面。
 * 关键约束：CloudBase 能力由就绪状态标识，业务组件需自行判断后再调用。
 */
'use client'

import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { CloudBaseAppProvider, readCloudBaseConfig } from '@apps/cloudbase'
import { LanguageProvider } from '@apps/layouts/LanguageProvider'
import { ThemeProvider } from '@apps/layouts/ThemeProvider'
import { BuildAppRegister } from '@apps/register/provider'
import { buildAppRouter } from '@apps/register/router'
import { queryClient } from '@apps/utils'
import { appRegister } from '../register'
import '@apps/globals.css'

const root = document.getElementById('root')
if (!root) throw new Error('[webian-react-one] 未找到 #root 挂载点')

const config = readCloudBaseConfig()

createRoot(root).render(
    <StrictMode>
        <CloudBaseAppProvider config={config}>
            <ThemeProvider>
                <LanguageProvider>
                    <QueryClientProvider client={queryClient}>
                        <BuildAppRegister register={appRegister}>
                            <RouterProvider router={buildAppRouter(appRegister)} />
                        </BuildAppRegister>
                    </QueryClientProvider>
                </LanguageProvider>
            </ThemeProvider>
        </CloudBaseAppProvider>
    </StrictMode>,
)
