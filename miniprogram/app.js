/**
 * 小程序终端入口：注入构建期网关、初始化端侧监控、登录态 Promise 缓存与响应式断点。
 * 复用约定：globalData 为跨页单一内存源，经 behaviors/store 发布变更；登录态由 utils/scene 单一缓存管理。
 * 关键约束：端侧不保存任何内部密钥；scene_token 仅内存态；启动不阻塞首屏，预缓存首屏就绪后空闲触发。
 */
import { ENVIRONMENT, GATEWAY_BASE } from './config'
import { applyGatewayRoute } from './utils/request'
import { setStoreValue } from './behaviors/store'
import { installMonitor, reportSummary } from './utils/monitor'
import { installPrivacyListener } from './utils/privacy'
import { computeResponsive } from './utils/responsive'
import { ensureLoginSession } from './utils/scene'
import { registerStaffSessionRefresh } from './utils/staff-session'

App({
    globalData: {
        gatewayBase: GATEWAY_BASE,
        environment: ENVIRONMENT,
        accessToken: '',
        sceneCode: '',
        sceneToken: null,
        responsive: null,
        precache: {},
        loginReady: null,
    },
    onLaunch() {
        installMonitor()
        installPrivacyListener()
        registerStaffSessionRefresh()
        this.globalData.accessToken = wx.getStorageSync('accessToken') || ''
        const windowInfo = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
        setStoreValue('responsive', computeResponsive(windowInfo.windowWidth, windowInfo.windowHeight))
        this.globalData.loginReady = ensureLoginSession().catch(() => {
            reportSummary('login_failed', { requestId: 'login' })
            return null
        })
        const version = typeof wx.getAccountInfoSync === 'function'
            ? wx.getAccountInfoSync().miniProgram?.version || 'release'
            : 'release'
        applyGatewayRoute(version).catch(() => {})
        if (typeof wx.getBackgroundFetchData === 'function') {
            wx.getBackgroundFetchData({
                fetchType: 'pre',
                success: (result) => {
                    reportSummary('background_fetch', { size: (result.fetchedData || '').length })
                },
            })
        }
    },
})
