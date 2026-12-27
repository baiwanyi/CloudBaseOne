/**
 * 店员登录态门控组件：未登录时展示登录入口，已登录时展示店员姓名与退出入口。
 * 复用约定：调用 utils/staff-session 的 staffLogin/staffLogout，登录态变更经 behaviors/store 发布。
 * 关键约束：端侧不保存密钥；未绑定微信的店员由服务端返回明确提示。
 */
import { isStaffLoggedIn, staffLogin, staffLogout } from '../../utils/staff-session'

Component({
    data: { isLoggedIn: false, userName: '', message: '', isLoading: false },
    lifetimes: {
        attached() {
            this.refresh()
        },
    },
    methods: {
        refresh() {
            const staffUser = getApp().globalData.staffUser || wx.getStorageSync('staffUser') || {}
            this.setData({
                isLoggedIn: isStaffLoggedIn(),
                userName: staffUser.userName || '',
            })
        },
        async handleLogin() {
            this.setData({ isLoading: true, message: '' })
            try {
                await staffLogin()
                this.refresh()
                this.triggerEvent('loggedin')
            } catch (error) {
                this.setData({ message: error.message })
            } finally {
                this.setData({ isLoading: false })
            }
        },
        handleLogout() {
            staffLogout()
            this.refresh()
            this.triggerEvent('loggedout')
        },
    },
})
