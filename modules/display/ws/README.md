# 顾客外向屏

挂在主应用 CloudBase 静态托管站点的免登录页面，仅建立一条到 `modules/display/cloudrun` 常驻服务的 WebSocket 连接，同时接收 `STATE`（闲时/点单/支付三态与动态二维码）与 `PLAYLIST`（闲时轮播配置）。

访问参数：`/ws/<storeId>?tenantId=1&token=<匿名令牌>&wsHost=<CloudRun 主机>`。匿名令牌由 `DISPLAY_ANON_TOKENS` 配置，`wsHost` 限本站或 CloudBase 域名白名单；消息只含状态与媒体白名单字段，不含 openid 与手机号。

配置管理在内容管理分组 `/content/display/ads`；云函数写入状态时经 `DISPLAY_WS_HOST` 与 `DISPLAY_INTERNAL_KEY` 转发到常驻服务的 `POST /state` 统一广播。
