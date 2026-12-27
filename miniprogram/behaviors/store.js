/**
 * 原生跨页状态订阅：以 getApp().globalData 为单一内存源，通过 Behavior 发布变更通知。
 * 复用约定：页面 onShow 订阅更新，购物车、场景上下文与响应式断点统一经此同步，不引入 MobX。
 * 关键约束：wx.setStorage 仅作持久化与离线队列，不作为实时状态源；监听器须在页面卸载时释放。
 */

const listeners = new Set()

export function getStore() {
    return getApp().globalData
}

export function setStoreValue(key, value) {
    const store = getStore()
    store[key] = value
    for (const listener of listeners) listener(key, value)
}

export function subscribeStore(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

export const storeBehavior = Behavior({
    lifetimes: {
        attached() {
            this._unsubscribeStore = subscribeStore((key, value) => {
                if (typeof this.onStoreChange === 'function') this.onStoreChange(key, value)
            })
        },
        detached() {
            if (typeof this._unsubscribeStore === 'function') this._unsubscribeStore()
        },
    },
})
