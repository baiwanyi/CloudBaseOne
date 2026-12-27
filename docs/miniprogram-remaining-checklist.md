# 小程序剩余事项执行清单

| 元数据 | 值 |
| --- | --- |
| 状态 | 待执行（代码开发已全部完成，剩余为配置、部署、硬件与手工复核） |
| 版本 | 1.0 |
| 日期 | 2026-12-27 |
| 适用范围 | `miniprogram/`、`cloudfunctions/*`、`packages/database/*`、`cloudrun/display-ws/`、`display/` |
| 依据 | `docs/miniprogram-development-plan.md` v1.11 §7.2/§8.1、`docs/acceptance-stage4.md` §10.3/§10.4、`docs/runbook.md`、`docs/guide-security.md` |
| 事实基线 | 118 文件 746 项自动化测试通过；20 个云函数构建与 `verify` 失败 0 项；线上迁移 `0136`–`0144` 已生效，受影响函数已分批部署；微信 AppID 与 `request` 合法域名已配置；G4 结论「仅可灰度，不得全量上线」 |

本清单是 `docs/acceptance-stage4.md` §10.3/§10.4 的可勾选执行视图，按「小程序与云端」「硬件与实体终端」分组；完成一项勾选一项并记录验收证据，不通过不得进入全量上线。按项目约定，界面与硬件效果由用户手工复核，AI 不生成截图、不启动预览服务。

---

## 一、小程序与云端部分（S1–S11）

- [ ] **S1 云端 `printer_config.store_id` 自动下发门店 TCP 前缀**：当前 `print_task_pending_with_scope` 已按 `printer_config.device_key` 解析 IP 前缀并下发 `allowedPrefixes`，端侧 `writeTcp9100` 已做双重校验；待实体打印机配置落地（H1）后完成真机联调并确认前缀一致。前置：H1；判据：打印页下发前缀与设备 IP 匹配且写入成功。
- [ ] **S2 店员 openid 绑定**：管理员在 Web 后台以 `system:user` 权限调用 `POST /auth/admin/mini-program/staff-bind`，入参 `{tenantUserId, openid}`，将店员微信 openid 绑定 `tenant_user`。前置：店员微信已授权 `getPhoneNumber`/`getLocation`；判据：小程序「店员登录」返回 12 小时 `t1.` 令牌并能访问收银/打印/离线端点。
- [ ] **S3 CloudRun 容器实例与外向屏三态长连接联调**：部署 `cloudrun/display-ws/`，配置 `DISPLAY_ANON_TOKENS`、`DISPLAY_INTERNAL_KEY`，联调 `display/` H5 与 `internal.display.push` / `public.display.state`。前置：S2；判据：在线心跳、主扫/被扫切换与支付成功驱动三态，按 `version` 补状态且消息不含 openid/手机号。
- [ ] **S4 灰度网关配置与切流回滚演练**：配置 `GRAY_GATEWAY_HOSTS`、`GRAY_VERSIONS`（未配置时不切流，端侧仅接受白名单域名）；由 `/service/public/gateway/route` 下发并按 0%→10%→50%→100% 演练。前置：S3、S8；判据：断流/异常可切回正式网关与上一稳定版本，无需重新提审。
- [ ] **S5 真实支付凭据与回调联调**：配置 `WECHAT_PAY_*`（含 `PAY_NOTIFY_URL`），联调微信支付回调、超时关单与退款原路回退；未配置时 A2 按设计返回 503，不接真实资金。前置：支付服务商资质与商户号绑定；判据：支付成功回调 ≤1s、幂等且金额差异 >0.01 元进人工审核。
- [ ] **S6 外部定时调度接入**：按 UTC 01:00 调用 `POST /jobs/internal/run`（`JOBS_INTERNAL_KEY`，超时 ≥15 秒、指数退避重试与失败告警），覆盖日聚合、积分过期与离线 sweep。前置：外部调度服务就绪；判据：CLS 按 `[Jobs]` 检索到成功记录与告警链路。
- [ ] **S7 静态协议正文发布**：在 Web 后台发布 `page_key=privacy|terms|about` 的已发布内容；小程序 `packages/mall/terms/index` 按服务端 AST 白名单渲染并支持同意/撤回。前置：运营提供合规文案；判据：协议页正常展示、同意/撤回写入 `member_consent`。
- [ ] **S8 CI 上传密钥与体积门禁**：配置 `MP_APPID`、`MP_PRIVATE_KEY_PATH` 与 IP 白名单（密钥不入库），执行 `pnpm mp:preview` / `pnpm mp:upload`。判据：`subPackageInfo` 主包 ≤2MB、单分包 ≤2MB、总包 ≤20MB，否则阻断发布。
- [ ] **S9 小程序端真机交互与界面复核**：覆盖基础库 2.12.0～3.5.0、隐私弹窗同意/拒绝/低版本三态、断点切换、预缓存命中率、P1 经营看板/积分/外卖视图、协议页与合规导出/注销流程、订阅消息授权三态（`ban` 不再提示）、DAILY_LOGIN 提示、收藏与浏览历史。前置：S2、S7、S11；判据：逐项通过/失败记录，不做截图。
- [ ] **S10 性能压测、灾备演练与 M4 门禁复验**：按 `docs/runbook.md` 执行 API P95 ≤500ms、首屏 ≤2s、回调 ≤1s 压测，快照恢复演练（`OPS_SNAPSHOT_KEY` + `OPS_RESTORE_TOKEN` 双确认）、安全自检表与四组 Code Review 自检表归档。前置：S5、S6；判据：M4 门禁全绿，方可解除「仅可灰度」。
- [ ] **S11 订阅消息模板配置**：在 `notify_template_config` 配置 `channel=SUBSCRIBE` 且 `provider_template_id` 非空的模板，`/service/public/notify/templates` 下发后小程序会员中心/订单页可授权并回传 `accept/reject/ban` 三态。前置：微信公众平台订阅消息模板申请；判据：三态写 `mini_subscribe_consent`，`ban` 后本地不再提示。

