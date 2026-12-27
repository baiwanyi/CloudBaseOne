# 阶段 4 验收单

> 所属方案：[微边商户运营平台开发方案](development-plan-merchant-platform.md)。阶段 4（周期四，第 21–29 周）覆盖收银主链路、桌台点单、打印、外向屏、离线降级、分级同步、外卖接入、`jobs` 定时任务与全链路验收，门禁为 M4。

## 1. 元数据

| 项目 | 内容 |
| --- | --- |
| 阶段 | 阶段 4（收银主链路 + 外设 + 全链路验收） |
| 门禁 | M4（第 29 周末） |
| 验收日期 | 2026-12-26 |
| 实施批次 | 0.101–0.109 |
| 部署环境 | `cloudbaseone-d1goqvyky371438e7` |
| 云函数数量 | 20 个（含 `jobs` 事件函数） |

## 2. 验收范围与方法

- **范围**：任务 4.1–4.9 的云端数据模型、RPC 幂等、云函数守卫、Web 管理页与线上冒烟；实体硬件、小程序客户端、CloudRun WebSocket 与真实外卖渠道依赖单独标记。
- **方法**：静态单测 + SQL 迁移冒烟（线上真实执行并清理测试数据）+ HTTP 网关冒烟 + 构建产物自检。
- **证据来源**：`__tests__/stage4-acceptance.test.ts`、各域专项测试、`docs/development-plan-merchant-platform.md` 变更记录与 `.codebuddy/memory/2026-12-26*.md`。

## 3. 自动化命令结果

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `pnpm run typecheck` | 通过 | TypeScript 严格模式，无类型错误 |
| `pnpm run lint` | 0 error / 14 warning | 14 条为既有 React Hook 依赖警告 |
| `pnpm run test` | 100 文件 / 625 项通过 | 含本阶段全链路验收用例 |
| `pnpm run build` | 通过 | Web 后台构建成功 |
| `pnpm run cloudbase:build` | 20 个函数 | 产物构建完成 |
| `pnpm run cloudbase:verify` | 20 个函数，失败 0 项 | 产物自检通过 |

## 4. 任务验收明细

| # | 任务 | 核心产出 | 结果 |
| --- | --- | --- | --- |
| 4.1 | 收银台 | `0075/0076`；被扫/主扫应付试算、角色折扣与抹零权限、超限店主二次授权、Web 收银台 | 通过：SQL 冒烟试算 1705 分、超限需授权与双人授权；5 条端点 401 守卫 |
| 4.2 | 桌台点单与合单 | `0077/0078`；桌台状态、开台、加菜扣库存、合单迁移明细、未结算禁清台、预约时段、Web 桌台页 | 通过：SQL 冒烟覆盖开台/加菜/合单/清台/预约；7 条端点 401 守卫 |
| 4.3 | 打印链路 | `0079/0080`；打印机配置、模板版本、任务幂等与内容快照、回执与补打审计；`cloudfunctions/terminal/` 11 条端点（含会话鉴权业务端点）、Web 打印页与 `miniprogram/` TCP 9100/BLE 端侧代码 | 云端与端侧代码通过：SQL 冒烟覆盖快照脱敏、失败重试与补打审计；实体设备写入待真机验证 |
| 4.4 | 外向屏 | `0081/0082`；匿名 token 绑定与版本化状态；`cloudrun/display-ws` 常驻 WebSocket 服务与 `display/` 三态 H5 | 代码与编译通过：白名单过滤、按 version 补状态、H5 已托管至 `/display/`；CloudRun 容器实例部署待环境就绪 |
| 4.5 | 离线降级收银 | `0081/0082`；`client_event_id` 幂等补录、异常三态与处理；`/service/business/offline/*` 会话端点与小程序离线队列页 | 云端与端侧代码通过：离线补录幂等与处理；断网真机与补录对账模板待验证 |
| 4.6 | 分级数据同步 | `0081/0082`；STRONG/DELAYED/READONLY 三级事件入队与状态查询 | 云端底座通过：分级事件入队；本地批量同步客户端未实现 |
| 4.7 | 外卖接入 | `0081/0082`、`0083`；手工录入、唯一键幂等、日终对账模板与 `/service/admin/takeout/reconcile` | 云端底座通过：手工录入幂等、对账差额计算线上冒烟通过；真实渠道回调验签待凭据就绪 |
| 4.8 | `jobs` 定时任务 | `cloudfunctions/jobs/`；日聚合、预估、积分与券过期、离线补录扫描五项任务与失败隔离；`POST /jobs/internal/run`（`JOBS_INTERNAL_KEY` 鉴权），info 级路径摘要 | 函数与 HTTP 端点通过：无凭据 401、错凭据 401、带密钥 200 且五项任务全成功；外部定时调度服务待接入 |
| 4.9 | 全链路测试与上线 | 本验收单与 `__tests__/stage4-acceptance.test.ts` | 云端自动化通过；真机/性能/灾备演练待硬件与压测环境就绪 |

