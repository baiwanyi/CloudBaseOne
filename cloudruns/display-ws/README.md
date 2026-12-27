# 外向屏常驻 WebSocket 服务

监听平台注入的 `PORT`，提供 `/ws` 长连接、`POST /state` 状态写入与 `GET /health`，是外向屏页面运行时的唯一入口：连接建立时下发当前 `STATE` 与闲时 `PLAYLIST`，状态更新后向门店房间广播。

构建与部署统一由 `cbf` 管理：`pnpm run cloudbase:build` 生成 `.cloudbase/cloudruns/display-ws/`（ESM 单文件与 Dockerfile），`pnpm run cloudbase:verify` 自检，`pnpm run cloudbase:deploy` 经 `tcb cloudrun deploy` 发布（需先 `tcb login`）。

环境变量：
- `PORT`：平台注入监听端口
- `DISPLAY_INTERNAL_KEY`：状态写入 Bearer 密钥（长度 ≥ 32）
- `DISPLAY_ANON_TOKENS`：门店 ID 到匿名绑定令牌的 JSON 映射
- `CLOUDBASE_ENV_ID`、`CLOUDBASE_APIKEY`：经 RDB GATEWAY 读取 `display_playlist_public_get` 轮播配置；缺失时不下发 PLAYLIST，不影响状态通道
- `CLOUDBASE_REGION`（可选）：云开发环境地域

断线重连时客户端携带 `version`，服务端仅在新版本更高时补发最新状态；推送内容经白名单过滤，禁止 openid/手机号等敏感字段。
