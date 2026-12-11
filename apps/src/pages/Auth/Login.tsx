/**
 * 登录页：先通过 CloudBase SDK 登录，再向业务网关换取 HttpOnly Cookie 会话。
 * 复用约定：换票成功后由会话缓存写入用户信息与 CSRF Token，再跳转来源路径。
 * 关键约束：redirect_to 仅接受站内相对路径，避免开放重定向。
 */
'use client'

import { useState, type FormEvent, type ReactElement } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { setUserInfo } from '@apps/auth/session'
import { useAuth, useCloudBaseReady } from '@apps/cloudbase'
import { authService } from '@apps/services'
import { setCsrfToken } from '@apps/utils'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'

const safeRedirect = (raw: string | null): string =>
    raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/'

function LoginForm(): ReactElement {
    const auth = useAuth()
    const navigate = useNavigate()
    const [searchParams] = useSearchParams()
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [isSubmitting, setIsSubmitting] = useState(false)

    const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault()
        setIsSubmitting(true)
        setError(null)
        try {
            await auth.signInWithPassword({ email, password })
            const uid = auth.currentUser?.uid ?? ''
            const token = await auth.getAccessToken()
            const result = await authService.cloudbaseLogin(
                { uid, provider: 'email', email },
                token.accessToken,
            )
            setCsrfToken(result.csrfToken)
            setUserInfo({ ...result.user, permissionKeys: result.permissions })
            navigate(safeRedirect(searchParams.get('redirect_to')))
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err))
        } finally {
            setIsSubmitting(false)
        }
    }

    return (
        <main className="flex min-h-screen items-center justify-center bg-background">
            <Card className="w-full max-w-sm">
                <CardHeader>
                    <CardTitle>登录管理后台</CardTitle>
                </CardHeader>
                <CardContent>
                    <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
                        <Input
                            type="email"
                            placeholder="邮箱"
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                            required
                        />
                        <Input
                            type="password"
                            placeholder="密码"
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            required
                        />
                        {error && <p className="text-sm text-destructive">{error}</p>}
                        <Button type="submit" disabled={isSubmitting}>
                            {isSubmitting ? '登录中...' : '登录'}
                        </Button>
                    </form>
                </CardContent>
            </Card>
        </main>
    )
}

export default function LoginPage(): ReactElement {
    const { ready: isReady } = useCloudBaseReady()
    if (!isReady) {
        return (
            <main className="flex min-h-screen items-center justify-center">
                <p className="text-muted-foreground">CloudBase 未配置，登录功能不可用</p>
            </main>
        )
    }
    return <LoginForm />
}
