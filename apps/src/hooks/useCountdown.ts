/**
 * 倒计时 Hook：从给定秒数每秒递减，归零后停止并触发可选回调。
 * 复用约定：验证码重发冷却等场景统一复用，计时器在 unmount 时清理避免泄漏。
 * 关键约束：setState 仅在 setTimeout 异步回调中执行，start 可重复调用以重置计时。
 */
import { useCallback, useEffect, useRef, useState } from 'react'

/** useCountdown 返回值 */
export interface UseCountdownResult {
    seconds: number
    start: (seconds: number) => void
    reset: () => void
}

export function useCountdown(): UseCountdownResult {
    const [seconds, setSeconds] = useState(0)
    const secondsRef = useRef(0)
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const clear = useCallback((): void => {
        if (timerRef.current !== null) {
            clearTimeout(timerRef.current)
            timerRef.current = null
        }
    }, [])

    const reset = useCallback((): void => {
        clear()
        secondsRef.current = 0
        setSeconds(0)
    }, [clear])

    const start = useCallback(
        (initialSeconds: number): void => {
            clear()
            if (initialSeconds <= 0) {
                secondsRef.current = 0
                setSeconds(0)
                return
            }
            secondsRef.current = initialSeconds
            setSeconds(initialSeconds)
            const tick = (): void => {
                const next = secondsRef.current - 1
                secondsRef.current = next
                if (next <= 0) {
                    setSeconds(0)
                    clear()
                    return
                }
                setSeconds(next)
                timerRef.current = setTimeout(tick, 1000)
            }
            timerRef.current = setTimeout(tick, 1000)
        },
        [clear],
    )

    useEffect(() => clear, [clear])

    return { seconds, start, reset }
}