## 5. M4 门禁核对

| 门禁项 | 要求 | 结果 |
| --- | --- | --- |
| 收银主链路可用 | 被扫/主扫、应付试算与权限校验 | 通过（应付试算与二次授权云端闭环） |
| 打印与外向屏真机通过 | 约定硬件与网络下 TCP/BLE 与 WS 真机验证 | **未通过**：小程序工程与 CloudRun WS 服务已就绪，实体打印机/杯贴机与 CloudRun 容器实例待验证 |
| 全链路压测达标 | API P95 ≤ 500ms、首屏 ≤ 2s、回调 ≤ 1s | **未执行**：待压测环境与真实支付回调 |
| 安全自检表全部通过 | 防注入、幂等、双人分离、敏感字段脱敏 | 云端通过；硬件与渠道侧待补 |
| 部署脚本与 Runbook 齐备 | 部署脚本固化与灾备演练 | 部署脚本与 `docs/runbook.md` 已交付；灾备演练待全量环境就绪 |

## 6. 安全与数据核验

- 新增六张业务表全部启用 `ENABLE + FORCE ROW LEVEL SECURITY` 与 `tenant_isolation`；函数 `SECURITY DEFINER`、固定 `search_path`、`REVOKE PUBLIC` 仅授 `service_role`。
- 收银二次授权与售后审核均强制申请人与审批人分离；打印任务按 `(tenant_id, order_id, print_type)` 幂等，小票内容快照不含收货手机号，设备密钥仅向内部终端任务下发。
- 外向屏匿名 token 不含 openid/手机号；离线补录与外卖手工订单按唯一键幂等；测试产生的业务数据均在冒烟后清理。

## 7. 遗留项与阻塞

> 以下五项均为暂记录项，依赖外部调度平台、容器环境、硬件真机或压测环境。

1. **外部定时调度器**：CBF 环境不支持 timer 触发器且 `pg_cron` 扩展安装权限不足；`jobs` 已重建为 HTTP 函数并提供内部执行端点 `POST /jobs/internal/run`（`JOBS_INTERNAL_KEY` 鉴权，线上冒烟通过），需由外部调度服务按日调用该端点。
2. **小程序实体终端真机验证**：`miniprogram/` 已建 TCP 9100 小票、BLE 20 字节分包写入与离线队列页，端侧不硬编码密钥；需提供真实 AppID、会话令牌及实体打印机/蓝牙杯贴机完成真机验证。
3. **外向屏 CloudRun 实例**：`cloudrun/display-ws/` 服务与 `display/` H5 已实现并编译/托管，需部署 CloudRun 容器并配置 `DISPLAY_ANON_TOKENS` 与 `DISPLAY_INTERNAL_KEY` 后完成长连接联调。
4. **外卖真实渠道**：日终对账模板已就绪，渠道回调验签、OAuth/推送待凭据就绪后接入。
5. **性能压测与灾备演练**：`docs/runbook.md` 已交付；API P95、首屏、回调时延压测与真机灾备演练待全量环境就绪后执行。

## 8. 结论与后续建议

**结论：阶段 4 云端闭环实现完成，但 M4 门禁因硬件真机、CloudRun 容器实例、外部调度接入与压测/灾备项未满足，判定为「仅可灰度，不得全量上线」。** 建议优先接入 `POST /jobs/internal/run` 外部调度并部署 CloudRun 容器实例，再完成小程序实体终端与真机压测，最后执行 M4 复验。

## 9. 参考来源

- [阶段 3 验收单](acceptance-stage3.md)
- [开发方案与变更记录](development-plan-merchant-platform.md)
- [打印方案](plan/04-端与场景方案/打印方案.md)
- [外向屏方案](plan/04-端与场景方案/外向屏方案.md)
- [离线降级收银方案](plan/04-端与场景方案/离线降级收银方案.md)

---

## 10. 小程序阶段验收单（G4，周期四）