## 二、硬件与实体终端部分（H1–H6）

- [ ] **H1 门店打印机配置与网络落地**：按门店在 `printer_config` 配置 `store_id`、`protocol`、`device_key`（IP:端口），确认 TCP 9100 设备位于门店局域内网段且 IP 前缀与 S1 下发一致。前置：实体打印机与门店局域网；判据：设备 IP 可达且前缀匹配。
- [ ] **H2 TCP 9100 小票打印真机验证**：每票 `ESC @` 初始化、局域内网段 + 门店前缀校验、失败 3 次退避重试（1s 起、上限 4s、指数退避 + 抖动）。判据：自动成功率 ≥98%、重复打印 0、补打完成率 ≥95%、延迟 ≤3 秒。前置：H1、S1。
- [ ] **H3 BLE 杯贴机真机验证**：`wx.setBLEMTU` 协商后按 `MTU-3` 分包、未协商回退 20 字节按序串行写入；连接状态机 `IDLE→SCANNING→CONNECTING→SERVICES→WRITING→CLOSED`、1s/2s/4s 退避重连、蓝牙/位置权限与隐私授权同步。判据：自动成功率 ≥98%。前置：S2、S9。
- [ ] **H4 打印中断与补打审计真机验证**：切后台 5 秒网络中断延后到下次前台补打、不在后台误报失败；手动补打写 `print_task_record(is_reprint=true)` 独立审计且不覆盖原幂等键。判据：补打审计可查、重复打印 0。前置：H2、H3。
- [ ] **H5 离线降级硬件链路真机验证**：健康检查连续失败 3 次判定、500 SKU 快照、50 单上限草稿、租户自有收款码展示、本地手动打印、加密凭证（单笔 ≤2 / 整体 ≤100）、`client_event_id` FIFO 补录与异常三态、店长核对 + 财务复核转正式单、24h sweep。判据：恢复后幂等补录无重复入账，异常三态转人工。前置：H1、S2、S9。
- [ ] **H6 外向屏实体屏与门店网络联调**：配合 S3 的 CloudRun 实例，验证实体屏在线心跳、主扫/被扫切换与支付成功驱动三态、按 `version` 补状态且消息不含 openid/手机号。前置：S3、H1。

