/**
 * 小程序终端入口：仅维护全局会话令牌读取，不在端侧保存任何内部密钥。
 * 复用约定：访问令牌由宿主登录后写入本地存储，业务请求统一经 utils/request 携带 Bearer。
 * 关键约束：TCP/BLE 设备能力需真机基础库支持，未登录时页面提示先完成身份绑定。
 */
App({
    globalData: {
        gatewayBase: 'https://cloudbaseone-d1goqvyky371438e7.service.tcloudbase.com',
    },
    onLaunch() {
        this.globalData.accessToken = wx.getStorageSync('accessToken') || ''
    },
})