依据 `docs/miniprogram-development-plan.md` v1.11 §7.2 与 §12.8 逐项核对；自动化用例逐项列出通过/失败，硬件与真机项单列待复核。

### 10.1 自动化用例（逐项）

| 用例 | 结果 |
| --- | --- |
| `__tests__/miniprogram-phase4-terminal.test.ts`：手动补打注入操作人并调用 `print_task_reprint` | 通过 |
| `__tests__/miniprogram-phase4-terminal.test.ts`：非法任务编号返回 400 | 通过 |
| `__tests__/miniprogram-phase4-terminal.test.ts`：健康检查返回健康态并透传租户 | 通过 |
| `__tests__/miniprogram-phase4-terminal.test.ts`：草稿状态、同步草稿与审批调用对应 RPC | 通过 |
| `__tests__/miniprogram-phase4-terminal.test.ts`：分级同步推送与状态查询按租户与 `sync_level` 校验 | 通过 |
| `__tests__/miniprogram-phase4-terminal.test.ts`：同步非法级别与非法审批状态返回 400 | 通过 |
| `__tests__/miniprogram-phase4-ui.test.ts`：终端 3 页在 `app.json` 注册且文件齐备 | 通过 |
| `__tests__/miniprogram-phase4-ui.test.ts`：终端页面仅经 `services`、端侧零密钥 | 通过 |
| `__tests__/miniprogram-phase4-ui.test.ts`：收银台三档断点、1-Tap、扫码与店主二次授权 | 通过 |
| `__tests__/miniprogram-phase4-ui.test.ts`：离线降级 9 项能力与异常三态 | 通过 |
| `__tests__/miniprogram-phase4-ui.test.ts`：打印页仅执行 `RECEIPT`/`CUP_LABEL` 且无明文手机号 | 通过 |
| `__tests__/miniprogram-phase4-ui.test.ts`：TCP 局域内网段校验与每票 ESC @ 初始化 | 通过 |
| `__tests__/miniprogram-phase4-ui.test.ts`：TCP 失败退避重试 3 次 | 通过 |
| `__tests__/miniprogram-phase4-ui.test.ts`：BLE 按 20 字节分包按序写入 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：终端 12 条路由与五段守卫 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：离线补录 `client_event_id` 幂等与会话守卫 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：终端工程配置与打印/离线页面齐备 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：端侧不硬编码任何内部密钥 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：商城页面经 `services/` 分层接入 | 通过 |
| `__tests__/terminal-miniprogram.test.ts`：外卖日终对账模板与运维 Runbook 齐备 | 通过 |
| `__tests__/miniprogram-phase4-staff.test.ts`：0088/0139 逐字一致与 FORCE RLS / 函数授权 | 通过 |
| `__tests__/miniprogram-phase4-staff.test.ts`：HMAC 会话签发校验与篡改/过期拒绝 | 通过 |
| `__tests__/miniprogram-phase4-staff.test.ts`：终端守卫回填身份与 403/503/401 错误码 | 通过 |
| `__tests__/miniprogram-phase4-staff.test.ts`：双守卫按 `t1.` 前缀区分终端与 Web 会话 | 通过 |
| `__tests__/miniprogram-phase4-staff.test.ts`：未绑定 403 与绑定店员签发不含敏感信息令牌 | 通过 |
| `__tests__/miniprogram-phase4-staff.test.ts`：微信登录码无效归一为 401 | 通过 |
| `__tests__/miniprogram-phase4-staff.test.ts`：凭据缺失 503 与管理绑定端点权限校验 | 通过 |

### 10.2 构建与线上验证（逐项）

