# 外向屏 WebSocket 常驻服务

监听平台注入的 `PORT`，提供 `/ws` 长连接、`POST /state` 状态写入与 `GET /health`。

环境变量：
- `PORT`：平台注入监听端口
- `DISPLAY_INTERNAL_KEY`：状态写入 Bearer 密钥（长度 ≥ 32）
- `DISPLAY_ANON_TOKENS`：门店 ID 到匿名绑定令牌的 JSON 映射

断线重连时客户端携带 `version`，服务端仅在新版本更高时补发最新状态；推送内容经白名单过滤，禁止 openid/手机号等敏感字段。
