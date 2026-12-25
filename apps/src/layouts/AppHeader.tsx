/**
 * 后台顶栏：侧边栏开关、主题/语言切换、消息与帮助入口、账号菜单与退出确认。
 * 复用约定：主题与语言经布局 Provider 切换；会话字段取自 @apps/cloudbase/session，退出复用认证服务。
 * 关键约束：退出须同时清理本地会话与 CloudBase 会话；用户菜单操作均走确认或弹窗，不直接改数据。
 */
'use client'

import { IconHelpCircle, IconLogout, IconMail, IconSettings, IconUser } from '@tabler/icons-react'
import { cn } from 'cn'
import { useCallback, useRef, useState, type ReactElement } from 'react'
import { useNavigate } from 'react-router'
import { AccountSettingsDialog } from '@apps/blocks/AccountSettingsDialog'
import { useSafeSignOut } from '@apps/cloudbase'
import { clearAuth, getUserInfo, type SessionUser } from '@apps/cloudbase/session'
import { authService } from '@apps/services'
import { ROUTES } from '@apps/utils'
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@components/ui/alert-dialog'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import { Separator } from '@components/ui/separator'
import { SidebarTrigger } from '@components/ui/sidebar'
import { LanguageSwitcher } from './LanguageProvider'
import { ThemeToggle } from './ThemeProvider'

export function AppHeader(): ReactElement {
    const navigate = useNavigate()
    const safeSignOut = useSafeSignOut()
    const [isSettingsOpen, setSettingsOpen] = useState(false)
    const [isLogoutOpen, setLogoutOpen] = useState(false)
    const [userInfo, setUserInfo] = useState<SessionUser | null>(getUserInfo())
    const logoutRef = useRef(false)

    const displayName =
        typeof userInfo?.nickname === 'string' ? userInfo.nickname : '管理员'

    const refreshUserInfo = useCallback((): void => {
        setUserInfo(getUserInfo())
    }, [])

    const handleOpenSettings = useCallback((): void => {
        setSettingsOpen(true)
    }, [])

    const handleLogout = useCallback((): void => {
        if (logoutRef.current) return
        logoutRef.current = true
        void (async (): Promise<void> => {
            try {
                await authService.logout()
            } catch (error) {
                console.error('退出登录 API 调用失败', error)
            }
            try {
                await safeSignOut()
            } catch (error) {
                console.error('CloudBase 登出失败', error)
            }
            clearAuth()
            navigate(ROUTES.LOGIN)
        })()
    }, [navigate, safeSignOut])

    return (
        <header
            className={cn(
                'sticky top-0 bg-sidebar z-50 flex h-14 shrink-0 items-center justify-between transition-[width,height] ease-linear pe-2',
            )}>
            <SidebarTrigger className="text-muted-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent" />
            <div className="flex items-center gap-2">
                <ThemeToggle className="text-muted-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent" />
                <LanguageSwitcher />
                <Separator orientation="vertical" className="bg-muted/10 my-2" />
                <Button
                    variant="ghost"
                    size="icon"
                    title="消息中心"
                    className="relative text-muted-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent"
                    onClick={() => navigate(ROUTES.DASHBOARD)}>
                    <IconMail className="size-5" />
                    <span className="sr-only">消息中心</span>
                    <Badge
                        variant="destructive"
                        className="bg-destructive text-white text-xs rounded-full absolute -top-0.5 -right-1.5 size-4 p-2.25 hidden">
                        0
                    </Badge>
                </Button>
                <Button
                    variant="ghost"
                    size="icon"
                    title="帮助"
                    className="text-muted-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent">
                    <IconHelpCircle className="size-5" />
                    <span className="sr-only">帮助</span>
                </Button>
                <Separator orientation="vertical" className="bg-muted/10 my-2" />
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <Button
                                variant="ghost"
                                className="text-muted-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent" />
                        }>
                        <IconUser className="size-5" />
                        <span className="hidden sm:inline">{displayName}</span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-36">
                        <DropdownMenuItem onClick={handleOpenSettings}>
                            <IconSettings className="size-4" />
                            <span>账号设置</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            variant="destructive"
                            onClick={() => setLogoutOpen(true)}>
                            <IconLogout className="size-4" />
                            <span>退出登录</span>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            <AccountSettingsDialog
                open={isSettingsOpen}
                onOpenChange={setSettingsOpen}
                user={userInfo}
                onUpdate={refreshUserInfo}
            />
            <AlertDialog open={isLogoutOpen} onOpenChange={setLogoutOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>确认退出登录？</AlertDialogTitle>
                        <AlertDialogDescription>
                            退出后将清除本地登录状态并返回登录页，未保存的操作可能会丢失。
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>取消</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={handleLogout}>
                            <IconLogout className="size-4" />
                            退出登录
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </header>
    )
}