| 门禁命令 / 线上冒烟 | 结果 |
| --- | --- |
| `pnpm run typecheck` | 通过 |
| `pnpm run lint`（0 error，14 项既有 warning） | 通过 |
| `pnpm exec eslint -c miniprogram/eslint.config.mjs miniprogram` | 通过 |
| `pnpm run test`（118 文件 746 项） | 通过 |
| `pnpm run build` | 通过 |
| `pnpm run cloudbase:build` / `cloudbase:verify`（20 函数，失败 0 项） | 通过 |
| `pnpm run mp:check` | 通过 |
| `pnpm run cloudbase:deploy --only service` / `--only terminal` / `--only auth` / `--only order` / `--only product` | 通过，路由保持 |
| 线上 `/service/business/offline/health`、`/business/sync/status`、`/terminal/business/print/reprint` 等 5 个端点冒烟 | 401 `AUTH_MISSING`，守卫生效 |
| 线上迁移 `20261227160400_terminal_staff`（0139） | 通过，落库校验 |
| 线上 `/auth/public/mini-program/staff-login` 冒烟 | 无效登录码返回 401 `WECHAT_LOGIN_INVALID`，凭据与微信 API 连通 |
| 线上迁移 `20261227160600_offline_approve`（0141）与 `service` 部署 | 通过，落库校验，路由保持 |
| 线上 `/service/public/gateway/route`、`/public/mini-program-code/get`、`/internal/display/push` 冒烟 | 200 `gatewayBase:null`、400 `PARAMS_INVALID`、401 `AUTH_MISSING`，守卫生效 |
| `service` 部署与 `/service/public/mini/{dashboard,credit,takeout/reconcile}` 冒烟 | 三个端点均返回 401 `AUTH_MISSING`，会话守卫生效 |
| 线上迁移 `20261227160700_mall_stock_state`（0142）、`product` 与 `service` 部署 | 通过；`/product/public/mall/stock-state` 返回 200 三态且无库存数字，`/service/public/display/state` 返回 401 `AUTH_MISSING` |
| 线上迁移 `20261227161000_printer_store_scope`（0143）、`20261227161100_subscribe_consent`（0144）与 `terminal`/`service` 部署 | 通过；`/service/public/notify/templates` 200 返回空模板清单（运营配置后下发），`/service/public/notify/subscribe-record` 400 `PARAMS_INVALID` |
| `product` 部署与 `/product/public/mall/{daily-login/claim,favorite/list,view-history/list}` 冒烟 | 均返回 400 `PARAMS_INVALID`，顾客态守卫生效 |

### 10.3 剩余项目（小程序与云端部分）

以下均为代码已就绪或仅需环境配置/手工复核的小程序与云端事项，按完成条件逐项推进。

| # | 项 | 状态 | 完成条件与依据 |
| --- | --- | --- | --- |
| S1 | 云端 `printer_config.store_id` 自动下发门店 TCP 前缀 | 通过（待真机联调） | `print_task_pending_with_scope` 已从 `printer_config.device_key` 解析 IP 前缀，`/terminal/business/print/pending` 下发 `allowedPrefixes`；实体打印机配置见 H1 |
| S2 | 店员 openid 绑定 | 待操作 | 管理员在 Web 后台以 `system:user` 权限调用 `/auth/admin/mini-program/staff-bind`，将店员微信 openid 绑定到 `tenant_user`；之后小程序「店员登录」可签发 12 小时终端令牌 |
| S3 | CloudRun 容器实例与外向屏三态长连接联调 | 待部署 | 部署 `cloudrun/display-ws/` 并配置 `DISPLAY_ANON_TOKENS`、`DISPLAY_INTERNAL_KEY`，联调 `display/` H5 与 `internal.display.push` / `public.display.state` 三态联动 |
| S4 | 灰度网关配置与切流回滚演练 | 待配置 | 配置 `GRAY_GATEWAY_HOSTS`、`GRAY_VERSIONS`（未配置时不切流），由 `/service/public/gateway/route` 下发并在端侧白名单校验；按 0%→10%→50%→100% 演练切流与回滚 |
| S5 | 真实支付凭据与回调联调 | 待配置 | 配置 `WECHAT_PAY_*`（含 `PAY_NOTIFY_URL`），联调支付回调、超时关单与退款原路回退；未配置时 A2 按设计返回 503，不接真实资金 |
| S6 | 外部定时调度接入 | 待接入 | 由外部调度按 UTC 01:00 调用 `POST /jobs/internal/run`（`JOBS_INTERNAL_KEY`，超时 ≥15 秒、指数退避重试与失败告警），覆盖日聚合、积分过期与离线 sweep |
| S7 | 静态协议正文发布 | 待运营 | 在 Web 后台发布 `page_key=privacy|terms|about` 的已发布内容；小程序 `packages/mall/terms/index` 按服务端 AST 白名单渲染并支持同意/撤回 |
| S8 | CI 上传密钥与体积门禁 | 待配置 | 配置 `MP_APPID`/`MP_PRIVATE_KEY_PATH` 与 IP 白名单（密钥不入库），执行 `pnpm mp:preview` / `pnpm mp:upload` 并校验 `subPackageInfo` 主包 ≤2MB、单分包 ≤2MB、总包 ≤20MB |
| S9 | 小程序端真机交互与界面复核 | 待复核 | 覆盖基础库 2.12.0～3.5.0、隐私弹窗同意/拒绝/低版本三态、断点切换、预缓存命中率、P1 看板/积分/外卖视图、协议页与合规导出/注销流程；按约定由用户手工复核，不做截图 |
| S10 | 性能压测、灾备演练与 M4 门禁复验 | 待复核 | 按 `docs/runbook.md` 执行 API P95 ≤500ms、首屏 ≤2s、回调 ≤1s 压测，快照恢复演练、安全自检表与四组 Code Review 自检表归档 |
| S11 | 订阅消息模板配置 | 待运营 | 在 `notify_template_config` 配置 `channel=SUBSCRIBE` 且 `provider_template_id` 非空的模板，`/service/public/notify/templates` 下发后小程序会员中心/订单页可授权并回传 `accept/reject/ban` 三态 |