---

## 三、推荐执行顺序与依赖

1. **配置底座**：S2（店员绑定）→ S7（协议正文）、S11（订阅模板）、S8（CI 密钥）、S5（支付凭据）、S6（外部调度）、S4（灰度配置）。
2. **硬件落地**：H1（打印机配置）→ S1（门店前缀真机确认）→ H2 / H3 → H4；并行 S3（CloudRun）→ H6（外向屏实体屏）。
3. **端云联调与复核**：S9（真机交互与界面复核，依赖 S2/S7/S11）与 H5（离线降级硬件链路）。
4. **门禁解除**：S10（压测、灾备演练、M4 复验，依赖 S5/S6 及上述全部通过）→ 解除「仅可灰度」结论。

## 四、配置与凭据核对

| 项 | 状态 | 说明 |
| --- | --- | --- |
| `WECHAT_MINI_APP_ID` / `WECHAT_MINI_APP_SECRET` | 已配置 | 本地 `.env`（不入库）+ `auth`/`scene`/`service`/`order`/`product`/`marketing`/`logistics`/`payment` 的 `envKeys` |
| `TERMINAL_SESSION_KEY` | 已生成 | 本地 `.env`（不入库）+ 5 个云函数 `envKeys`，店员 HMAC 12 小时令牌 |
| `OFFLINE_CREDENTIAL_KEY` | 已生成 | 本地 `.env`（不入库）+ `service` `optionalEnvKeys`，离线凭证加密 |
| `WECHAT_PAY_*`、`PAY_NOTIFY_URL` | 待配置 | S5；真实资金链路前必须就绪 |
| `GRAY_GATEWAY_HOSTS`、`GRAY_VERSIONS` | 待配置 | S4；未配置时不切流 |
| `DISPLAY_ANON_TOKENS`、`DISPLAY_INTERNAL_KEY` | 待配置 | S3；CloudRun 实例环境变量 |
| `MP_APPID`、`MP_PRIVATE_KEY_PATH` | 待配置 | S8；CI secret + IP 白名单，禁止入仓 |
| `JOBS_INTERNAL_KEY`、`JOBS_ALLOWED_CIDRS` | 已有模板 | S6；外部调度凭据与来源白名单 |
| 静态协议正文 `page_key=privacy|terms|about` | 待发布 | S7；Web 后台内容管理 |

## 五、常用命令速查

```bash
pnpm run test                 # 全量单元测试（基线 118 文件 746 项）
pnpm run typecheck            # 类型检查
pnpm run lint                 # ESLint（基线 0 error）
pnpm run build                # Web 前端构建
pnpm run cloudbase:build      # 构建 20 个云函数
pnpm run cloudbase:verify     # 产物自检
pnpm run cloudbase:deploy --only <函数名>   # 按修改函数分批部署
pnpm run mp:check             # 小程序 npm 构建与配置就绪检查
pnpm run mp:preview           # 体验版预览（需 S8）
pnpm run mp:upload            # 上传发布（需 S8）
```

## 变更记录

| 版本 | 日期 | 变更内容 |
| --- | --- | --- |
| 1.0 | 2026-12-27 | 依据 `docs/acceptance-stage4.md` §10.3/§10.4 整理可勾选的剩余事项清单：小程序与云端 S1–S11、硬件与实体终端 H1–H6、推荐执行顺序、配置凭据核对与命令速查 |
