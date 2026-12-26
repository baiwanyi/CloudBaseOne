# 外向屏 H5

面向顾客的独立展示终端，通过 WebSocket 接收 `cloudrun/display-ws` 推送的闲时/点单/支付三态与动态二维码。

访问参数：`/display/?tenantId=1&storeId=1&token=<匿名令牌>&wsHost=<CloudRun 主机>`。匿名令牌由 `DISPLAY_ANON_TOKENS` 配置，消息只含状态白名单字段，不含 openid 与手机号。