### 10.4 剩余项目（硬件与实体终端部分）

以下均依赖实体设备、门店网络或真机环境，由用户手工执行并记录结果，AI 不生成截图或启动预览服务。

| # | 项 | 状态 | 完成条件与验收指标 |
| --- | --- | --- | --- |
| H1 | 门店打印机配置与网络落地 | 待配置 | 按门店在 `printer_config` 配置 `store_id`、`protocol`、`device_key`（IP:端口），确认 TCP 9100 设备位于门店局域内网段且 IP 前缀与 S1 下发一致 |
| H2 | TCP 9100 小票打印真机验证 | 待复核 | 每票 `ESC @` 初始化、局域内网段 + 门店前缀校验、失败 3 次退避重试（1s 起、上限 4s、指数退避 + 抖动）；自动成功率 ≥98%、重复打印 0、补打完成率 ≥95%、延迟 ≤3 秒 |
| H3 | BLE 杯贴机真机验证 | 待复核 | `wx.setBLEMTU` 协商后按 `MTU-3` 分包、未协商回退 20 字节按序串行写入；连接状态机 `IDLE→SCANNING→CONNECTING→SERVICES→WRITING→CLOSED`、1s/2s/4s 退避重连、蓝牙/位置权限与隐私授权同步；自动成功率 ≥98% |
| H4 | 打印中断与补打审计真机验证 | 待复核 | 切后台 5 秒网络中断延后到下次前台补打、不在后台误报失败；手动补打写 `print_task_record(is_reprint=true)` 独立审计且不覆盖原幂等键 |
| H5 | 离线降级硬件链路真机验证 | 待复核 | 健康检查连续失败 3 次判定、500 SKU 快照、50 单上限草稿、租户自有收款码展示、本地手动打印、加密凭证（单笔 ≤2 / 整体 ≤100）、`client_event_id` FIFO 补录与异常三态、店长核对 + 财务复核转正式单、24h sweep |
| H6 | 外向屏实体屏与门店网络联调 | 待复核 | 配合 S3 的 CloudRun 实例，验证实体屏在线心跳、主扫/被扫切换与支付成功驱动三态、按 `version` 补状态且消息不含 openid/手机号 |

### 10.5 合规阻断项（PIPL，逐项）

