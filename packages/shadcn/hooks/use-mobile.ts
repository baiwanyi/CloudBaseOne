import * as React from 'react'

const MOBILE_BREAKPOINT = 768

function subscribeToViewport(callback: () => void): () => void {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    mql.addEventListener('change', callback)
    return () => mql.removeEventListener('change', callback)
}

function getIsMobileSnapshot(): boolean {
    return window.innerWidth < MOBILE_BREAKPOINT
}

function getServerSnapshot(): boolean {
    return false
}

export function useIsMobile(): boolean {
    return React.useSyncExternalStore(subscribeToViewport, getIsMobileSnapshot, getServerSnapshot)
}