| 用例 / 线上验证 | 结果 |
| --- | --- |
| `__tests__/miniprogram-phase4-compliance.test.ts`：0089/0140 逐字一致与四项函数授权 | 通过 |
| `__tests__/miniprogram-phase4-compliance.test.ts`：单独同意与撤回按服务端顾客身份留痕 | 通过 |
| `__tests__/miniprogram-phase4-compliance.test.ts`：数据导出与会员注销强制按服务端归属执行 | 通过 |
| `__tests__/miniprogram-phase4-compliance.test.ts`：非法同意类型 400 与导出不存在 404 | 通过 |
| `__tests__/miniprogram-phase4-compliance.test.ts`：协议页 AST 渲染与会员中心导出/注销入口 | 通过 |
| `__tests__/miniprogram-phase4-cloudapi.test.ts`：0090/0141 逐字一致与双人复核/sweep 函数授权 | 通过 |
| `__tests__/miniprogram-phase4-cloudapi.test.ts`：服务端获取 token 并生成小程序码且不暴露令牌 | 通过 |
| `__tests__/miniprogram-phase4-cloudapi.test.ts`：凭据缺失 503 与外向屏推送内部密钥守卫 | 通过 |
| `__tests__/miniprogram-phase4-cloudapi.test.ts`：灰度版本命中下发白名单域名、未命中返回 null | 通过 |
| `__tests__/miniprogram-phase4-cloudapi.test.ts`：离线凭证加解密与单笔 ≤2 / 整体 ≤100 上限 | 通过 |
| `__tests__/miniprogram-phase4-p1.test.ts`：看板聚合日统计、预估与告警按租户过滤 | 通过 |
| `__tests__/miniprogram-phase4-p1.test.ts`：积分简版与外卖对账按租户和日期读取 | 通过 |
| `__tests__/miniprogram-phase4-p1.test.ts`：外卖对账非法日期返回 400 | 通过 |
| `__tests__/miniprogram-phase4-p1.test.ts`：P1 页面注册与仅经 `services` 访问 | 通过 |
| `__tests__/miniprogram-phase4-p1.test.ts`：打印页后台中断延后到前台补打 | 通过 |
| `__tests__/miniprogram-phase4-p1.test.ts`：BLE MTU 协商分包与未协商回退 20 字节 | 通过 |
| `__tests__/miniprogram-phase4-final.test.ts`：0091/0142 逐字一致与库存三态函数授权 | 通过 |
| `__tests__/miniprogram-phase4-final.test.ts`：按 `spuId` 返回三态且不暴露库存数字 | 通过 |
| `__tests__/miniprogram-phase4-final.test.ts`：店员态会话上报外向屏三态与非法状态 400 | 通过 |
| `__tests__/miniprogram-phase4-final.test.ts`：TCP 门店网段白名单校验 | 通过 |
| `__tests__/miniprogram-phase4-final.test.ts`：预约自取/外向屏/库存三态已接入端侧 | 通过 |
| `__tests__/miniprogram-phase4-d1d2.test.ts`：0092/0143 逐字一致且函数仅授 service_role | 通过 |
| `__tests__/miniprogram-phase4-d1d2.test.ts`：业务待打端点按门店配置下发 `allowedPrefixes` | 通过 |
| `__tests__/miniprogram-phase4-d1d2.test.ts`：0093/0144 逐字一致、FORCE RLS 与函数授权 | 通过 |
| `__tests__/miniprogram-phase4-d1d2.test.ts`：模板白名单公开读取与三态按顾客身份留痕 | 通过 |
| `__tests__/miniprogram-phase4-d1d2.test.ts`：非法状态 400、无效令牌 401 与 ban 不再提示 | 通过 |
| `__tests__/miniprogram-phase4-p2.test.ts`：DAILY_LOGIN 按服务端固定活动码幂等领取 | 通过 |
| `__tests__/miniprogram-phase4-p2.test.ts`：收藏切换/列表与浏览记录/查询按顾客归属 | 通过 |
| `__tests__/miniprogram-phase4-p2.test.ts`：非法引用类型 400、无效令牌 401 | 通过 |
| `__tests__/miniprogram-phase4-p2.test.ts`：首页登录提示、详情收藏/浏览与发现页历史接入 | 通过 |
| 线上迁移 `20261227160500_miniprogram_compliance`（0140） | 通过，落库校验 |
| `product` 部署与 `/product/public/mall/{consent/upsert,consent/list,data/export,account/anonymize}` 冒烟 | 400 `PARAMS_INVALID`，参数守卫生效 |

说明：静态协议页按 `page_key` 经服务端受信任节点白名单 AST + `rich-text` 渲染；手机号单独同意/撤回在地址与接龙页留痕；数据可携带性导出仅含本人白名单且不含 openid；注销匿名化覆盖 `customer`、`customer_address`、`orders.address_snapshot` 与 `after_sale_order.reason`。协议正文需由运营在 Web 后台发布 `page_key=privacy|terms|about` 的已发布内容。

**G4 结论**：周期四代码、A5 店员态登录、PIPL 合规阻断项、A11 云调用代理与外向屏推送、A12 离线凭证加密与双人复核、灰度网关下发端点、P1 经营看板/积分/外卖对账/外向屏三态/预约自取与库存三态视图、TCP 门店网段白名单、BLE MTU 协商与后台延后补打、线上迁移与部署及自动化门禁通过；并补齐打印机门店前缀下发、订阅消息授权三态回传与方案 §2.2 两项 P2 增强（DAILY_LOGIN 登录提示、收藏与浏览历史）；剩余项目按 §10.3（小程序与云端部分 S1–S11）与 §10.4（硬件与实体终端部分 H1–H6）拆分跟踪，按 M4 门禁判定**仅可灰度，不得全量上线**。
