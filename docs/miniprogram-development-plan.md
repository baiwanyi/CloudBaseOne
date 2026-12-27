# 小程序开发方案（微信原生小程序 + TDesign）

| 元数据 | 值 |
| --- | --- |
| 状态 | 实施方案（v1.11 周期二落地启动与渠道口径对齐） |
| 版本 | 1.11 |
| 日期 | 2026-12-27 |
| 适用范围 | `miniprogram/` 及其依赖的 `cloudfunctions/*`、`packages/database/*`、`modules/*`、`docs/runbook.md` |
| 规划基准 | `docs/plan/` v1.44（38 模块 / 16 函数规划 / 四周期开发计划）、`docs/development-plan-merchant-platform.md`、`docs/acceptance-stage1.md`～`acceptance-stage4.md`、`docs/guide-security.md`、`docs/logging.md`、`docs/runbook.md` |
| 事实来源 | 以 `cloudbaseone` 当前代码实际实现为准；文档与代码冲突时以代码为准并在 §1.4、§5.4 显式裁决 |
| 范围口径 | 承接规划中全部由小程序端承载的 P0/P1 能力，按总体四周期交付；小程序端约 18 人·天，分摊于周期二～四（第 7–29 周） |

适用对象：小程序端开发、云函数接口联调、真机测试、安全评审与运维团队。

---

## 目录

- [1. 项目背景与目标](#1-项目背景与目标)
- [2. 功能模块划分](#2-功能模块划分)
- [3. 页面结构与交互流程](#3-页面结构与交互流程)
- [4. 数据结构设计](#4-数据结构设计)
- [5. 接口需求说明](#5-接口需求说明)
- [6. 开发阶段划分与时间安排](#6-开发阶段划分与时间安排)
- [7. 测试与验收标准](#7-测试与验收标准)
- [8. 上线与维护计划](#8-上线与维护计划)
- [9. 风险、阻塞与暂记录台账](#9-风险阻塞与暂记录台账)
- [10. 证据索引](#10-证据索引)
- [11. 预缓存设计（Precache）](#11-预缓存设计precache)
- [12. 平板横屏与 PC 端自适应适配](#12-平板横屏与-pc-端自适应适配)
- [变更记录](#变更记录)

---

## 1. 项目背景与目标

### 1.1 背景

`cloudbaseone` 是承载多租户商户运营平台的单一仓库，采用「CloudBase 云函数 + PostgreSQL（RLS）+ 微信原生小程序 + Web 后台 + 外向屏 H5」形态。源码含 19 个云函数目录（18 个 HTTP + 1 个 event `auditor`；`cloudbase:build` 产物 20 个）、schema 至 `0084`、migrations 至 `0135`、100 个测试文件 / 625 项用例；四个阶段验收单见 `docs/acceptance-stage1.md`～`acceptance-stage4.md`。当前 M4 判定为「云端闭环实现完成，但硬件真机、CloudRun 容器实例、外部调度接入与压测/灾备未满足，**仅可灰度，不得全量上线**」（`docs/acceptance-stage4.md:75`）。

微信小程序承担三类职责：① **顾客侧 L1 轻量商城**；② **门店实体终端**（收银、桌台点单、TCP 9100 小票、BLE 杯贴、离线降级）；③ **运营增长入口**（代理商入网与业绩、收款接龙、商户主页与专属报价、客服与订阅消息）。当前 `miniprogram/` 已有 5 页（商城首页、商品详情、结算、打印、离线补录），网关域名硬编码、`appid` 仍为 `touristappid`、未接入 TDesign，顾客身份与支付公开端点存在缺口，属于「云端底座基本就绪、端侧待补齐」状态。

### 1.2 目标

| 维度 | 目标 |
| --- | --- |
| 业务目标 | 按 38 模块规划承接小程序端全部 P0/P1 能力：L1 商城闭环、门店收银与终端、代理商/接龙/预拉取/通知/客服等增长入口 |
| 技术目标 | 微信原生小程序 + TDesign；V4 四字段包络；服务端重算金额与库存；租户与顾客身份由服务端推导；端侧零密钥；幂等键完备 |
| 质量目标 | 核心链路真机通过；公开接口字段白名单与 PIPL 合规生效；API P95 ≤ 500ms、首屏 ≤ 2s、回调 ≤ 1s；打印自动成功率 ≥98%、BLE 分包按序写入 |
| 交付目标 | 单一 AppID 不拆分，主包承载收银核心页、运营能力独立分包按需加载；按总体周期二/三/四分批交付 4/8/8 共 20 页 |
| 多端目标 | 同一套代码覆盖手机竖屏、平板横屏与 PC 桌面端：断点驱动布局切换，交互按设备转译且功能集合不删减；详见 §12 |

### 1.3 现状基线（以代码为准）

| 项 | 当前代码事实 | 位置 |
| --- | --- | --- |
| 云函数 | 源码 19 个目录：18 HTTP + 1 event（`auditor`）；`cloudbase:build` 产物 20 个；Web 函数统一监听 `0.0.0.0:9000`，V4 包络 `{requestId, code, message, result}` 由 `cloudfunctions/*/lib/response.ts` 与 `packages/http/api-response.ts` 封装 | `cloudfunctions/*/function.config.ts`、`lib/response.ts`、`docs/development-plan-merchant-platform.md:66,93` |
| `jobs` | **HTTP 函数** `POST /jobs/internal/run`（非 timer），CBF 不支持 timer 且 PG 无 `pg_cron` 权限，需外部调度 UTC 01:00 调用，超时 ≥15 秒、指数退避重试与失败告警 | `cloudfunctions/jobs/function.config.ts:4,13`、`docs/runbook.md:14-25` |
| 数据库 | schema 至 `0084`、migrations 至 `0135`；线上 51 张 `cbos` 表中 49 张启用 `ENABLE + FORCE RLS`，`tenant` 与 `schema_migrations` 为系统表例外；**运行态表 owner 与 `service_role` 具 `rolbypassrls=true`**，跨租户隔离当前依赖云函数显式 `tenant_id` 过滤 | `packages/database/{schema,migrations}/`、`docs/acceptance-stage1.md:55,81-82`、`docs/guide-security.md:75,198` |
| 小程序页面 | 5 页：`pages/mall/{home,detail,checkout}`、`pages/print/print`、`pages/offline/offline`；首页已实现关键词搜索、分类筛选与终端入口，结算页已实现试算预览、提交订单与清空 `mallCart` | `miniprogram/app.json`、`pages/mall/home/home.js:47-92`、`pages/mall/checkout/checkout.js:47-72` |
| 小程序配置 | `appid: "touristappid"`、`libVersion: 3.5.0`、`urlCheck: false`、`style: "v2"`、无 npm 依赖；**`style: "v2"` 与 TDesign 冲突须移除**，`app.wxss` 全局 `button { background:#2563eb }` 亦须清理；目标态接入 `tdesign-miniprogram` | `miniprogram/project.config.json`、`app.json:15`、`app.wxss` |
| 请求层 | `wx.request` 原生 POST，固定 5s 超时；网关域名硬编码；`post` 带 Bearer、`postPublic` 免令牌；目标态改为构建期注入网关地址，并协同 `wx.checkSession` 续期 | `miniprogram/utils/request.js`、`app.js` |
| 开放能力与索引 | 现有 5 页仅用 `wx.request`/`wx.scanCode`/TCP/BLE；未定义 `getPhoneNumber`、`chooseAvatar`/`type="nickname"`、`wx.requestSubscribeMessage` 调用时机；`sitemap.json` 未限制多租户业务页索引 | `miniprogram/sitemap.json`、`pages/**/*.js` |
| 设备能力 | TCP 9100 小票 + BLE 20 字节分包按序写入，成功/失败均回执；**`print.js:19` 明文输出 `snapshot.receiverPhone`，与 `docs/acceptance-stage4.md:60`「小票内容快照不含收货手机号」冲突，须整改** | `miniprogram/utils/printer.js`、`pages/print/print.js:19` |
| 离线队列 | 本地 `offlineQueue` 按 `client_event_id` 补录，成功后才出队；断网真机与补录对账模板待验证 | `miniprogram/pages/offline/offline.js`、`docs/acceptance-stage4.md:41` |
| 端侧幂等 | `checkout.js:8-11` 的 `orderNo` 为时间戳 + 4 位随机整数，存在同毫秒碰撞风险；`home.js:26` 绑定场景码时未清除 `mallCart` 与 `mallCustomerId`；购物车行未绑定 `sceneCode`/门店标识 | `miniprogram/pages/mall/{checkout,home,detail}/*.js` |
| 自动化与真机 | 已有 6 项静态结构/契约/密钥扫描用例（`__tests__/terminal-miniprogram.test.ts`）；**无真机记录、页面交互用例与压测报告**；`miniprogram/` 原生 JS 被 ESLint 排除 | `__tests__/terminal-miniprogram.test.ts`、`docs/acceptance-stage4.md:52-53,68`、`docs/development-plan-merchant-platform.md:493` |
| 合规现状 | `docs/guide-security.md:242-255` 明确隐私政策页、用户协议页、单独同意与撤回机制、数据可携带性接口、GDPR/PIPL 专项代码及 DOMPurify 均**不存在**；`retention_policy` 仅为公开元信息字符串；规划定义的 `identity_link` 表在当前数据库与云函数中亦**未落地** | `docs/guide-security.md:242-255`、`cloudfunctions/options/lib/presets.ts:28`、`packages/database/schema/`、`docs/plan/04-端与场景方案/Web端方案.md:186` |

### 1.4 口径裁决（按规划与代码实践确定）

| # | 决策项 | 最终口径 | 落地方式 | 依据 |
| --- | --- | --- | --- | --- |
| 1 | UI 方案 | **明确使用 `tdesign-miniprogram`**，微信原生小程序 + TDesign 组件库 | `miniprogram/package.json` 声明稳定版依赖；开启 npm 支持并执行「构建 npm」生成 `miniprogram_npm/`（不手工维护）；页面 `usingComponents` 按需引入，统一主题变量与卡片样式，现有 5 页按同规范改造 | `docs/plan/06-工程规范与计划/开发计划.md` 技术栈 |
| 2 | 顾客身份来源 | 按规划走 `openid → customer → tenant_id` 服务端推导，扫码同时签发一次性 `scene_token`（5 分钟、绑 openid、仅一次）；跨租户同一 openid 产生多条 `customer` 记录，不自动合并 | 复用 `/member/internal/customer/resolve、upsert` 下沉为公开身份端点（A1）；结算/下单/地址/售后/订单查询一律由服务端上下文推导 `customer_id`，移除前端传 `customerId` 的过渡实现 | `docs/plan/04-端与场景方案/小程序端能力.md:40,122`、`Web端方案.md:172-177` |
| 3 | 网关地址配置 | **默认网关构建期注入 + 灰度路由运行时下发**：去除源码硬编码域名，默认网关与 Web 侧 `VITE_API_URL`/`VITE_API_BASE` 及云函数 `envKeys` 一致；灰度环境网关由服务端按小程序 `version` 与 openid 白名单下发，端侧仅接受白名单域名，支持不重新提审的切流与回滚 | 部署脚本/CI 按环境生成 `miniprogram/config.js`（默认网关，不入库、无默认回退值）；`request.js` 启动时读取默认网关，并由服务端环境路由端点下发灰度网关且做域名白名单校验后覆盖内存态 | `docs/framework.md:199,225-236`、`docs/development-plan-merchant-platform.md:48`、§6.4 |
| 4 | 真实 AppID 与支付资质 | 按总计划 **M1（第 1–6 周）启动申请**，P0 前完成 AppID 与合法域名配置；资质未到位先做契约与 mock，不接真实资金；G2 支付门禁以真实资质到位为条件 | 按 `docs/development-plan-merchant-platform.md` §1.2 环境/资质确认单建立分域清单并跟踪回执；同步申请支付宝 ISV、美团服务商、物流助手与订阅消息凭据 | `docs/development-plan-merchant-platform.md:47,48` |
| 5 | 功能范围口径 | **承接规划中全部由小程序端承载的 P0/P1 能力**（含代理商入网、收款接龙、数据预拉取、店员建档、售后模板、收银台、离线降级完整能力），不再把平台级代理商体系误归为商城 L2 非目标；仅排除商城域 L2 专属玩法与规划明确非目标 | 按 §2.1/§2.2 分核心与可选，按 §6 总体周期二/三/四交付 4/8/8 页 | `docs/plan/03-功能模块设计/00-模块设计索引.md`、`docs/plan/04-端与场景方案/运营增长能力.md:9-165` |
| 6 | 端点形态与调用方式 | 以代码为准：路径式 `POST` + `wx.request` 访问云函数 HTTP 网关 + V4 四字段包络；物流/客服/小程序码等云调用能力经云函数服务端代理，端侧不持密钥 | 03 模块设计中的 `public.*/business.*/admin.*/internal.*` 为 RPC 名，§5.2/§5.3 给出与代码路径的映射及待补项 | `cloudfunctions/*/routes/shared.ts`、`docs/framework.md:212-217` |
| 7 | 订单渠道与短码注册表 | 渠道：以代码与数据库为准 `channel ∈ {POS, DELIVERY, MALL, COLLECTION}`，接龙支付成功生成 `COLLECTION` 订单，已同步修订总计划裁决 6；短码：以 `scene_code.code` 全局唯一为解析权威，`mini_program_code` 为生成台账 | 小程序端只按短码解析结果跳转，不传 `tenant_id`；支付/客服/接龙回调按单据反查租户 | `cloudfunctions/order/routes/fields.ts:20,60`、`cloudfunctions/scene/routes/public.ts`、`packages/database/schema/0064_collection_quote_domain.sql:9` |
| 8 | 排期与门禁承接 | 小程序 18 人·天按总体周期二 2.5 / 周期三 8 / 周期四 7.5 分摊（第 7–29 周），不另起 9 周独立排期；承接 M1–M4 门禁及 M4「仅可灰度，不得全量上线」结论 | §6.3 列门禁承接与当前状态；工时偏差 >20% 重排后续范围；契约未冻结不进入功能开发、联调未通过不进入验收 | `docs/development-plan-merchant-platform.md:141-147,174-176,201-203,229-231,255-257,340-342` |
| 9 | 小程序工程与 UI 规范 | 遵循 `/wechat-miniprogram` 与 `/tdesign-miniprogram` 规范：`app.json` 移除 `style: "v2"`；`project.config.json` 配置 `packNpmManually` 与 `packNpmRelationList` 并构建 npm、勾选编译 ES5；基础库下限 `^2.12.0`（TCP 打印 ≥2.18.0）；不用不存在的 `t-card` | 详见 §3.1 工程配置、组件与样式规范，§7.1 真机兼容范围与 §7.2 G2 门禁 | 微信官方文档、`tdesign-miniprogram` 快速开始与组件清单 |
| 10 | 开源参考与采纳边界 | 借鉴 TDesign 官方零售模板、通用模板与 CloudBase 官方示例的**工程配置与分层**，不引入任何外部业务代码；不采纳官方模板的 `custom-tab-bar`、固定 4 tab、`sitemap allow *`、发票页与 mock 服务 | 详见 §3.1 与 §10.1 逐项采纳/不采纳清单及许可证边界 | `Tencent/tdesign-miniprogram-starter-retail`（MIT）、`TDesignOteam/tdesign-miniprogram-starter`（MIT）、`TencentCloudBase/awesome-cloudbase-examples`、`docs/plan/06-工程规范与计划/开源参考与对比分析.md` |
| 11 | 端云交付与可观测策略 | 微信隐私授权同步前置；`miniprogram-ci` 自动化构建与上传；端侧异常采集；**跨页状态采用原生 `globalData` + `Behavior` 订阅，不引入 MobX**；灰度以「默认网关构建期注入 + 服务端按 `version`/openid 白名单下发灰度网关 + 云函数蓝绿环境」实现，**不新增端云兼容层** | 详见 §3.1、§5.1、§6.4、§7.3、§8.2 | 微信《小程序隐私协议开发指南》、`miniprogram-ci` 官方文档、`ruochuan12/mini-ci`、腾讯云开发持续交付案例 |
| 12 | 预缓存口径 | **自研轻量三级预缓存（内存 L1 + Storage L2 + 文件 L3），不引入第三方缓存库**；仅缓存页面静态配置、不可变接口数据与云存储图片；与 C2 预拉取共用清单与版本失效信号，价格/库存/订单/支付/敏感数据一律不缓存；启动不阻塞首屏，首屏渲染后空闲分批预取 | 详见 §11 预缓存设计 | 微信官方分包预下载/数据预拉取/Storage 规范、Workbox（precache + `maxEntries`/`maxAgeSeconds` + StaleWhileRevalidate）、`tuax/tua-storage`（`syncFn` 读取模型） |
| 13 | 平板横屏与 PC 适配 | 显式开启 `resizable: true` 与 `pageOrientation: "auto"`，采用 **TDesign `t-row`/`t-col` 24 份栅格 + WXSS `@media` + `<match-media>` + `Page.onResize`**；断点对齐 768/992/1200/1920px；PC 使用默认导航栏（大屏模式不支持自定义导航栏），功能集合不删减、交互按设备转译 | 详见 §12 平板横屏与 PC 端自适应适配 | 微信《大屏适配指南》《PC 小程序接入指南》《小程序大屏适配设计指南》、官方 `miniprogram-demo` 的 `packageExtend/pages/adapt/*`、TDesign 布局栅格与断点系统 |

---

## 2. 功能模块划分

按 `docs/plan/03-功能模块设计/00-模块设计索引.md` 的 38 模块与 `docs/plan/04-端与场景方案/小程序端能力.md` 的端侧职责划分。

### 2.1 核心功能（P0，上线必备）

| 编号 | 模块 | 功能要点与关键规则 | 依赖云端能力 |
| --- | --- | --- | --- |
| C1 | 场景入口与租户解析（4.5/4.36） | 解析 `MALL`/`MERCHANT_HOME`/`CUSTOMER_QUOTE`/`AGENT_SCENE`/`COLLECTION` 五类短码；停用或活动过期统一「无效场景」；服务端签发一次性 `scene_token`，前端不传 `tenant_id`；独立部署额外断言 `tenant_id` 等于环境配置 | `/scene/public/code/resolve`、A1 |
| C2 | 数据预拉取（4.17） | 启动时一次调用拉取 `categories/products/scene/cartCount/userInfo/notifications/configs/banners`（≤8 模块、≤1MB、TTL 300s、100 次/分钟/用户），返回 `sceneToken`；`is_preload=true` 的 Banner/公告/首页模块进入预拉取；服务端缓存 Key `prefetch:{tenant_id}:{scene_code_hash}:{user_hash}:{modules_hash}`，变更 5 秒内失效；**端侧 `prefetchCache` 仅缓存不可变模块（`categories/banners/configs/homePageModules`），`products/cartCount/userInfo/notifications` 每次实时取，避免旧价**；匿名调用 `public.prefetch` 时 `cartCount/userInfo/notifications` 返回零值/空数组，登录后重新拉取；端侧不可变模块的持久化、淘汰与失效由 §11 预缓存统一承载 | `/dashboard/admin/prefetch`（待补公开/店员态，A9） |
| C3 | 商城首页、分类检索与详情（4.2/4.22/4.26/4.27） | 首页模块注册表 7 项（`banner/notice/categories/new_products/recommend/hot_sale/menu`）、Banner ≤5、公告有效期与已读去重、4 列菜单跳转白名单；`page_key` 静态页（`about/privacy/terms`）与售后模板 Markdown 由服务端编译为受信任节点白名单 AST，小程序以 `rich-text` 受控节点渲染（**不使用 DOMPurify，WXML 无 DOM**）；两级分类树（≤500 节点）；商品详情展示售后说明、规格、价格（基准/会员/分类，不含专属价）、库存三态 | `/product/public/mall/*`、`/content/public/mini-program/items`、`/content/public/announcements`、A10 |
| C4 | 购物车、地址与运费（4.1/4.7） | 单门店本地购物车（仅存 `skuId/quantity` 与展示字段，绑定 `sceneCode`/门店标识）；地址列表/默认/新增/删除、手机号单独同意弹窗；手机号优先 `<button open-type="getPhoneNumber">` 快速验证并由服务端解密/绑定，拒绝授权时允许手工输入且留痕；运费模板按首重/续重或固定，服务端计算 | `/product/mall/address/*`、A3 |
| C5 | 统一结算与下单（4.7/4.19–4.21） | 价格优先级（专属价仅报价页命中、每 SKU 只命中一种价格）；优惠叠加顺序 `商品金额 → 单品折扣 → 整单折扣 → 券 → 积分 → 抹零`（会员价/分类价属价格层级，抹零仅抹角分且受租户配置）；服务端重算金额、库存与运费，`orderNo` 幂等键，写 `address_snapshot` 与 `order_item` 快照 | `/order/public/mall/checkout`、`/order/public/mall/order/create` |
| C6 | 支付与订单状态（4.7/4.8） | 微信 JSAPI 调起支付 + 支付状态轮询；订单七态 `PENDING_PAY→PENDING_SHIP→SHIPPED→COMPLETED`（及 `CANCELLED/REFUNDING/REFUNDED`）、CAS `WHERE status=:current` 与非法跳跃拒绝；30 分钟未支付取消、发货后 15 天自动签收、完成后 7 天售后期；顾客取消与确认收货 | A2、`/payment/public/status`、`/order/public/status` |
| C7 | 售后最小集（4.7/4.27） | 仅「仅退款」与「退货退款」；申请（`(tenant_id, order_id, type)` 幂等、7 天售后期、凭证上传）→ 审核（申请人与审批人分离）→ 原路退款 → 回退券/积分/储值三条账本；拒绝退款按 `from_status` 还原；退款佣金冲正 | A3、`/order/after-sale/*`、A10 |
| C8 | 文件上传（4.4） | 店长选图：`business.file.uploadToken(module, md5, ext)` → 直传云存储 → `admin.file.record`；Magic Bytes + 扩展名双检、单文件 ≤10MB、签名 URL 15 分钟、批量 ≤10 失败回滚、`file_relation` 引用追踪与被引用禁删 | `/service/file/upload-token、record、signed-url`、A10 |
| C9 | 收银台（4.7/4.19） | `channel=POS` 被扫/主扫、商品点选与会员价/分类价、应付试算、单品/整单折扣与抹零上限、超出上限店主二次授权、预估可销售杯数；收银员/店长/店主角色权限由服务端校验；**按 §12.8 参考 Square/TranzoPOS/客如云成熟 POS 范式，基于 TDesign 组件与 Design Token 实现 1-Tap 收银流、手机/平板横屏/PC 三档自适应布局与现代视觉，断点切换保留订单草稿与扫码态，硬件执行限移动/平板终端** | `/order/pos/checkout/preview`、`/pos/policy/*`、`/pos/authorization/*`、A5 |
| C10 | 桌台点单与合单（4.7） | 桌码扫码、开台、加菜、合单（`main_order_id`）、清台、预约自取时段（只记录期望时间，不改支付时机与状态机，不触发物流） | `/order/tables/*`、A5 |
| C11 | 店员扫码录入与分类维护（4.1/4.2） | `wx.scanCode` 仅带出 `barcode`，名称/价格/规格手工填写（不查外部库、不引入 OCR）；`store_manager` 维护两级分类树与图标、`cashier` 只读选品 | `/product/products/upsert`、`/product/categories/*`、A5 |
| C12 | 打印链路（4.33） | 支付回调生成 `print_task`（`(order_id, print_type)` 幂等）；任务状态机 `待推送→已推送→已打印/失败/待补打`；TCP 9100 小票（局域内网段校验，每票以 `initialize()` 等价操作重置打印机与编码器状态、输出 `Uint8Array`）与 BLE 杯贴（20 字节分包按序写入，蓝牙/位置权限）；BLE 连接状态机 `IDLE→SCANNING→CONNECTING→SERVICES→WRITING→CLOSED`，连接失败按 1s/2s/4s 指数退避最多 3 次，有效载荷以协商 MTU 减 3 字节 ATT 头为准、未协商时回退 20 字节并按序串行写入；TCP 失败重试 3 次（初始 1s、上限 4s、指数退避 + 抖动），仍失败转待补打；手动补打独立审计不覆盖幂等键；后台 5s 中断延后到下次前台补打；小票不打印 openid/完整手机号；**`print_type='MALL_ORDER'` 不生成小程序打印任务，商城订单凭证由 Web 浏览器原生打印** | `/terminal/business/print/{pending,report}`、A11 |
| C13 | 离线降级收银（4.34） | 9 项能力：健康检查连续失败 3 次判定（非仅网络状态）、500 SKU 本地快照、50 单上限草稿、租户自有收款码（不计平台支付流水）、本地 TCP/BLE 手动打印、加密凭证（单笔 ≤2/整体 ≤100）、`client_event_id` FIFO 补录、异常三态 `AWAITING_CONFIRM/PRICE_MISMATCH/STOCK_CONFLICT`、顶部降级横幅；不可用能力显式提示；店长核对+财务复核到账后转正式单，对账 sweep 分片+最久未检查优先 | `/service/business/offline/*`、A5/A12 |
| C14 | 收款接龙（4.9） | `COLLECTION` 短码解析活动信息并发 `scene_token`；参与者填姓名/手机号（`<button open-type="getPhoneNumber">` 或手工输入）/尺码/数量（不传金额与 `tenant_id`），限购与库存同事务校验（已支付+未超时待支付）；内容安全检测后才进入支付；支付成功同事务生成 `orders(channel=MALL)` 业务来源；30 分钟超时释放占用；本人报名记录查询 | A7 |
| C15 | 代理商入网与业绩（4.6） | `AGENT_SCENE` 短码解析；小程序内申请入网（openid 由云端推导，前端不传）、5 步入驻引导（`IDENTITY/CONTRACT/PAYOUT/GUIDE/DONE`，7 天超时关闭）、审核结果订阅消息、业绩/佣金/结算单/提现状态查看、二级下线（`tier≤2`）、90 天客户保护期；身份证与收款账户加密存储、前端不回显 | A8 |
| C16 | 小程序通知（4.12） | 在用户点击交互中调用 `wx.requestSubscribeMessage`，模板 ID 由服务端按租户下发，`res[tmplId]` 的 `accept/reject/ban` 三态回传云端（`accept` 允许发送、`reject` 记 `SKIPPED` 不算失败、`ban` 记 `BANNED` 不再提示且不重试）；消息发送由服务端按业务事件幂等触发，不由端侧直接请求发送；服务通知点击回访订单/接龙页；仅服务通知不做营销骚扰；发送失败 3 次指数退避进失败队列且不阻塞主链路；同用户同场景每日 ≤5 条 | 云端 `/service/notify/*`、A11 |
| C17 | 智能客服（4.13） | 双入口：① 商品页/订单页/会员中心/专属报价页 `<button open-type="contact">` 微信客服入口，经 `scene_token` 固化 `openid+conversation_id+tenant_id`（无 scene 兜底：订单归属 > `customer.openid` > `TENANT_UNKNOWN`）；② 站内客服会话页采用 TDesign AI Chat 组件（`t-chat-list`、`t-chat-message`、`t-chat-sender`、`t-chat-loading` 等）对接 `/service/public/cs/session/open`、`/message/append`；三级路由 FAQ→AI→人工，AI 低置信度/敏感操作转 `WAITING_HUMAN`；小程序只读展示题库与命中统计 | `/service/public/cs/session/open、message/append`、A11 |
| C18 | 小程序管理展示（4.26） | Banner ≤5、公告按 `user_group+有效期` 且同用户不重复弹窗、4 列菜单、首页模块注册表 7 项、静态页 `page_key` 受信任节点白名单 AST 渲染（不使用 DOMPurify）；跳转目标白名单；图片 URL 同步 `file_relation` | `/content/public/mini-program/items`、`/announcements`、A10 |

### 2.2 可选功能（P1/P2，按阶段裁剪）

| 编号 | 模块 | 功能要点与关键规则 | 依赖云端能力 |
| --- | --- | --- | --- |
| O1 | 会员中心（4.18/4.20/4.21） | 等级成长值与权益、积分获取/过期/抵现明细、储值充值/消费/退款与余额、券领取/核销/叠加规则、会员权益卡购买入口、历史订单、会员注销与地址/售后快照匿名化；头像昵称通过 `<button open-type="chooseAvatar">` 与 `<input type="nickname">` 采集（拒绝授权可跳过）；店员侧会员识别卡片（等级/积分/券/历史摘要/常用商品，不展示完整手机号） | `/member/*`、`/product/mall/address/*`、A3/A5 |
| O2 | 商品评价与搜索发现（4.22/4.23） | 确认收货后评价（1–5 星、≤2000 字、≤9 图）、7 天后追评一次、敏感词命中进待审核；搜索页关键词/分类/品牌/属性/价格筛选、联想与热词、收藏、浏览历史；收银条码搜索 | `/product/public/reviews/list`、A10 |
| O3 | 内容运营与审核联动（4.24/4.25） | 展示生效运营位与档位广告（服务端按套餐档位注入，前端不判断档位）；评价/接龙/客服提交内容由业务云函数调用 `internal.audit.check` 双向检测，命中不回显敏感词原文，审核服务不可用进待审核；风控告警只生成 `risk_alert` 不自动冻结资金 | `/content/public/ads`、A10 |
| O4 | 经营情况看板（4.11/4.35） | 店铺经营状态（OPEN/CLOSED/ABNORMAL、变更幂等/原因/历史/心跳）、库存健康（A/B/C/D 等级、90 天滞销、缺货预警、`stock_alert`「已补货」跳转、预估可销售）、综合分析（`today/7d/30d/custom` ≤366 天、成本/毛利/毛利率）、预估与分析（`low/expected/high`、五类预警、历史 <7 天 `INSUFFICIENT_DATA`、偏差原因小程序只读）；窄屏卡片式 + Canvas 轻量图表 + 下拉刷新 | `/dashboard/admin/{stats,forecast,prefetch}`、A5 |
| O5 | 会员/商户专属页（4.36） | `MERCHANT_HOME` 商户档案（电话拨号、关注/客服渲染）与橱窗（仅 RETAIL/MEMBER 价），`CUSTOMER_QUOTE` 专属商品与专属价（优先级最高）；报价 `discount_policy` 两策略下券与积分规则、不支持积分抵现、未授权券/积分显式拒绝；停用或过期提示失效且不返回业务数据 | `/marketing/public/merchant/profile、quote/get` |
| O6 | 租户积分（Credits）简版视图（4.28–4.30） | 与 Web 统一视图：`available/frozen/expiring_soon/breakdown/recent_ledger`（最近 20 笔）；80/50/20% 预警订阅消息；`STRICT/DEGRADED/GRACE` 不足策略反馈；`DAILY_LOGIN` 登录后提示「今日已领 +100 积分」（幂等键 `tenant_id+campaign_id+period_key`，失败不阻断登录） | `/credit/admin/{balance,campaignList,ledger/list}`、A5 |
| O7 | 外向屏状态联动（4.32） | 展示端由 `display/` H5 + `cloudrun/display-ws/` 承载；收银小程序上报在线心跳、主扫/被扫切换与支付成功驱动三态、动态二维码带订单号；推送按 `version` 补状态，消息不含 openid/手机号 | A5、A11 |
| O8 | 分级数据同步（4.37） | 强一致（订单/支付/库存/退款/券积分核销/会员识别）立即提交；可延迟（扫码录入草稿、报价维护草稿、操作日志、浏览/搜索记录）本地暂存按 5/10/15/30 分钟批量同步，`onShow`/`onHide`/网络恢复补触发；界面「待同步 N 条」；冲突以服务端为准，价格/金额差异不自动覆盖转人工 | `/service/business/sync/*`（待补）、A12 |
| O9 | 订阅到期提醒与续费入口（收费模式） | 到期前 30/7/1 天及当天、宽限期每 3 天最多 2 次订阅消息；幂等键 `tenant_id+subscription_id+notice_type+scheduled_date`；失败重试一次；小程序仅承接通知与跳转 Web 续费入口 | `/content/public/pricing/plans`、A11 |
| O10 | 外卖与对账查看（4.31） | 外卖手工录入与日终对账差异只读展示；真实渠道 OAuth/回调以凭据就绪为前提 | `/service/admin/takeout/reconcile`、A5 |
| O11 | 预约自取时段与库存三态（小程序端能力 §7） | 商户后台配置时段与开始时间，服务端校验有效性；仅记录期望取货时间；库存三态「充足/即将售罄/售罄」由服务端下发，不暴露具体库存数字、端侧不缓存、重新进入强制刷新、售罄置灰不可下单 | `/product/public/mall/*` |
| O12 | 静态内容与协议页（4.26） | 按 `page_key` 渲染关于我们/隐私政策/服务条款与帮助文章；隐私政策与单独同意/撤回机制须先由云端补齐 | `/content/public/terms`、`/content/public/help/article`、A10 |
| O13 | 分享与来源追踪（4.5） | `onShareAppMessage`/`onShareTimeline` 分享卡片携带 `scene` 全局短码（不含租户信息与价格），进入时写 `scene_visit_log`；停用或过期码展示统一失效引导页，不返回任何业务数据 | `/scene/public/code/resolve`、`/marketing/public/scene/visit` |

### 2.3 明确非目标

- **商城域 L2 专属玩法**：商城 DIY 装修器、拼团/秒杀/砍价、虚拟商品/卡密、商城分销与佣金、发票、H5/APP 多端发布、跨店商品搜索（`docs/plan/01-产品与需求/小程序商城能力规划.md:13`）。注意：平台级代理商体系（4.6）与场景值分销（4.5）属于核心功能 C1/C15，不在此排除范围。
- **三级及以上分销**（传销风险）、单笔一+二级佣金合计 > 商品实付 50%（`docs/plan/04-端与场景方案/代理商与订单结算完整方案.md:17,147`）。
- **完整离线收银**：仅有限离线降级草稿用于故障应急；PDA/扫码枪/钱箱、多门店调拨与货盘诊断、AI 入库/AI 引流/AI 模特、秒杀/拼团/砍价/直播（`docs/plan/01-产品与需求/竞品对标.md:30-35`）。
- **外向屏展示与商城凭证打印**：外向屏三态由 `display/` H5 + `cloudrun/display-ws/` 承载；商城订单凭证与电子面单由 Web 浏览器原生打印，不驱动门店外设（`docs/plan/04-端与场景方案/打印方案.md:13,18`）。
- **租户积分域非目标**：不调六档价格/周期/补差、不引入 GPL/AGPL 计费代码、不做积分转现金/提现/跨租户转让、不把存量型配额积分化（`docs/plan/04-端与场景方案/租户积分计费改造方案.md:92-98`）。
- **无网络加载小程序**：小程序无网络时无法加载，离线降级只处理已加载后的云函数不可用场景（`docs/plan/03-功能模块设计/4.34-离线降级收银模块详细设计.md:27,156`）。

### 2.4 身份与权限边界

| 身份 | 来源 | 允许访问 | 禁止访问 |
| --- | --- | --- | --- |
| 小程序顾客 | `openid → customer → tenant_id`（A1 落地后由服务端推导） | `public.*` 公开端点、本人地址/订单/售后/评价/收藏 | `admin.*`、`internal.*`、其他顾客数据 |
| 代理商 | 小程序 `open_id` 业务身份，非 RBAC、不写 `tenant_user` | `business.agent.apply/resolve/dashboard`、`admin.agent.onboarding` 本人部分 | `admin.agent.audit/withdrawAudit` 等后台审核 |
| 门店员工 | 小程序店员登录态 → `tenant_user → tenant_id` → `{module}:{action}` 权限码；打印实际 `product:update`，离线提交/列表实际 `notify:update`/`notify:read`，经营看板 `dashboard:view` | `business.*` 收银/打印/离线/同步、经营看板（按角色裁剪） | 跨租户数据、管理员配置 |
| Web 后台用户 | CloudBase Auth `uid → tenant_user → tenant_id` | `admin.*` 管理与审核 | 与小程序顾客/代理商身份互相登录或提权 |

角色裁剪矩阵：`tenant_owner` 全租户概览与经营收支；`store_manager` 本店待办/成交/库存健康/商品建档/分类维护/打印机配置/经营状态切换；`cashier` 本店收银、订单、会员查询与补打（只读商品与待办、无综合分析入口）；`finance` 跨店收支与退款统计只读、离线补录审批；`support` 只读。**当前代码与 `packages/database/schema/` 均无 `identity_link` 表**（仅 `docs/plan/04-端与场景方案/Web端方案.md:186` 有建模定义），A1 落地后顾客与后台身份按 `tenant_id + openid / uid` 字段与角色守卫显式隔离；若需引入 `identity_link`，须另立迁移与 schema 同步，不得假定其已存在。

---

## 3. 页面结构与交互流程

### 3.1 工程目录与导航结构

沿用单一 AppID、不拆分小程序（`docs/plan/01-产品与需求/小程序拆分评估.md:7,11,51-53`）；采用**分包加载**并统一路径口径：**主包 `pages/` 仅保留已实现的 5 页**（`pages/mall/{home,detail,checkout}`、`pages/print/print`、`pages/offline/offline`，保持原路径不动）与扫码入口；**所有新增页一律放 `packages/{mall,terminal,growth,business}/`**，由 `app.json` 的 `subpackages` 声明，§3.2 页面路径与此一致。`preloadRule` 仅在 Wi-Fi 下且单分包 ≤2MB 时预下载（进入商城首页预下载 `mall`、扫码进入终端预下载 `terminal`），并设 `lazyCodeLoading: "requiredComponents"` 按需注入（借鉴 `Tencent/tdesign-miniprogram-starter-retail` 的 `app.json`）；体积门禁为主包 ≤2MB、单分包 ≤2MB、总包 ≤20MB；按角色过滤菜单且服务端 RBAC 强制校验。**不采用**官方模板的 `custom-tab-bar` 与固定 4 tab（首页/分类/购物车/我的），因本项目为多租户扫码入口与角色驱动，强制 tabBar 会暴露越权入口。

```text
miniprogram/
├─ package.json                       # 锁定 tdesign-miniprogram 具体稳定版本
├─ project.config.json                # packNpmManually + packNpmRelationList + 质量开关 + 调试入口
├─ miniprogram_npm/                   # 构建 npm 产物，不手工维护
├─ config.js                          # 构建期注入的默认网关地址与环境标识（不入库；灰度网关运行时下发）
├─ sitemap.json                       # {"rules":[{"action":"disallow","page":"*"}]} 禁止多租户业务页索引
├─ app.js / app.json / app.wxss       # 全局配置、分包/预下载/大屏模式、全局 t-toast、@import style/theme.wxss
├─ style/theme.wxss                   # 集中管理 --td-* 主题变量（借鉴官方 retail 模板分层）
├─ components/                        # 自定义组件：场景码卡片、金额/空态、登录态容器等
├─ behaviors/                         # 原生跨页状态订阅（globalData + Behavior，不引入 MobX）
├─ services/                          # 按业务域封装接口（mall/order/terminal/growth/business/precache），页面不直接调 request
├─ model/                             # DTO 类型注释、状态枚举与常量（与 packages/contracts 对齐）
├─ utils/
│  ├─ request.js                      # 网关请求（post / postPublic）：默认网关+运行时灰度路由、并发队列、401 单飞刷新、分类超时与退避重试
│  ├─ printer.js                      # TCP 9100 / BLE 分包写入、BLE 连接状态机与退避重连
│  ├─ scene.js                        # 登录态 Promise 缓存、场景码绑定、scene_token 与本地状态（待补）
│  ├─ monitor.js                      # 端侧异常与性能采集（onError/onUnhandledRejection，info 级上报）
│  ├─ precache.js                     # 预缓存引擎：清单调度、三级存储、LRU 淘汰、版本失效与指标（§11）
│  ├─ responsive.js                   # 响应式断点与设备类判定（onResize 防抖 + 滞回，§12）
│  ├─ sync.js                         # 可延迟队列与离线草稿队列（待补）
│  └─ format.js                       # 金额分→元、脱敏与状态文案（待补）
├─ pages/                             # 主包：已实现 5 页（mall/home、detail、checkout；print/print；offline/offline）
└─ packages/                          # 新增分包（app.json subpackages 注册）
   ├─ mall/                           # 商城分包：category/cart/address/pay/orders/logistics/aftersale/review
   ├─ terminal/                       # 终端分包：cashier/tables/barcode
   ├─ growth/                         # 运营分包：collection/agent/quote/merchant/cs
   └─ business/                       # 经营分包：dashboard/business/credit/member
```

**分层约束**：20 个页面只调用 `services/<domain>/` 与 `components/`，不得在 `Page({...})` 内直接拼接 `post/postPublic` 路径或复制业务规则；`model/` 的状态枚举与 `packages/contracts` 保持同口径，避免端侧硬编码魔法值。

**TDesign 工程配置（P0 必做）**：

1. `npm i tdesign-miniprogram -S --production` 安装依赖并**锁定具体稳定版本**（官方零售模板即固定 `1.9.5`），禁止自动升级；升级须做样式与真机回归。
2. **`app.json` 删除 `"style": "v2"`**，避免与 TDesign 基础样式冲突；同时清理 `app.wxss` 中全局 `button { background:#2563eb; ... }` 等原生标签规则，改为 `@import 'style/theme.wxss'` 集中管理 `--td-*` 变量。
3. `app.json` 声明 `requiredPrivateInfos`（`getPhoneNumber`、如启用微信地址则 `chooseAddress`、BLE 场景按需 `getLocation`）与 `permission.scope.userLocation.desc` 用途说明，和《隐私保护指引》保持一致；按微信《小程序隐私协议开发指南》接入 `wx.getPrivacySetting` 主动查询 + `wx.onNeedPrivacyAuthorization` 被动监听，弹窗使用 `<button open-type="agreePrivacyAuthorization" bindagreeprivacyauthorization="...">` 与 `wx.openPrivacyContract`，同意前不得调用隐私接口（否则报 `errno 112`）；在 `app.json` 明确 `__usePrivacyCheck__: true`；**自定义 `wx.onNeedPrivacyAuthorization` 弹窗优先，仅当开发者未响应 `onNeedPrivacyAuthorization` 时才由微信官方弹窗兜底，不得双弹窗或互斥导致弹窗不触发**；基础库 <2.32.3 不触发隐私拦截，按兼容分支处理，G2 覆盖同意/拒绝/低版本三态。`sitemap.json` 采用 `{"rules":[{"action":"disallow","page":"*"}]}`（官方零售模板为 `allow *`，本项目因多租户必须禁止索引）。基础库 ≥2.16.1 时可选启用 `resolveAlias` 简化跨分包路径，低版本仍用相对路径。
4. `project.config.json` 的 `setting` 配置 `packNpmManually: true` 与 `packNpmRelationList: [{ "packageJsonPath": "./package.json", "miniprogramNpmDistDir": "./" }]`，并启用 `urlCheck: true`、`checkInvalidKey: true`、`checkSiteMap: true`、`ignoreUploadUnusedFiles: true`；在 `condition.miniprogram.list` 预置 MALL/COLLECTION/AGENT_SCENE/CUSTOMER_QUOTE 场景码调试入口，便于多租户联调。
5. 在微信开发者工具执行「工具 → 构建 npm」生成 `miniprogram_npm/`，并勾选「将 JS 编译成 ES5」；CI 环境由 `miniprogram-ci` 的 `pack-npm` / `pack-npm-manually` 完成等价构建（见 §6.4）。
6. `app.json` 全局 `usingComponents` 声明 `"t-toast": "tdesign-miniprogram/toast/toast"`（借鉴 `TDesignOteam/tdesign-miniprogram-starter`），各页复用 `<t-toast id="t-toast" />`，避免每页重复注册。
7. 在 `miniprogram/` 内建立独立 ESLint/Prettier/lint-staged 配置（借鉴官方零售模板）对原生 JS 做静态检查，**继承根 `.prettierrc.json` 与 `eslint.config.mjs` 的基础规则，仅覆盖 `wx` 全局环境与 4 空格/单引号/无分号风格**，避免两套配置漂移。
8. 最低基础库 `^2.12.0`（当前 `libVersion: 3.5.0`），TCP 9100 打印另需 ≥2.18.0；`lazyCodeLoading` 需基础库 ≥2.11.1；`pageOrientation` 2.4.0+、固定横屏 2.5.0+。
9. 大屏模式：`app.json` 顶层声明 `resizable: true`（iPad/PC 可自由拉伸）、`window.pageOrientation: "auto"`（按页面可覆盖为 `landscape`），`frameset: true` 仅在评估与框架双栏不冲突后启用（§12）；因 PC 大屏模式不支持自定义导航栏，PC 端统一使用默认导航栏。

**TDesign 组件与样式规范**：页面在各自的 `.json` 中按 `usingComponents` 引入，路径为 `tdesign-miniprogram/<组件名>/<组件名>`，例如 `"t-button": "tdesign-miniprogram/button/button"`；可用组件包括 `t-search`、`t-swiper`、`t-grid`、`t-stepper`、`t-tabs`、`t-popup`、`t-dialog`、`t-empty`、`t-button`、`t-input`、`t-cell`、`t-list`、`t-tag`、`t-badge`、`t-loading`、`t-skeleton`、`t-notice-bar`、`t-pull-down-refresh` 及站内客服用的 `t-chat-list`/`t-chat-message`/`t-chat-sender` 等；**组件库无 `Card`，商品卡片用 `view` + 业务样式或 `t-cell` 实现**。`t-toast` 为 JS API，须在 WXML 放 `<t-toast id="t-toast" />`，JS 中 `import Toast from 'tdesign-miniprogram/toast/index'` 后调用 `Toast({ context: this, selector: '#t-toast', message })`，与组件式 `t-dialog` 区分。主题定制优先 CSS 变量（`--td-button-primary-bg-color`、`--td-button-border-radius` 等，定义于 `page`），辅以 `t-class` 外部类、`custom-style` 或自定义组件 `styleIsolation: 'shared'`，不得混用两套按钮/弹窗样式；原生事件用 `bindtap`/`bindinput`，TDesign 组件事件用 `bind:change`/`bind:confirm`/`bind:cancel` 等带冒号形式。暗黑模式为可选增强（`darkmode: true` + `@import 'miniprogram_npm/tdesign-miniprogram/common/style/theme/_index.wxss'` + `var(--td-text-color-secondary)`）。**统一交互范式**：地址、接龙、售后、会员资料等多表单统一使用 `t-form` 的 `rules` + `validate`，禁止各页手写分散校验；首屏占位用 `t-skeleton`、列表下拉刷新用 `t-pull-down-refresh`、支付/售后/离线结果用 `t-result`、商品图用 `t-image` 懒加载与 `t-image-viewer` 预览；站内客服流式回答按 TDesign Chat SSE 规范增量渲染，与「首 Token P95 ≤1s」指标对齐。现有 5 页按同规范改造并保持原路径 `/pages/print/print`、`/pages/offline/offline` 不动，避免破坏终端入口与验收记录。

**生命周期与开放能力约定**：`App.onLaunch` 中发起 `wx.login` 并以 `utils/scene.js` 的单一 Promise 缓存登录态，页面 `onLoad` 等待就绪后再请求，避免异步竞态；`wx.checkSession` 失效时静默重登并刷新 `accessToken`（见 A5）；`onShow` 强制刷新库存三态、本地购物车与待同步队列，`onHide` 暂停支付轮询、蓝牙扫描与定时器，切后台 5 秒网络中断按 §4.4 补触发；`Page.onResize` 与自定义组件 `resize` 生命周期是窗口尺寸变化的首选入口，经 `utils/responsive.js` 防抖 150ms 与 16px 滞回后更新断点并通过 `behaviors/` 发布，切换断点时保留表单草稿与购物车状态、不重拉强一致数据（§12）；`onShareAppMessage`/`onShareTimeline` 分享卡片携带 `scene` 全局短码并写 `scene_visit_log`（O13）；`App.onError`、`wx.onUnhandledRejection`、`wx.onPageNotFound` 与 `onAppHide` 由 `utils/monitor.js` 统一采集，异常摘要以 info 级上报并携带 `requestId/scene_code/基础库版本/页面路径`，禁止上报 openid/手机号；`wx.requestSubscribeMessage` 必须在用户点击交互中调用且模板 ID 由服务端下发；手机号与头像昵称采集分别用 `<button open-type="getPhoneNumber">`、`<button open-type="chooseAvatar">` 与 `<input type="nickname">`，调用前须完成隐私授权同步，拒绝授权有明确降级路径；退出登录、切换门店或 401 不可恢复时清理 `accessToken` 与内存态 `sceneToken`，并按命名空间清理 §11 预缓存；`App.onLaunch` 仅同步读取预缓存索引并注册微信后台数据预拉取回调，首屏 `onReady` 后空闲分批触发预缓存，`onHide` 暂停未完成任务、`onShow` 补触发过期项刷新；`sitemap.json` 禁用多租户业务页索引，防止跨租户页面被微信搜索收录。

**原生状态管理与请求层约定**：跨页共享状态（购物车、场景上下文、登录态、待同步条数）以 `getApp().globalData` 为单一内存源，通过 `behaviors/` 中的 `Behavior` 订阅器发布变更通知，页面 `onShow` 按订阅刷新；`wx.setStorage` 仅作持久化与离线队列，不作为实时状态源；不引入 MobX 等第三方状态库。请求层 `utils/request.js` 维护并发队列（不超过 `wx.request` 的 10 并发上限），支持以 `requestId` 调用 `RequestTask.abort()` 取消在途同 ID 请求；并发 401 时单飞刷新令牌并回放等待队列，不重复触发登录；重试仅覆盖读请求与幂等写请求，非幂等写失败不自动重试；`wx.onNetworkStatusChange` 断网时快速失败并提示，联网后按 §4.4 补触发同步；启动时读取 `config.js` 的默认网关，并由服务端环境路由端点按 `version`/openid 白名单下发灰度网关，**仅接受预置白名单域名后覆盖内存态**，非法或不可达域名拒绝并回退默认网关，实现不重新提审的切流与回滚（§6.4）。

**编码规范**：原生 JS 采用 4 空格缩进、单引号、无分号、文件首部三段式中文 JSDoc（职责/复用约定/关键约束）；`miniprogram/` 被根 ESLint 排除，故将静态检查与 `wx` API mock 单元测试独立纳入 `__tests__/miniprogram-*.test.ts` 与 CI 门禁，不依赖根 ESLint 扫描。

### 3.2 页面清单与阶段归属（对齐总体 4/8/8 = 20 页）

| 周期 | 页面路径 | 名称 | 状态 | 核心交互 | 主要接口 |
| --- | --- | --- | --- | --- | --- |
| 二 | `pages/mall/home/home` | 商城首页 | 已实现，待增强 | 场景码绑定、分类导航、搜索、Banner/公告、终端入口、预拉取 | `/scene/public/code/resolve`、`/product/public/mall/home`、A9 |
| 二 | `packages/mall/category/index` | 分类检索 | 首页已含筛选，独立页待补 | 两级分类、关键词搜索、属性/价格筛选、分页、空态（与首页既有筛选分工：首页轻量入口、独立页全量筛选） | `/product/public/mall/category` |
| 二 | `pages/mall/detail/detail` | 商品详情 | 已实现，待增强 | 规格选择、价格/库存三态、售后模板 Markdown、评价列表、客服入口 | `/product/public/mall/detail`、A10 |
| 二 | `pages/mall/checkout/checkout` | 结算下单 | 已实现，待接支付/地址 | 地址选择、运费展示、优惠试算、订单号幂等、提交订单 | `/order/public/mall/checkout`、`/order/public/mall/order/create` |
| 三 | `packages/mall/cart/index` | 购物车 | 待补 | 单门店商品增删、数量调整、售罄置灰、跨门店切换清空 | 本地 `mallCart` |
| 三 | `packages/mall/address/index` | 收货地址 | 待补 | 列表/默认/新增/删除、手机号单独同意弹窗 | `/product/mall/address/{list,upsert,delete}`、A3 |
| 三 | `packages/mall/pay/index` | 支付结果 | 待补 | `wx.requestPayment`、轮询支付状态、跳订单详情 | A2、`/payment/public/status` |
| 三 | `packages/mall/orders/index` | 订单列表/详情 | 待补 | 状态筛选、订单明细、取消/确认收货、售后与客服入口 | A4、`/order/public/status` |
| 三 | `packages/mall/logistics/index` | 物流轨迹 | 待补 | 运单轨迹时间线、签收状态 | A4、`/logistics/deliveries/get` |
| 三 | `packages/mall/aftersale/index` | 售后申请 | 待补 | 仅退款/退货退款、理由与凭证上传、进度查询 | A3、A10 |
| 三 | `packages/mall/review/index` | 评价与搜索发现 | 待补 | 创建评价、追评、我的评价、收藏与浏览历史 | A10 |
| 三 | `packages/business/member/index` | 会员中心 | 待补 | 等级/积分/券/储值/权益卡、历史订单、会员注销入口 | A3/A5 |
| 三 | `packages/growth/collection/index` | 收款接龙 | 待补 | `COLLECTION` 短码解析、报名信息、限购校验、支付、本人记录 | A7 |
| 三 | `packages/growth/agent/index` | 代理商中心 | 待补 | 入网申请、5 步入驻引导、业绩/佣金/提现状态、二级下线 | A8 |
| 三 | `packages/growth/quote/index` | 商户主页/专属报价 | 待补 | 按短码渲染档案/橱窗/专属价、优惠策略校验、客服入口 | `/marketing/public/{merchant/profile,quote/get}` |
| 四 | `packages/terminal/cashier/index` | 收银台 | 待补（原 P0 后置） | 被扫/主扫、商品点选、折扣抹零二次授权、应付试算、外向屏状态联动；**三档自适应布局（§12.8）** | `/order/pos/{checkout/preview,policy/*,authorization/*}`、A5 |
| 四 | `packages/terminal/tables/index` | 桌台点单 | 待补 | 桌码扫码、开台/加菜/合单/清台、预约自取时段 | `/order/tables/*`、A5 |
| 四 | `packages/terminal/barcode/index` | 扫码录入与分类维护 | 待补 | `wx.scanCode` 带出条码、手工建档、两级分类树维护 | `/product/*`、A5 |
| 四 | `pages/print/print` | 打印任务 | 已实现，**脱敏整改提前至周期二** | 拉取待打任务、TCP/BLE 写入、成功/失败回执、手动补打入口、脱敏；仅执行 `RECEIPT`/`CUP_LABEL`，不执行 `MALL_ORDER` | `/terminal/business/print/{pending,report}`、A11 |
| 四 | `pages/offline/offline` | 离线降级与同步 | 已实现，待补齐 | 降级横幅、本地快照/草稿、收款码、凭证、异常三态、补录审批、分级同步队列 | `/service/business/offline/*`、A12 |

> 经营情况看板、租户积分、智能客服、订阅消息、外卖对账作为分包内功能页/组件随对应周期交付，不计入上述 20 页主口径；每页须标注 `usingComponents` 的 TDesign 组件与数据三态（加载/空/错误）。对照 TDesign 官方零售模板的 28 页：售后详情、物流详情、评价创建在本方案中为 `aftersale`/`logistics`/`review` 的同域子视图或独立页（拆页须在 `app.json` 注册且不增加 20 页主口径）；零售模板的发票页属于本项目明确非目标，不得照搬。

### 3.3 核心交互流程

**顾客商城主链路（含 scene_token 与预拉取）**：

```mermaid
flowchart LR
    A["扫码 / 分享进入"] --> B["scene.resolve 解析短码"]
    B -->|签发 scene_token| C["public.prefetch 一次拉取 8 模块"]
    B -->|MALL| D["商城首页（Banner/公告/分类/商品）"]
    B -->|MERCHANT_HOME / CUSTOMER_QUOTE| Q["专属页"]
    B -->|COLLECTION| L["接龙报名页"]
    B -->|AGENT_SCENE| G["代理商中心"]
    D --> E["分类检索 / 详情 / 售后模板 / 评价"]
    E --> F["本地单门店购物车"]
    F --> G2["地址选择 + 服务端试算"]
    G2 --> H["提交订单（orderNo 幂等）"]
    H --> I["JSAPI 支付 + 状态查询"]
    I --> J["订单详情 / 物流轨迹 / 售后 / 评价"]
```

**场景短码解析与租户推导时序（目标态；A1 需将现有 `/scene/public/code/resolve` 的入参 `{code}`/返回 `{item}` 扩展为接收 `wxLoginCode` 并返回 `sceneToken`，不可误认为现有端点已支持）**：

```mermaid
sequenceDiagram
    participant U as 顾客小程序
    participant S as /scene/public/code/resolve (A1)
    participant P as /product/public/mall/*
    participant O as /order/public/mall/*
    U->>S: POST {code, wxLoginCode}
    S->>S: openid → customer upsert，推导 tenant_id，签发一次性 scene_token
    S-->>U: {codeType, tenantId, bizId, sceneToken, customerId}
    U->>P: POST /product/public/mall/home（携带 sceneToken）
    P-->>U: 白名单商品/分类/空态
    U->>O: POST /order/public/mall/checkout {sceneToken, addressId?, items}
    O->>O: 校验 sceneToken → tenantId+storeId+customerId，重算价格/库存/运费
    O-->>U: 试算结果
    U->>O: POST /order/public/mall/order/create {sceneToken, orderNo}
    O-->>U: 订单数据（幂等写入）
```

**门店收银、打印与外向屏联动**：

```mermaid
flowchart LR
    A["被扫/主扫 + 应付试算"] --> B["服务端折扣权限校验"]
    B --> C["订单七态 + 支付回调"]
    C --> D["生成 print_task（幂等）"]
    D --> E["/terminal/business/print/pending"]
    E --> F["TCP 9100 / BLE 分包写入（脱敏）"]
    F --> G["/terminal/business/print/report"]
    G --> H["成功/失败补打审计"]
    C --> I["推送外向屏三态 + version"]
```

**离线降级与分级同步**：

```mermaid
flowchart LR
    P["健康检查连续失败 3 次"] --> B["降级横幅 + 500 SKU 快照 + 本地草稿"]
    B --> C["租户收款码收款 + 本地手动打印 + 加密凭证"]
    C --> D["恢复：网络可用且健康检查通过"]
    D --> E["client_event_id FIFO 补录"]
    E --> F{"服务端校验"}
    F -->|AWAITING_CONFIRM| G["店长核对 + 财务复核到账 → 正式订单"]
    F -->|PRICE_MISMATCH| H["转人工，不自动覆盖"]
    F -->|STOCK_CONFLICT| I["CAS 校正 + stock_log OFFLINE_ADJUST"]
    J["可延迟编辑草稿/浏览记录"] --> K["5/10/15/30 分钟批量同步"]
    K --> L["冲突以服务端为准，价格差异转人工"]
```

---

## 4. 数据结构设计

### 4.1 服务端数据模型（引用当前 schema）

业务表带 `tenant_id BIGINT NOT NULL`、启用并强制 RLS（`tenant_id = current_setting('app.current_tenant', true)::bigint`）、组合外键 `(id, tenant_id)`；金额一律 `_cents` 整数分，前端不传金额。系统表 `tenant`、`schema_migrations` 不含 `tenant_id` 且不启用 RLS；运行态 `service_role` 与表 owner 具 `BYPASSRLS`，隔离必须依赖云函数显式过滤（§7.3 红线 3）。

| 域 | 表 | 关键字段与约束 | 用途 |
| --- | --- | --- | --- |
| 场景入口 | `scene_code` | `code` 全局唯一、`code_type IN ('MERCHANT_HOME','CUSTOMER_QUOTE','AGENT_SCENE','COLLECTION','MALL')`、`store_id`、`biz_id`、`status`、`expires_at` | 扫码权威注册表，短码不编码租户信息 |
| 场景入口 | `mini_program_code` | `(tenant_id, scene_code)` 唯一、同上 `code_type` | 小程序码生成台账 |
| 顾客 | `customer` | `(tenant_id, openid)` 唯一、`union_id`、`phone`、`status` | openid 身份映射，跨租户不自动合并 |
| 商品 | `products(mall_visible, mall_channel)`、`sku`、`sku_store_stock`、`stock_log`、`recipe` | 频道 `GENERAL/SEASONAL/CUSTOM`；`ACTIVE ↔ DISABLED → DELETED`（终态）；价格变更写 `price_log` | 复用 SPU/SKU 主数据；售价 ≥ 建议售价；库存 CAS |
| 分类 | `category`（两级） | `parent_id`、排序、图标 `file_relation`；子节点/关联商品/属性绑定时禁删 | 两级分类树（≤500 节点/租户） |
| 售后模板 | `after_sale_template`、`spu.aftersale_template_id` | Markdown 内容 ≤20000 字符、图片 `file_relation`、被引用禁删 | 商品详情售后说明（仅展示） |
| 地址与运费 | `customer_address`、`mall_freight_template` | 默认地址 `(tenant_id, customer_id)` 唯一；`rule_json` JSONB、默认模板租户内唯一 | 顾客地址归属校验；服务端运费计算 |
| 订单 | `orders`、`order_item` | `channel ∈ {POS, DELIVERY, MALL}`、`fulfillment_type=express`、`address_snapshot`、`freight_fee_cents`、`out_trade_no` 唯一 | 与门店订单共用七态状态机与金额快照 |
| 售后 | `after_sale_order` | `(tenant_id, order_id, type)` 唯一；`type IN ('REFUND_ONLY','RETURN_REFUND')`；`submit_by`/`audit_by` 不得同账号；`audit_diff_json` | 售后最小集，审批前后留痕 |
| 接龙 | `collection_activity`、`collection_participant` | 活动 `DRAFT→ACTIVE→ENDED`；报名 `PENDING_PAY→PAID→REFUNDED`；限购/库存同事务校验；`(collection_id, buyer_mobile)` 统计 | 4.9 收款接龙 |
| 代理商 | `agent`、`agent_level`、`agent_team_relation`、`agent_commission`、`agent_withdraw` | `apply_status`/`status`/`onboarding_step` 三套独立状态；`tier∈{1,2}`；`(tenant_id, order_id, agent_id)` 佣金幂等；佣金 `PENDING→SETTLED→PAID`/`REVERSED`/`DISPUTED` | 4.6 代理商入网与结算 |
| 报价 | `merchant_profile`、`customer_quote`、`customer_quote_item` | `discount_policy ∈ {DISALLOWED, SPECIFIC_COUPONS, ALLOW_ALL}`、`allowed_coupon_ids`、`valid_until`；明细 `price_cents` 专属价 | 商户主页与客户专属报价 |
| 内容 | `mini_program_item`、`announcement`、`ad_slot`、`ad_material`、`operation_position` | `item_type IN ('BANNER','NAV','MODULE','NOTICE')`、`page_key` 租户内唯一；公告 `start_at < end_at`；广告按档位服务端注入 | 首页模块、Banner、公告、运营位 |
| 评价与发现 | `product_review`、`review_image`、`review_reply`、`customer_favorite`、`customer_view_history`、`search_hot_word` | `(tenant_id, order_id, sku_id)` 评价唯一；仅 `APPROVED` 展示；收藏 `(tenant_id, customer_id, spu_id)` 唯一 | 评价、搜索与推荐 |
| 会员 | `member_level`、`member_wallet`、`member_wallet_ledger`、`member_point_log`、`user_coupon`、`coupon_template`、`member_consent` | `member_wallet_ledger(order_id, type, refund_no)` 幂等；成长值/积分/储值三条独立账本 | 会员资产与单独同意留痕 |
| 租户积分 | `credit_account`、`credit_ledger`、`credit_campaign`、`credit_campaign_claim`、`tenant_credit_policy` | `(tenant_id, campaign_id, period_key)` 领取唯一；余额以流水汇总为准，`credit_account` CAS 快照 | B 端积分计费与 `DAILY_LOGIN` |
| 通知 | `notify_template_config`、`notification_record`、`renewal_notice` | `(tenant_id, biz_type, biz_id, scene)` 幂等；`renewal_notice` 按 `tenant_id+subscription_id+notice_type+scheduled_date+channel` 唯一 | 订阅消息与到期提醒 |
| 客服与审核 | `cs_session`、`cs_session_context`、`cs_message`、`cs_faq`、`ai_call_record`、`content_audit`、`sensitive_word`、`risk_alert` | 会话 `CREATED→BOT→WAITING_HUMAN→HUMAN→CLOSED`；告警 `OPEN→REVIEWING→RESOLVED/FALSE_POSITIVE`；命中不返敏感词原文 | 三级客服路由与内容安全 |
| 打印 | `print_task`、`print_task_record`、`printer_config`、`print_template` | `(tenant_id, order_id, print_type)` 唯一；`content_snapshot` 不含收货手机号；补打写独立审计 | 打印任务与补打审计 |
| 离线与同步 | `offline_draft`、`offline_sync_log`、`sync_event`、`tenant_sync_config` | `(tenant_id, client_event_id)` 唯一；`sync_level` 强一致/可延迟/只读；异常三态 | 离线幂等补录与分级同步 |
| 文件 | `file`、`file_relation` | `uploads/{tenant_id}/{md5_head}/{md5}.{ext}`、`file_relation` 引用追踪、被引用 409 | 上传与引用一致性 |

### 4.2 幂等权威与事务约束

| 场景 | 幂等键 / 约束 |
| --- | --- |
| 商城下单 | 客户端生成 `orderNo`（使用 `crypto.randomUUID()` 或时间戳 + 递增序列，消除同毫秒碰撞）+ 服务端 `out_trade_no` 唯一键 |
| 支付回调 | 唯一键 + CAS + 服务端金额重算，差异 > 0.01 元进人工审核；回调按 `out_trade_no` 反查租户与活动 |
| 退款 / 售后 | `(out_trade_no, refund_no)`；售后 `(tenant_id, order_id, type)`；累计退款 ≤ 实付；拒绝退款按 `from_status` 还原 |
| 接龙报名 | `(tenant_id, collection_id, item_id)` 库存与限购同事务校验；30 分钟超时释放占用 |
| 代理商佣金 | `(tenant_id, order_id, agent_id)`；订单完成 + 15 个自然日售后期结束且无未结退款才 `SETTLED` |
| 会员账本 | `member_wallet_ledger(order_id, type, refund_no)`；券/积分/储值逆向回退同事务 |
| 评价 | `(tenant_id, order_id, sku_id)` 唯一，追评原评价后 7 天一次 |
| 通知 | `(tenant_id, biz_type, biz_id, scene)`；到期提醒 `(tenant_id, subscription_id, notice_type, scheduled_date, channel)` |
| 租户积分活动 | `(tenant_id, campaign_id, period_key)`，按租户时区自然日，失败不阻断登录 |
| 打印任务 | `(tenant_id, order_id, print_type)`；手动补打写 `manual_reprint` 独立审计不覆盖原键 |
| 离线补录 / 分级同步 | `(tenant_id, client_event_id)`；地址与售后申请另按 `(tenant_id, customer_id, biz_key)` 防重复 |
| 配置 / 预拉取 | 配置 `version` CAS；预拉取缓存版本随商品/分类/场景价/配置变更递增 |

### 4.3 端侧本地数据

| Storage Key | 内容 | 现状 / 目标态约束 |
| --- | --- | --- |
| `mallSceneCode` | 当前绑定的 `MALL` 场景短码 | 现状已写；目标态切换场景码时**必须**清空 `mallCart`、`mallCustomerId` 并校验门店一致性 |
| `mallCart` | 单门店购物车行（`skuId/quantity` + 展示字段） | 现状无门店标识；目标态绑定 `sceneCode`/`storeId`，仅展示用，结算金额与库存以服务端为准 |
| `mallCustomerId` | 当前顾客编号（过渡态） | A1 落地后移除，改由服务端从 `scene_token` 推导 |
| `accessToken` | 门店员工登录写入的会话令牌 | A5 落地后由小程序店员登录签发；`wx.checkSession` 失效时静默重登并刷新；退出登录、切换门店或 401 不可恢复时立即清理，评估会话级存储或加密；端侧不保存任何 API Key / 内部密钥 |
| `sceneToken` | 扫码签发的一次性场景令牌（内存态优先） | 5 分钟有效、绑 openid、仅一次；过期或重复使用返回 401 时引导重新扫码；不落入持久存储明文 |
| `offlineQueue` | 离线降级事件数组，含 `clientEventId` 与 `payload` | 仅成功补录条目出队；禁止明文存手机号/openid |
| `localSkuSnapshot` | 离线降级商品快照（≤500 SKU） | 仅价格/规格离线可读，10MB 上限约束 |
| `syncQueue` | 可延迟事件队列（≤50 条/批） | 字段 `client_event_id/event_type/payload/retry_count/created_at`；服务端确认前不删；冲突转人工 |
| `bleDevice` | 蓝牙设备 `deviceId/serviceId/characteristicId` | 仅设备标识，不含业务敏感信息 |
| `noticeRead` | 公告已读记录 | 同一用户同一公告不重复弹窗 |
| `precache:*` / `precacheIdx` | 预缓存索引与不可变数据（收敛原 `prefetchCache`） | 按 §11 统一治理：仅缓存不可变模块（`categories/banners/configs/homePageModules`、静态页 AST、白名单图片），与 `prefetch:version:*` 比对；`products/cartCount/userInfo/notifications` 与强一致数据一律实时获取，避免旧价；索引仅存元信息，业务预缓存 Storage ≤2MB |

### 4.4 迁移与同步纪律

- 新增或修改表结构时，`packages/database/schema/` 最终态 SQL 与 `packages/database/migrations/` 增量迁移必须同步；接续当前最大编号 `0135`；变更后执行 `pnpm db:create` 验证全新建库与 `pnpm test` 回归。
- 小程序端不直连数据库、不持有数据库凭证；所有读写经云函数网关。
- 分级同步三级：强一致数据（订单创建/状态、支付、库存扣减、退款、券/积分核销、会员识别）立即提交，不走定时同步；可延迟数据按 5/10/15/30 分钟批量同步，在 `onShow`/`onHide`、网络恢复、健康检查通过时补触发；显式提交、支付成功、订单状态变更强制立即同步；冲突以服务端为准，价格/金额差异转人工 `CONFLICT`；服务端单事务落一批，任一条校验失败整批拒绝。

---

## 5. 接口需求说明

### 5.1 统一契约

- 网关地址：`<GATEWAY_BASE>/<函数名><子路径>`，如 `/product/public/mall/home`；全部为 `POST` + `application/json`；默认网关由构建期注入 `config.js`，灰度网关由服务端按 `version`/openid 白名单运行时下发且仅接受预置白名单域名（§1.4 #3、§6.4）。
- 响应包络：V4 四字段 `{requestId, code, message, result}`；`result` 键存在即成功（含 `null`），失败仅返回 `code/message/requestId`；`request.js` 按 `!payload.code` 判定成功并解包 `result`。
- 入参经 zod 校验并剥离未知字段，失败返回 400；出参经 DTO 白名单过滤，禁止返回数据库实体、成本、SKU 编码、openid、完整手机号与内部字段；无数据时透传统一 `empty` 与 `emptyReason`。
- 鉴权：`postPublic` 免令牌，仅 `publicGuards`（来源、JSON、限流、租户解析）或 `scene_token`；`post` 附 `Authorization: Bearer <access_token>`，按会话权限码鉴权；回调接口验签 + 5 分钟防重放。
- 响应头基线（`packages/fn/security-headers.ts`，`docs/guide-security.md:127-140`）：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`、`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`、`Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`、`Permissions-Policy: camera=(), microphone=(), geolocation=()`、`X-Request-Id`。
- 限流基线：公开接口 100 次/分钟/IP 基准；导出配额 + 审计；回调验签 + 5 分钟防重放；限流器 fail-closed 必须区分存储故障与真实超频（独立错误码/文案、可观测），作用域主键规范化为 `[A-Za-z0-9_-]`。
- 超时与并发：现状 `request.js` 固定 5000ms；目标态分类设置（读 5s、下单/支付 10s、打印 15s），失败指数退避 + 抖动重试，幂等键保持不变；并发队列 ≤10、`RequestTask.abort()` 取消同 ID 在途请求、401 单飞刷新并回放队列、重试仅限读与幂等写、断网快速失败（实现规范见 §3.1）。

### 5.2 已就绪端点（可直接对接）

| 域 / 函数 | 路径 | 入参要点 | 鉴权 | 小程序用途 / 对应设计 |
| --- | --- | --- | --- | --- |
| `scene` | `/scene/public/code/resolve` | `{code}`（4–32 位） | public | 扫码解析 `codeType/tenantId/bizId`（尚未签发 `scene_token`，见 A1） |
| `scene` | `/scene/public/products/{list,resolve}` | `{sceneId}` / `{sceneId, spuId}` | public | 场景商品与场景价 |
| `product` | `/product/public/mall/{home,category,detail}` | 频道/分页、`{categoryId?,keyword?,page,pageSize}`、`{spuId}` | public | 首页/分类/详情（6.1/6.2） |
| `product` | `/product/public/{categories,brands,attributes,products/list,products/detail,reviews/list}` | 商品与属性筛选、评价列表 | public | 属性筛选、评价区（4.23/4.22） |
| `product` | `/product/mall/{freight/list,freight/upsert,address/list,address/upsert,address/delete}` | `{customerId}` 等 | 会话 `member:read/update` | 运费与地址（需补顾客态，A3） |
| `order` | `/order/public/mall/{checkout,order/create}` | `{sceneCode, customerId, addressId?, address?, items}` + `orderNo` | public | 结算试算与下单（A1 后改上下文推导） |
| `order` | `/order/public/status` | `{orderNo}` | public | 脱敏订单状态 |
| `order` | `/order/after-sale/{list,submit,audit}` | 售后单参数 | 会话 | 售后（需补顾客态，A3） |
| `order` | `/order/{pos/checkout/preview,pos/policy/{list,upsert},pos/authorization/{request,decide},tables/*}` | 收银试算、折扣授权、桌台操作 | 会话 | 收银与桌台（需 A5 映射） |
| `payment` | `/payment/{public/status,payments/unified-order,payments/query}` | `{outTradeNo}` / 统一下单参数 | public / 会话 | 支付状态；已有 `buildMiniProgramPayParams` 可下沉复用（A2） |
| `member` | `/member/{internal/customer/{resolve,upsert},coupon/my/list,members/level/get,members/ledger/list}` | openid / 顾客编号 | 内部 / 会话 | 顾客身份与会员资产（A1/A5） |
| `marketing` | `/marketing/public/{merchant/profile,quote/get,scene/visit}` | 场景/报价参数 | public | 商户主页、专属报价与分享来源埋点 `scene_visit_log`（O13） |
| `agent` | `/agent/public/scopes` | 商品范围 | public | 代理商商品范围 |
| `content` | `/content/public/{announcements,mini-program/items,search/{log,hot},ads,pricing/plans,help/{articles,article},terms}` | 内容查询参数 | public | 首页内容、公告、热词、广告、协议页（4.26/4.24） |
| `service` | `/service/file/{upload-token,record,signed-url,list,get,delete,usage}` | `{module, md5, ext}` 等 | 会话 / public | 文件上传与签名 URL（4.4） |
| `service` | `/service/public/cs/{session/open,message/append}` | `channel: MINI_PROGRAM`、会话与消息 | public | 客服会话（4.13） |
| `service` | `/service/{business/offline/{submit,list},admin/takeout/reconcile}` | `{clientEventId, payload}` / `{limit}` | 会话 `notify:update/read` | 离线补录与外卖对账 |
| `terminal` | `/terminal/{business/print/{pending,report},admin/print/reprint,admin/print/mall-order-data,admin/printer/{list,upsert},admin/print-templates/{list,upsert}}` | `{limit}` / `{taskId, success, deviceResult}` / `{taskId, reason}` | 会话 `product:update` | 小程序仅用 `business/print/*` 执行 `RECEIPT`/`CUP_LABEL`；`mall-order-data` 供 Web 浏览器打印（4.33） |
| `dashboard` | `/dashboard/admin/{prefetch,stats,forecast}` | 时间范围与模块编码 | 会话 `dashboard:view` | 经营看板与预拉取（需映射店员态，A5/A9） |
| `credit` | `/credit/admin/{balance,campaign/list,campaign/claim,ledger/list}` | 租户积分查询与领取 | 会话 | 租户积分简版视图（O6） |

> 完整端点以 `cloudfunctions/*/routes/shared.ts` 的 `*_PATHS` 常量与各 `routes/*.ts` 为准；表中标注的鉴权收紧与顾客态路由属于 §5.3 待补项，不得在上线前绕过。

### 5.3 待补接口与阻塞项

| # | 待补能力 | 原因（代码事实） | 建议方案 | 阻塞级别 |
| --- | --- | --- | --- | --- |
| A1 | 顾客身份与 `scene_token` | 结算/下单要求前端传 `customerId`；`/scene/public/code/resolve` 仅返回 `{item}` 未签发 `scene_token`；已有 `/member/internal/customer/resolve、upsert` 可复用 | 新增公开端点由微信登录 `code` 换 `openid`，按 `scene_code` 推导 `tenant_id` 并 upsert `customer`，签发一次性 `scene_token`（5 分钟、绑 openid、仅一次）；结算/下单/地址/售后/订单查询改从上下文取 `customer_id` | 上线阻断 |
| A2 | 小程序 JSAPI 公开预支付 | `/payment/public/status` 只读；已有 `/payment/payments/unified-order` 含 `buildMiniProgramPayParams` 但为管理态 | 将已有统一下单与 `buildMiniProgramPayParams` 下沉为公开端点，校验 `scene_token` 与订单归属，返回 `payParams` 供 `wx.requestPayment`；密钥仅存服务端；支付宝通道按 §1.4/§5.4 决策 | 支付阻断 |
| A3 | 顾客态地址、售后与会员端点 | `/product/mall/address/*`、`/order/after-sale/*` 为会话守卫，顾客无后台会话 | 基于 A1 身份新增顾客态路由，强制校验归属 `customer_id`；含售后凭证上传、地址默认与删除、会员注销匿名化 | 上线阻断 |
| A4 | 顾客订单列表与物流查询 | `/order/public/status` 仅按 `orderNo` 单笔查询 | 新增按 `customer_id` 分页的订单列表与轨迹端点，字段脱敏；`/logistics/deliveries/get` 需核对归属后开放 | 订单页阻断 |
| A5 | 店员态登录与权限映射 | 打印业务端点 `adminGuards()`=`product:update`；离线提交/列表 `writeGuards()`=`notify:update`、`readGuards()`=`notify:read`；经营看板 `admin.*`=`dashboard:view`；无小程序店员登录入口 | 明确店员登录与令牌签发/刷新链路，复用 `tenant_user` 角色到 `{module}:{action}` 权限码映射；按角色裁剪菜单与端点；与顾客/代理商身份不混用 | 终端阻断 |
| A6 | 缓存与超时治理 | `request.js` 固定 5s、无重试上限与指数退避 | 分类超时与退避 + 抖动重试；`orderNo` 消除同毫秒碰撞；切换场景码清空购物车与顾客编号；购物车行绑定 `sceneCode` | 质量项 |
| A7 | 接龙小程序端点（4.9） | 规划 `business.collection.resolve/submit/myRecords`，代码尚无对应公开路由 | 按 `scene_token` 解析活动、提交报名（仅 `item_id/buyer_name/buyer_mobile/size/quantity/scene_code`，服务端校验 `collection_id` 与限购/库存）、查本人记录；前置 `internal.audit.check` | 上线阻断（P1） |
| A8 | 代理商小程序端点（4.6） | 规划 `business.agent.apply/resolve/dashboard`、`admin.agent.onboarding`，端侧不可传 `open_id/tenant_id` | 按 openid 业务身份公开入网申请、5 步入驻引导与状态查询、业绩/佣金/提现状态；审核/提现审批留 Web 后台 | 上线阻断（P1） |
| A9 | 公开/店员态预拉取（4.17） | 现有 `/dashboard/admin/prefetch` 为管理态；代码 `dashboard/lib/prefetch-cache.ts` 已具备短 Key 缓存 | 开放 `public.prefetch`（`scene_token`）与 `business.prefetch`，单次 ≤8 模块、≤1MB、TTL 300s、缓存 Key 含租户/场景/用户/模块哈希，变更 5 秒内失效；匿名时 `cartCount/userInfo/notifications` 返回零值/空数组，登录后重拉 | 上线阻断（P0） |
| A10 | 评价、售后模板、上传与内容公开端点（4.22/4.27/4.4/4.24） | 规划 `business.review.create/followUp/mine`、`public.aftersaleTemplate.get`、`public.content.positions`、`public.config.publicList` 等尚无对应路径 | 补齐顾客态评价创建/追评、售后模板只读、评价/接龙凭证上传与签名 URL、运营位与档位广告、公开配置白名单；`internal.audit.check` 前置 | 重要 |
| A11 | 云调用服务端代理与打印补打（4.33/4.10/4.13/4.32） | 规划物流助手/即时配送、微信客服、小程序码 `getwxacodeunlimit`、外向屏推送走云调用；端侧缺 `business.print.reprint` 与 `business.offline.health` | 端侧 `wx.request` 调用云函数 HTTP 端点 → 云函数内以 `cloud.openapi.*` 云调用微信接口（免自管 access_token），端侧不持密钥；补打写 `manual_reprint` 独立审计；外向屏状态写入与心跳走 `internal.display.push` | 重要 |
| A12 | 离线健康检查与分级同步端点（4.34/4.37） | 现有 `/service/business/offline/submit、list` 仅覆盖补录；缺健康检查、草稿状态、审批、同步批量推送与状态查询 | 补齐 `business.offline.health/syncDraft/draftStatus`、`admin.offline.approve`、`business.sync.push/status`；异常三态与冲突处理由服务端返回 | 重要 |

### 5.4 契约差异与裁决

| 差异点 | 规划口径 | 当前代码 | 本方案裁决 |
| --- | --- | --- | --- |
| 端点形态 | 03 模块设计用 `public.mall_home` 等 RPC 命名 | `/product/public/mall/home` 等路径式 `POST` | **以代码为准**，统一路径式 `POST`；§5.3 按「设计 RPC → 目标路径」落地 |
| 小程序端调用方式 | `wx.cloud.callFunction` 云调用 | `wx.request` 调云函数网关 + V4 包络 | **以代码为准**；云调用能力由端侧 `wx.request` 调云函数 HTTP 端点、云函数内 `cloud.openapi.*` 代理，端侧不持密钥 |
| 订单渠道枚举 | 总计划 §1.1 裁决 6 原用 `POS/ORDERING/MALL/TAKEOUT/COLLECTION`；`Web端方案.md:275` 用 `POS/DELIVERY/MALL` | `orders.channel` CHECK 为 `POS/DELIVERY/MALL/COLLECTION`（`schema/0064`）；接龙支付成功生成 `COLLECTION` 订单（`schema/0065`、`acceptance-stage3.md:43`）；`order/routes/fields.ts` 下单入参仅接受 `POS/DELIVERY/MALL` | **以代码与数据库为准**，统一 `POS/DELIVERY/MALL/COLLECTION`，接龙订单为 `COLLECTION`，已同步修订总计划裁决 6，禁止双口径运行 |
| 短码注册表 | 规划 `mini_program_codes` 全局唯一 | `scene_code.code` 全局唯一；`mini_program_code` 为 `(tenant_id, scene_code)` 唯一 | 解析以 `scene_code` 为权威，`mini_program_code` 仅作生成台账，两者同步停用 |
| 顾客身份传递 | `openid → customer → tenant_id` + 一次性 `scene_token` | 结算/下单由前端传 `customerId` 与 `sceneCode` | **按规划落地（A1）**；前端传 `customerId` 仅内部联调过渡，上线前移除 |
| 短码有效期 | `Web端方案.md:623`「支持停用态，不引入有效期」；报价/接龙活动有独立有效期 | `scene_code` 含 `expires_at` 列 | 区分「码停用」与「报价/接龙活动过期」；解析层返回统一「无效场景」，不把业务有效期等同短码有效期 |
| 门店员工身份 | 同一 openid 贯穿顾客/店员/店主按角色区分 | `accessToken` 宿主登录；打印 `product:update`、离线 `notify:update/read` | 按 A5 补齐小程序店员登录与权限码映射，废弃未定义的「宿主登录」表述 |
| 门店员工离线守卫 | — | 实际为 `notify:update`/`notify:read`，非 `adminGuards()` | 以代码为准，§5.3 A5 已修正 |
| 支付宝通道 | 规划「微信 JSAPI + 支付宝」双通道 | 仅微信 APIv3 链路 | 小程序内仅展示支付宝二维码/结果，不直接调起；待支付宝 ISV 资质到位后在服务端补通道，未到位不接真实资金 |

---

## 6. 开发阶段划分与时间安排

### 6.1 总体安排

小程序端约 **18 人·天**，按总体 29 周计划分摊于周期二～四（第 7–29 周），与 §6.3 页面数 4/8/8 对齐；云端已就绪端点直接联调，A1–A12 纳入对应周期前置任务。资质按总计划 **M1（第 1–6 周）启动申请**。

| 周期 | 周次 | 小程序工时 | 交付页面 | 核心范围 | 云端配合 | 门禁 |
| --- | --- | ---: | ---: | --- | --- | --- |
| 周期二 | 7–12 | 2.5 | 4 | 商城 6.1 可浏览：TDesign 接入、身份底座、首页/分类/详情/结算骨架、预拉取与内容展示 | A1、A9、A10（部分） | M2 |
| 周期三 | 13–20 | 8 | 8 | 商城 6.2/6.3 闭环、会员/接龙/代理商/报价/评价/客服/经营看板/租户积分 | A2、A3、A4、A7、A8、A10、A11 | M3 |
| 周期四 | 21–29 | 7.5 | 8 | 收银台、桌台点单、扫码建档、打印脱敏与真机、离线降级完整能力、分级同步、全链路验收 | A5、A6、A11、A12、外部调度、CloudRun | M4 |
| **合计** | **29 周（小程序跨 23 周）** | **18 人·天** | **20** | | | |

变更控制：每周期末更新里程碑状态与实际工时，**偏差 >20% 重排后续周期范围**；需求分析未冻结契约不进入功能开发，联调测试未通过不进入验收（`docs/development-plan-merchant-platform.md:340-342`）。**排期风险提示**：上表 2.5/8/7.5 人·天为总体计划基线，v1.6 新增的 TDesign 工程底座、隐私授权同步、请求层并发/单飞、原生状态订阅、端侧监控与 CI 流水线已超出周期二 2.5 人·天容量；开工前须将 §6.4 的平台/CI 基础设施前置到周期一末独立投入，或按偏差 >20% 重排周期二范围与工时，不得静默压缩测试与真机验收。

### 6.2 阶段任务拆解

**周期二（第 7–12 周，商城 6.1 可浏览，2.5 人·天）**

1. 接入 `tdesign-miniprogram`：锁定具体稳定版本、`app.json` 移除 `style: "v2"` 并声明 `lazyCodeLoading`、`requiredPrivateInfos`、`permission`、`__usePrivacyCheck__` 与全局 `t-toast`、`project.config.json` 配置 `packNpmManually`/`packNpmRelationList` 与质量开关及场景码调试入口、执行「构建 npm」并勾选编译 ES5、清理 `app.wxss` 全局 `button` 规则并抽离 `style/theme.wxss` CSS 变量，按 §3.1 规范改造现有 5 页；配置真实 AppID、`urlCheck: true`、分包与 `preloadRule`、`sitemap.json` 的 `disallow *`，建立 `components/`、`behaviors/`、`services/`、`model/` 分层、独立 ESLint/Prettier 与包体积门禁；接入微信隐私授权同步（`getPrivacySetting`/`onNeedPrivacyAuthorization`/`agreePrivacyAuthorization`）与 `utils/monitor.js` 端侧异常采集；**同批整改 `pages/print/print.js:19` 明文输出 `receiverPhone` 的安全缺陷**，并同步修订 `acceptance-stage2.md` 中小程序页面状态的自相矛盾表述（`:60,71,111` 与 `:101`）。
2. 改造 `utils/request.js`：从构建期注入的 `config.js` 读取网关地址，分类超时、并发队列 ≤10、同 ID 取消、401 单飞刷新并回放、指数退避 + 抖动重试（仅读与幂等写）、V4 错误码归一与断网快速失败；建立 `globalData` + `Behavior` 原生状态订阅；提取 `utils/scene.js`、`format.js`；`orderNo` 消除同毫秒碰撞、切换场景码清空购物车与顾客编号。
3. 配合云端上线 A1（openid 推导与 `scene_token`）、A9（预拉取）、A10（售后模板与内容公开端点）；首页接入预拉取、Banner、公告、首页模块注册表与静态页，详情接入售后模板 Markdown 与评价区；首屏使用 `t-skeleton` 占位、商品图用 `t-image` 懒加载，分享卡片携带短码并写访问日志（O13）；实现 §11 预缓存引擎（三级存储、LRU 淘汰、版本失效与命中/淘汰日志）并接入 P0 清单，首屏 `onReady` 后空闲分批预取，弱网/离线只读降级。
4. 验证：扫码解析 `MALL` 成功、停用/非商城码拒绝；商品白名单与空态正确；首页模块加载 P95 ≤ 500ms、预拉取首屏 ≤ 800ms、成功率 ≥99%、缓存命中率 ≥60%，首屏 ≤2s 按「预拉取 ≤800ms、骨架屏首绘、图片懒加载、分包预下载命中率」分项验收；隐私授权同步生效（未同意前隐私接口不调用）；`style: "v2"` 已移除、构建 npm 与 ES5 编译通过、主包 ≤2MB/单分包 ≤2MB、TDesign 组件在基础库 2.12.0～3.5.0 真机渲染正常。

**周期三（第 13–20 周，商城闭环与增长，8 人·天）**

1. 补齐购物车/地址/结算/支付/订单/物流/售后/评价 8 页：对接 A2 公开预支付与 `wx.requestPayment`、A3 顾客态地址与售后、A4 顾客订单列表与物流、A10 评价与凭证上传；服务端重算与三条账本回退、7 天售后期、退款佣金冲正；支付失败/取消/超时明确提示。
2. 补齐接龙报名页与代理商中心（A7/A8）：`scene_token` 解析、限购与库存校验、内容安全检测、5 步入驻引导、业绩/佣金/提现状态；身份证与收款账户前端不回显。
3. 补齐会员中心、商户主页与专属报价、经营看板、租户积分简版视图、客服与订阅消息入口（A5/A11）：站内客服会话页采用 TDesign Chat 组件并按 SSE 规范增量渲染（首 Token P95 ≤1s），地址/接龙/售后/会员资料统一 `t-form` 规则校验；`wx.requestSubscribeMessage` 在用户点击交互中调用并回传 `accept/reject/ban` 三态，头像昵称通过 `chooseAvatar`/`type="nickname"` 采集；区分顾客会员积分与租户积分 `DAILY_LOGIN`；角色裁剪矩阵按 §2.4 生效。
4. 验证：浏览→加购→结算→支付→发货→签收→售后→评价全链路通过；接龙超限购拦截率 100%、支付成功率 ≥95%；`scene_token` 过期/重复 401 重新扫码；商城列表与结算 P95 ≤ 500ms。

**周期四（第 21–29 周，收银与终端，7.5 人·天）**

1. 补齐收银台、桌台点单、扫码录入与分类维护（A5/A11）：被扫/主扫、折扣抹零上限与店主二次授权、外向屏状态联动与心跳、预约自取时段、库存三态（不暴露具体数字、不缓存）；**按 §12.8 实现收银台手机/平板横屏/PC 三档自适应布局、1-Tap 收银流、TDesign Design Token 视觉规范、断点切换状态保持与 PC 键盘转译**，并完成平板横屏真机与 PC 窗口拉伸验收。
2. 打印页真机化：基于周期二已脱敏的 `content_snapshot` 写 TCP 9100 / BLE 分包（仅 `RECEIPT`/`CUP_LABEL`，不执行 `MALL_ORDER`）；补打入口与独立审计；TCP 本门店网段校验、每票 `initialize()` 重置与 3 次退避重试（1s 起、上限 4s、指数退避 + 抖动），BLE 连接状态机（`IDLE→SCANNING→CONNECTING→SERVICES→WRITING→CLOSED`）、按机型 MTU 分包与 1s/2s/4s 退避重连，后台 5s 中断延后到下次前台补打；自动成功率 ≥98%、重复打印 0、补打完成率 ≥95%、延迟 ≤3 秒。
3. 离线降级与分级同步（A12）：9 项能力（健康检查 3 次失败、500 SKU 快照、50 单上限、租户收款码、本地手动打印、加密凭证、`client_event_id` FIFO、异常三态、降级横幅）、店长+财务复核转单、对账 sweep；可延迟队列与冲突转人工。
4. 联调与验收：外部调度 `POST /jobs/internal/run`（UTC 01:00、超时 ≥15 秒、指数退避与告警）、CloudRun 容器实例与 WS 联调、真实支付回调、真机压测、灾备演练、安全自检表、Runbook 与灰度上线。

### 6.3 与总体门禁的承接

| 门禁 | 总计划条件 | 当前状态（以验收单为准） | 小程序准出要求 |
| --- | --- | --- | --- |
| M2 | Web 订单/退款/订阅闭环；商城可浏览；公开白名单与物流回调生效；**未通过则暂停商城 6.2，先修支付与可见性** | 自动化通过，小程序页面状态在 `acceptance-stage2.md:60,71,111` 与 `:101` 自相矛盾；以 `:101` 与代码为准，需同步修订验收单 | 周期二 4 页 + 预拉取 + 白名单生效 |
| M3 | 商城全链路闭环；官网与单页上线；经营四页与预估；代理商/接龙/客服题库可用；**售后与账本一致性未过不得进入收银** | 通过，可进入阶段 4；真实 AI/`callback.wxcs`/真实支付回调暂记录 | 周期三 8 页 + 售后与三条账本一致性 + 接龙/代理商入口 |
| M4 | 收银主链路可用；打印与外向屏在约定硬件/网络下真机通过；全链路压测达标；安全自检全过；部署脚本与 Runbook 齐备；**未通过只可灰度，不得全量上线** | **未通过**：硬件真机、CloudRun 实例、外部调度、压测与灾备演练待执行；判定「仅可灰度，不得全量上线」 | 周期四 8 页 + 脱敏整改 + TCP/BLE 真机 + 压测 + 灾备演练 + 安全自检通过 |

### 6.4 CI/CD 与端云灰度发布流水线

1. **自动化构建与上传**：以官方 `miniprogram-ci` 为底座（可借鉴 `ruochuan12/mini-ci` 的 `--dry` 空跑、`.env` 分模式与版本描述约定），新增 `pnpm mp:preview` 与 `pnpm mp:upload`；代码上传密钥存 CI secret、配置 IP 白名单，禁止入仓；以官方 CLI `miniprogram-ci pack-npm` / `pack-npm-manually` 完成 npm 构建，`ci.preview` 生成体验二维码，`ci.upload` 指定 `version/desc/robot(1–30)` 并校验返回的 `subPackageInfo`（主包 ≤2MB、单分包 ≤2MB、总包 ≤20MB），失败阻断发布；`--mode` 按环境生成 `config.js` 完成网关地址注入（§1.4 #3）。
2. **三级质量门禁**：① 独立 ESLint/Prettier + `__tests__/miniprogram-*.test.ts` 静态检查；② `miniprogram-ci` 预览二维码冒烟与包体积断言；③ `miniprogram-automator` 核心链路真机自动化（扫码→预拉取→结算→支付状态→订单→售后、打印回执、离线补录）。界面与硬件最终效果仍按项目约定由用户手工复核，不做截图。
3. **端云联动灰度**：`config.js` 仅注入默认网关，云函数按「正式 + 灰度」蓝绿两套环境部署，端侧启动时请求服务端环境路由端点，由服务端按小程序 `version` 与 openid 白名单下发灰度网关（端侧仅接受预置白名单域名，非法域名回退默认网关），实现不重新提审的切流与回滚（参考微信支付团队云开发持续交付案例）；灰度 0%→10%→50%→100%，监控接口错误率、支付成功率与端侧异常摘要，异常时切回正式网关与上一稳定小程序版本；灰度完成后灰度环境转为正式环境。该策略以环境路由实现，**不引入端云双口径兼容层**（契合项目「不做兼容层」约定），使破坏性契约变更可在端云同步灰度下安全发布。

---

## 7. 测试与验收标准

### 7.1 测试分层

| 层次 | 覆盖内容 | 落点 |
| --- | --- | --- |
| 单元测试 | 金额分→元、状态文案、购物车合并与数量边界、场景码校验、`orderNo` 唯一性、`client_event_id` 生成、BLE 分包、优惠叠加顺序、限购与库存校验；`services/` 端点映射与 `model/` 枚举同 `packages/contracts` 一致性；预缓存命名空间隔离、TTL/LRU 淘汰、版本失效与配额降级 | `miniprogram/utils/*.test.ts`（或 `__tests__/miniprogram-*.test.ts`），`wx` API 以 mock 注入 |
| 契约测试 | V4 包络解包、字段白名单、`empty/emptyReason` 空态、未知错误码归一、401 恢复、`scene_token` 过期/重复、安全响应头 | `__tests__/miniprogram-contract.test.ts` |
| 集成测试 | 扫码→预拉取→首页→详情→加购→结算→支付→发货→签收→售后→评价；接龙报名→限购→支付→本人记录；代理商申请→入驻→业绩；收银→打印→回执；离线→幂等补录→审批转单；分级同步→冲突转人工 | 真机 + 线上环境冒烟，复用 `__tests__/mall-*.test.ts`、`terminal-miniprogram.test.ts` |
| 安全测试 | 端侧无密钥硬编码、不传 `tenant_id`、顾客只能读写本人地址/订单/售后/评价、日志脱敏、停用短码拒绝、回调 5 分钟防重放、打印小票不含手机号、身份证/收款账户不回显、Markdown 服务端 AST 白名单与 `rich-text` 受控节点渲染（不使用 DOMPurify） | 静态扫描 + 越权用例 + `docs/guide-security.md` §10 事实表核对 |
| 真机与性能 | 设备矩阵：手机竖屏（375/414px）、平板竖屏（768/834px）、平板横屏（1024/1194px）、PC 小窗/标准/宽屏（992/1200/1440/1920px），覆盖 iOS/Android/iPad/Windows/Mac 微信；基础库按 2.12.0（TDesign 最低）～3.5.0 分能力验证、TCP 9100 另验 ≥2.18.0；TCP 9100/BLE 成功率；**API P95 ≤ 500ms、首屏 ≤ 2s、回调 ≤ 1s**（商城列表与结算 P95 ≤ 500ms，预拉取首屏 ≤ 800ms，首 Token P95 ≤ 1s）；首屏拆为「预拉取 ≤800ms、骨架屏首绘、图片懒加载与缩略图、分包预下载命中率」四项可测指标，并区分冷启动/热启动与 Wi-Fi/4G/弱网口径（`subPackageInfo` 仅验证包体积，不替代运行时首屏测量）；写路径压测与限流；约定硬件/网络前提与压测报告留存 | 真机记录 + `miniprogram-automator` 核心链路自动化 + `docs/runbook.md` 压测报告 |
| 端侧可观测与 CI 门禁 | `wx.onError`/`wx.onUnhandledRejection`/`wx.onPageNotFound`/`onAppHide` 异常摘要与 `wx.getPerformance` 性能采集（含 `requestId/scene_code/基础库版本/页面路径`，禁报 openid/手机号）；`miniprogram-ci` 预览二维码冒烟与 `subPackageInfo` 体积断言 | 三级门禁（§6.4）+ `utils/monitor.js` + CLS info 级日志 |
| 灾备演练 | 隔离环境执行 `docs/runbook.md:47-60` 快照恢复（`OPS_SNAPSHOT_KEY` + `OPS_RESTORE_TOKEN` 双确认、`confirmation:"RESTORE"`、`"***"` 掩码跳过），恢复后运行 `credit_reconcile`、支付对账与 `takeout_reconcile` 并记录耗时、差异与回滚步骤 | 演练报告 + `cbos.snapshot_restore` 审计表 |

### 7.2 阶段验收门禁

| 门禁 | 通过标准 |
| --- | --- |
| G2（周期二） | 真实 AppID 与合法域名可用；`style: "v2"` 已移除、TDesign 版本锁定、构建 npm 与编译 ES5 通过、`lazyCodeLoading`/`requiredPrivateInfos`/`permission`/`__usePrivacyCheck__` 与隐私保护指引一致且隐私授权同步生效、独立 ESLint/Prettier 通过、`miniprogram-ci` 的 `subPackageInfo` 体积断言通过、页面仅经 `services/` 访问接口且跨页状态经 `globalData`+`Behavior` 同步、`sitemap.json` 为 `disallow *`、端侧异常采集可用；TDesign 组件在基础库 2.12.0～3.5.0 真机渲染正常；扫码解析 `MALL` 成功、停用/非商城码拒绝；预拉取 8 模块与缓存失效生效；首页/分类/详情/售后模板/静态页白名单与空态正确；不传 `tenant_id`、无成本/SKU 编码泄露；首页模块 P95 ≤ 500ms；`pages/print/print.js` 已去除明文收货手机号；隐私弹窗同意/拒绝/低版本三态与灰度路由域名白名单校验通过；§11 预缓存静态资源命中率 ≥60%（弱网/离线 ≥80%）、Storage 预缓存 ≤2MB/文件缓存 ≤20MB、首屏耗时劣化 ≤100ms、命中/淘汰/失效日志可用；§12 断点切换无截断/重叠/横向溢出、表单草稿与购物车状态保留、PC 默认导航栏与显式刷新/键盘交互通过 |
| G3（周期三） | 商城端到端闭环 + 接龙/代理商/会员/报价/经营入口通过；结算重算、订单号幂等、7 天售后期、退款审批分离与三条账本回退一致；`scene_token` 过期/重复 401；内容安全检测前置（命中不回显原文）；**售后与账本一致性未过不得进入收银** |
| G4（周期四） | 收银主链路、桌台点单、扫码建档可用，收银台 §12.8 三档布局、1-Tap 加购、热区 ≥44px、关键对比度 ≥7:1、结算按钮常驻与店主授权弹窗通过；打印小票脱敏整改通过且 TCP/BLE 在约定硬件/网络下真机通过；离线降级 9 项能力与异常三态、分级同步冲突转人工通过；`miniprogram-automator` 核心链路真机自动化通过；外部调度与 CloudRun 实例联调通过；端云蓝绿灰度切换与回滚演练通过；写路径压测、全链路压测、灾备演练、安全自检表与 Runbook 齐备；**未通过只可灰度，不得全量上线** |

### 7.3 安全与合规红线

遵循 `docs/development-plan-merchant-platform.md` §10 五条红线，并落实当前未实现项事实（`docs/guide-security.md:242-255`）：

1. **隐私与同意**：《隐私政策》、用户协议页、手机号单独同意与撤回机制、数据可携带性接口、GDPR/PIPL 专项代码当前均**未实现**，须在对应模块开工前补齐；`retention_policy` 仅为公开元信息字符串，不得当作合规能力。顾客注销时清除 `address_snapshot` 与售后 `reason` 中可识别信息（法定留存仅保留脱敏快照）；代理商身份证与收款账户加密存储、前端不回显；离线凭证加密（单笔 ≤2、整体 ≤100），本地不存 openid/手机号明文；`sitemap.json` 禁止多租户业务页被微信搜索索引；`getPhoneNumber`、`chooseAvatar`、`wx.requestSubscribeMessage` 均须在用户显式授权后使用，且调用前先经 `wx.getPrivacySetting`/`wx.onNeedPrivacyAuthorization` 与 `<button open-type="agreePrivacyAuthorization">` 同步微信侧隐私同意状态（未同步则接口被禁用报 `errno 112`），拒绝授权有明确降级路径，不静默采集。
2. **认证、传输与限流**：端侧禁止出现任何 API Key / Secret / 数据库凭证 / 内部密钥；所有请求经网关与云函数守卫，前端不传 `tenant_id`；金额与库存一律服务端重算；应用 §5.1 响应头基线与限流阈值；限流器 fail-closed 区分存储故障与真实超频，按作用域生成的主键规范化为 `[A-Za-z0-9_-]`；未实现项（2FA、敏感二次认证、熔断、配额管理、费用预警、短信服务端 60 秒限次、静态托管自定义响应头、helmet、KMS/Vault/SSM）不得假定生效，需按上线范围补齐并记录；**Markdown 渲染不使用 DOMPurify（WXML 无 DOM 且代码库未引入），改由服务端编译为受信任节点白名单 AST、小程序以 `rich-text` 受控节点渲染**，外链图片仅允许云存储域名。
3. **租户隔离与 BYPASSRLS**：静态 RL 策略之外，运行态 `service_role` 与表 owner 具 `rolbypassrls=true`，跨租户隔离当前依赖云函数显式 `tenant_id` 过滤与入参隔离测试；上线前须评估改用非 `BYPASSRLS` 角色，并将其列为环境侧决策与风险台账。
4. **输出脱敏与可观测**：响应字段白名单；手机号 `138****1234`、openid/身份证掩码；**打印小票与 `content_snapshot` 不含收货手机号与 openid，会员标识仅 `member_id` 后四位**，须整改 `miniprogram/pages/print/print.js:19`；日志单条 ≤512 字符、递归深度 ≤5、用户可控文本经 `sanitizeText` 防 CWE-117 日志注入、禁输出请求体/令牌/环境变量；异常摘要以 info 级 stdout 输出（CLS 仅采集 info 级），失败队列哨兵达 10 条输出 info 级 `[auditor][告警]` 且记录保留不删；生产错误堆栈不返回端侧；端侧 `wx.onError`/`wx.onUnhandledRejection`/`wx.onPageNotFound`/`onAppHide` 异常摘要以 info 级上报并携带 `requestId/scene_code/基础库版本/页面路径`，禁报 openid/手机号/令牌；`docs/logging.md:395-401` P2 监控端点 QPS/错误率/延迟分位仍为待办。
5. **【安全设计说明】与四组自检表**：凡涉及安全机制（限流、RLS、参数化查询、服务端代理、认证守卫、幂等键、内容审核），PR 描述或代码注释须附五要素（机制、实现、阈值及理由、合规引用、潜在风险与缓解）；Code Review 按「数据层、认证与授权、前端与小程序、配置与运维」四组自检表逐项通过，不通过不得合并；安全降级须书面记录并获审批。

### 7.4 验收单制度

每个阶段末输出《小程序阶段验收单》，**逐项列出每个测试用例的通过/失败**，不只给汇总统计；阶段验收单归档到 `docs/acceptance-stage*.md`，自动化测试报告归档到 `__tests__/` 对应目录（与总计划一致）；每周期末更新里程碑状态与实际工时，**偏差 >20% 重排后续周期范围**。提交前执行 `pnpm run typecheck`、`pnpm run lint`、`pnpm run test`、`pnpm run build`、`pnpm run cloudbase:build`、`pnpm run cloudbase:verify`，并按修改函数分批执行 `pnpm run cloudbase:deploy`，校验网关路由统一为 `Domain="*"`、`UpstreamResourceType=WEB_SCF`、`EnablePathTransmission=true`。

---

## 8. 上线与维护计划

### 8.1 上线前准备

| 类别 | 事项 | 责任时点 |
| --- | --- | --- |
| 资质 | 真实小程序 AppID、微信支付服务商资质与商户号绑定、子商户进件、支付宝 ISV 授权、美团服务商资质、物流助手/即时配送开通、订阅消息模板与 `WECHAT_MINI_APP_ID/SECRET`、CloudBase AI 模型配额、共享 AppID 数据分析维度 | M1 启动申请，P2 前到位 |
| 平台配置 | 合法域名（request 域名 TLS 1.2+）、业务域名、微信客服绑定、隐私保护指引、静态托管自定义响应头 | P4 前完成 |
| 环境 | 分域环境变量与密钥清单存 CloudBase 集成中心 / 服务端 `envKeys`，禁止默认回退值；`.env` 不入库；外部调度 `JOBS_INTERNAL_KEY` 与 `JOBS_ALLOWED_CIDRS`；CloudRun `DISPLAY_ANON_TOKENS`/`DISPLAY_INTERNAL_KEY` | P0 建立清单 |
| 合规 | 《隐私政策》、用户协议、手机号单独同意与撤回、数据可携带性、代理商身份证/收款账户加密、会员注销与地址/售后快照清理、库存不足支付后处置、接龙手机号导出授权、储值退款协议 | 对应模块开工前；未配套不得合并 |
| 运营数值 | 等级阈值、积分比例与有效期、充值赠送上限、券与积分同享、风控阈值、折扣/抹零上限、套餐价格、佣金与结算周期均由服务端配置下发，不硬编码 | 上线前确认 |
| 数据 | 商户档案、场景码、运费模板、公告与首页模块配置、订阅消息模板 ID 由 Web 后台初始化并校验 | P1 前 |

### 8.2 发布与灰度

1. **前置条件**：M4 门禁通过（含真机、压测、灾备演练与安全自检）；若 M4 未通过，按当前结论**仅可灰度，不得全量上线**。
2. 提审前以 `pnpm mp:preview` / `pnpm mp:upload`（§6.4）生成体验版并完成 G4 真机验收与全链路冒烟；在微信公众平台填报《小程序用户隐私保护指引》、类目、隐私接口与支付场景，配置代码上传密钥与 IP 白名单；上线前复核打印小票脱敏整改、`urlCheck: true` 与隐私授权同步生效。
3. 发布采用「体验版 → 灰度放量（先内部租户，再 10% → 50% → 100%）」，灰度期间监控接口错误率、支付成功率、打印回执失败率、离线补录积压、通知失败队列、租户积分预警与端侧异常摘要；端云按 §6.4 的蓝绿环境路由联动灰度，异常时切回正式网关与上一稳定小程序版本。
4. 回滚策略：小程序端保留上一稳定版本并支持微信版本回退；云端接口按云函数分批部署，保持包络与 DTO 兼容，必要时回滚对应函数版本与网关路由；PG 数据回滚按 `docs/runbook.md:47-60` 用加密数据快照在维护窗口执行，需 `OPS_SNAPSHOT_KEY` 与 `OPS_RESTORE_TOKEN` 双确认、`snapshot:manage` 会话与 `confirmation:"RESTORE"`，跳过 `"***"` 掩码字段，恢复后运行三类对账并记录审计。

### 8.3 运维与监控

| 项 | 机制 |
| --- | --- |
| 日志与可观测 | 异常摘要以 info 级 stdout 输出（CLS 仅采集 info 级），敏感字段递归脱敏、`sanitizeText` 防注入，`requestId` 贯穿端云链路；P2 待办：访问日志指标与监控端点（QPS/错误率/延迟分位）、变更前后 Diff、保留期清理自动化 |
| 限流与异常区分 | 公开接口 100 次/分钟/IP 基准，导出配额 + 审计，回调验签 + 5 分钟防重放，AI 客服按套餐 token 配额与费用预警；fail-closed 区分存储故障与真实超频，独立错误码/文案且可观测；作用域主键规范化为 `[A-Za-z0-9_-]` |
| 定时与对账 | `jobs` 为 HTTP 函数，外部调度 UTC 01:00 调用 `POST /jobs/internal/run`（超时 ≥15 秒、指数退避重试、失败告警，CLS 按 `[Jobs]` 检索），执行日聚合、7 日移动均值预估、积分过期、券过期与离线补录扫描；超时关单在 `/payment/internal/timeout-close`，积分/外卖对账在 `/credit/internal/reconcile` 与 `/service/admin/takeout/reconcile`；日终核对支付、退款、库存与三条账本 |
| 离线与降级 | 云函数不可用时启用有限离线草稿与本地手动打印，恢复后按 `client_event_id` 幂等补录，异常三态转人工审批，并人工对账；禁止静默吞异常为降级或限流 |
| 应急 | 支付通道异常时 `store.business_status=ABNORMAL` 并记录原因；持续降级/兜底先验证降级分支触发条件与异常来源，再怀疑外部依赖；参考 `docs/plan/05-支付安全与运维/灾备与应急方案.md` 与 `docs/runbook.md` |
| 预缓存治理 | 按 §11 监控 `cache_hit`/`cache_stale_serve`/`cache_evict`/`cache_quota_exceeded` 与命中率；命中率 <60%、淘汰率 >20%/小时或刷新失败率 >5% 时输出 info 级 `[cache][告警]`；租户/门店/用户切换或退出登录按命名空间清理；`docs/logging.md` P2 监控端点可用后补面板 |

### 8.4 维护与变更控制

- 需求或口径变更须同步修订本方案、`docs/plan/` 对应模块设计与 `docs/index.md` 索引，并附【安全设计说明】；阶段验收单自身矛盾（如 `acceptance-stage2.md` 小程序页面状态）须同批修正。
- 新增页面按 §3.1 目录与分包归组并在 `app.json` 注册；新增接口优先复用现有云函数与 `*_PATHS`，禁止在端侧复制业务规则。
- 每次改动后按工作日志规范记录到 `.codebuddy/memory/YYYY-MM-DD.md`，随该批最后一次提交一并提交，不单独成 commit。

---

## 9. 风险、阻塞与暂记录台账

### 9.1 外部依赖与暂记录项台账（对齐 `docs/development-plan-merchant-platform.md:501`）

| 项 | 当前状态 | 影响的小程序能力 | 推进条件 |
| --- | --- | --- | --- |
| 微信物流 Provider（真实轨迹/面单/预下单） | 暂记录 | C6 物流轨迹、O3 发货通知 | 小程序物流凭据与订单地址数据 |
| 订阅消息凭据（`WECHAT_MINI_APP_ID/SECRET`）与模板 | 暂记录 | C16 通知、O9 到期提醒、C14 审核结果 | 平台配置与模板申请 |
| 加量包购买支付回调联动 | 暂记录 | O6 租户积分余额与加量包 | 真实支付回调就绪 |
| 真实 AI 模型与 `callback.wxcs` | 暂记录（`AI_NOT_CONFIGURED` 留痕转人工） | C17 智能客服三级路由 | 模型配额与微信客服回调凭据 |
| 真实支付回调与支付宝通道 | 暂记录 | C6 支付、C14 接龙收款、A2 | 微信支付服务商资质、商户号绑定、支付宝 ISV |
| 外部定时调度 | 暂记录（CBF 不支持 timer、PG 无 `pg_cron` 权限） | C13 离线对账 sweep、O6 积分过期、O9 到期提醒 | 接入 `POST /jobs/internal/run` 外部调度 |
| CloudRun 容器实例与 `DISPLAY_*` 变量 | 暂记录 | O7 外向屏状态联动 | 部署容器并配置匿名/内部密钥 |
| 小程序实体终端真机与打印机/杯贴机 | 暂记录 | C9–C13、G4 | 真实 AppID、会话令牌、实体 TCP/BLE 设备 |
| 压测与灾备演练 | 暂记录 | G4、§7.1 | 真实支付与终端联调环境、隔离环境 |
| 运行态 RLS 角色风险（`BYPASSRLS`） | 暂记录（环境侧决策） | 全部跨租户隔离 | 改用非 `BYPASSRLS` 角色或维持显式过滤并强化测试 |
| Web 页面人工交互复核 | 暂记录 | Web 后台配置与小程序联调入口 | 用户手工复核，不做截图 |

### 9.2 实施风险

| 风险 / 阻塞 | 影响 | 处置 |
| --- | --- | --- |
| 资质延期（微信支付、支付宝 ISV、美团、物流、订阅消息） | C6/C14/C16 与上线时间 | M1 启动申请；未到位先做契约与 mock，不接真实资金；G2/G3 对应门禁不得跳过 |
| A1–A12 公开端点未落地 | 现有 5 页无法安全上线 | 纳入周期二～四前置任务，云端与端侧同批交付；禁止以端侧传 `customerId` 代替 openid 推导上线 |
| 运行态 `BYPASSRLS` 与隐私合规未实现 | 跨租户越权与 PIPL 风险 | 上线前完成环境侧决策与隐私政策/同意撤回/数据可携带性补齐；Code Review 四组自检表全过 |
| TDesign npm 构建与包体积 | 首次构建或真机渲染异常 | P0 固定稳定版依赖并执行「构建 npm」，提交前校验 `miniprogram_npm/` 与分包体积；页面按需引入组件 |
| 实体打印机/蓝牙杯贴机与真机网络不可用 | G4 无法完成 | 云端与端侧代码可先验收，真机项单独标记并阻塞全量上线 |
| 小程序切后台 5 秒网络中断 | 可延迟队列与打印任务丢失 | `onShow`/`onHide`/网络恢复补触发同步；打印延后到下次前台补打；服务端确认前不删本地记录 |
| 订单渠道与短码口径双口径 | 接龙/外卖统计偏差 | 按 §5.4 同步修订总计划裁决 6 与验收单，禁止双口径运行 |
| 隐私授权未同步致隐私接口被禁用（`errno 112`） | 涉及 `getPhoneNumber`/`chooseAddress`/`getLocation` 的页面不可用 | 按 §3.1 接入 `getPrivacySetting`/`onNeedPrivacyAuthorization` 与 `agreePrivacyAuthorization`，G2 覆盖同意/拒绝/低版本三态；未授权不发起隐私接口调用 |
| 上传密钥或灰度路由配置错误 | 无法发布或流量误切灰度环境 | 上传密钥存 CI secret + IP 白名单；灰度网关仅接受预置白名单域名，非法回退默认网关；灰度切换前演练回滚（§6.4） |
| 预缓存配额超限或 Storage 写入失败 | 预缓存失效或挤占 `offlineQueue`/`mallCart` 容量 | 业务预缓存 Storage ≤2MB、文件 ≤20MB，写入前 `wx.getStorageInfoSync()` 巡检并按 LRU 淘汰；仍失败降级为仅内存缓存并记 `cache_quota_exceeded`，禁止 `wx.clearStorageSync()`（§11） |
| 预缓存版本失效遗漏 | 旧公告/旧首页配置短暂展示 | 与 `prefetch:version:*` 对账、`onShow` 刷新过期项；权限/业务变更主动按命名空间失效；价格/库存/订单不进预缓存（§11） |

---

## 10. 证据索引

| 主题 | 代码依据 | 文档依据 |
| --- | --- | --- |
| 小程序现状 | `miniprogram/app.json`、`project.config.json`、`utils/{request,printer}.js`、`pages/**/*.js` | `docs/acceptance-stage4.md:41,52-55,60,68,75`、`docs/acceptance-stage2.md:101` |
| 云函数与 `jobs` | `cloudfunctions/*/function.config.ts`、`cloudfunctions/*/lib/response.ts`、`cloudfunctions/jobs/function.config.ts:4,13` | `docs/development-plan-merchant-platform.md:66,93,491,501`、`docs/runbook.md:14-25` |
| 云端端点与包络 | `cloudfunctions/*/routes/shared.ts`、`cloudfunctions/product/routes/mall.ts`、`cloudfunctions/order/routes/public.ts`、`cloudfunctions/scene/routes/public.ts`、`cloudfunctions/payment/routes/{public,payments}.ts`、`cloudfunctions/member/routes/{shared,internal}.ts`、`cloudfunctions/terminal/routes/print.ts`、`cloudfunctions/service/routes/{offline,cs}.ts` | `docs/framework.md:212-217` |
| 数据模型与幂等 | `packages/database/schema/0039_mall_domain.sql`、`0040_mall_rpc.sql`、`0042_mall_order.sql`、`0044_aftersale_domain.sql`、`0060_scene_engagement.sql`、`0062_agent_domain.sql`、`0064_collection_quote_domain.sql`、`0079_print_domain.sql`、`0081_terminal_ext_domain.sql` | `docs/plan/01-产品与需求/小程序商城能力规划.md` §4、`docs/development-plan-merchant-platform.md` §9 |
| 模块与功能范围 | `docs/plan/03-功能模块设计/00-模块设计索引.md` 及 4.1–4.37 各模块设计 | `docs/plan/01-产品与需求/小程序商城能力规划.md` §3/§5、`docs/plan/04-端与场景方案/小程序端能力.md` §1–§7、`运营增长能力.md`、`代理商与订单结算完整方案.md`、`离线降级收银方案.md`、`打印方案.md`、`收费模式.md`、`租户积分计费改造方案.md` |
| 工期、页数与门禁 | `docs/plan/06-工程规范与计划/开发计划.md` §6/§7 | `docs/development-plan-merchant-platform.md` §4/§5.3/§6.3/§7.3/§8.3/§11、`docs/acceptance-stage1.md`～`acceptance-stage4.md` |
| 安全、日志与运维 | `docs/guide-security.md:105-140,242-255`、`docs/logging.md:167-169,231-234,380-391,395-401`、`docs/runbook.md` | `docs/development-plan-merchant-platform.md` §10、`docs/guide-standards.md:275-290` |
| 小程序工程与 UI 规范 | `miniprogram/app.json`、`app.wxss`、`project.config.json`、`sitemap.json` | `/wechat-miniprogram` 官方文档技能、`/tdesign-miniprogram` 组件库技能（安装、npm 构建、移除 `style: "v2"`、组件清单与 CSS 变量主题、AI Chat 组件） |
| GitHub 开源工程实践 | `Tencent/tdesign-miniprogram-starter-retail`、`TDesignOteam/tdesign-miniprogram-starter`、`TencentCloudBase/awesome-cloudbase-examples`、`ruochuan12/mini-ci`、`wechat-miniprogram/mobx-miniprogram-bindings` | 见 §10.1 与 `docs/plan/06-工程规范与计划/开源参考与对比分析.md` |
| 端云交付与可观测 | `miniprogram/utils/{request,monitor}.js`、`miniprogram/behaviors/`、`pnpm mp:preview`/`mp:upload` | 微信《小程序隐私协议开发指南》、《miniprogram-ci 官方文档》、腾讯云开发持续交付案例（端云蓝绿灰度） |
| 预缓存设计（周期二落地） | `miniprogram/utils/precache.js`、`miniprogram/services/precache/`、`miniprogram/app.json` 的 `preloadRule` | 微信《Storage》《分包加载》《数据预拉取》官方文档、Workbox（precache/expiration/strategies）、`tuax/tua-storage`、§11 |
| 平板横屏与 PC 适配（周期二落地） | `miniprogram/utils/responsive.js`、`miniprogram/app.json` 的 `resizable`/`pageOrientation`、`t-row`/`t-col`、WXSS `@media` | 微信《大屏适配指南》《PC 小程序接入指南》《小程序大屏适配设计指南》、官方 `miniprogram-demo` 的 `packageExtend/pages/adapt/*`、TDesign 布局栅格与断点系统、§12 |
| 收银界面设计 | `packages/terminal/cashier/index`、`miniprogram/style/theme.wxss`、TDesign 组件 | Square for Retail / Toast iPad POS、TranzoPOS、客如云 POS 交互设计、TDesign Design Token、`docs/plan/06-工程规范与计划/开源参考与对比分析.md` §3.1/§9.3.1、§12.8 |

### 10.1 GitHub 开源参考与许可证边界

| 仓库 | 许可证 | 采纳的工程实践（仅设计约定，不复制业务代码） | 结合项目实际不采纳 |
| --- | --- | --- | --- |
| `Tencent/tdesign-miniprogram-starter-retail`（885 stars，零售行业模板，28 页） | MIT | `app.json` 的 `lazyCodeLoading: "requiredComponents"`、`requiredPrivateInfos`、`permission.scope.userLocation.desc`；`services/` + `model/` + `style/theme.wxss` 分层；锁定 TDesign 具体版本（模板为 `1.9.5`）；独立 ESLint/Prettier/lint-staged；按业务域分包；`condition.miniprogram.list` 调试入口 | `custom-tab-bar` 与固定 4 tab（本项目扫码与角色驱动，不设强制 tabBar）；`packNpmManually: false`（本项目 `miniprogram/` 自带 `package.json`，须设 `true`）；`sitemap.json` 的 `allow *`；发票页与 mock 数据（本项目多租户真实后端，发票为非目标） |
| `TDesignOteam/tdesign-miniprogram-starter`（通用模板） | MIT | `app.json` 全局 `usingComponents` 声明 `t-toast`；分包内 `chat`/`dataCenter` 组织印证；基础库 ≥2.16.1 时 `resolveAlias` 可选优化 | 固定 3 tab 与单店展示结构 |
| `TencentCloudBase/awesome-cloudbase-examples`（`miniprogram/subscription-message`、`tcb-shop`、`cloudbase-miniprogram-template`） | 无根 LICENSE（仅参考，不复制代码） | 订阅消息 `wx.requestSubscribeMessage` 在点击交互中调用、模板 ID 服务端配置；云开发商城与模板的分包/构建 npm 流程 | 端侧点击后直接请求云函数发送消息（本项目由服务端按业务事件幂等发送，端侧仅回传 `accept/reject/ban` 授权结果）；体验 mock 数据与单店模型 |
| `Tencent/tdesign-miniprogram` | MIT | 唯一引入的第三方 UI 依赖，按 MIT 保留版权声明；遵循官方组件清单与主题规范 | — |
| 微信官方 `miniprogram-ci`、`ruochuan12/mini-ci`（222 stars） | 官方文档 / MIT（以仓库实际为准） | CI 无头构建 npm、上传/预览、`robot` 1–30、`subPackageInfo` 体积断言、`--dry` 空跑与 `.env` 分模式 | 仅作开发期 DevDependency，不进入运行时；上传密钥与 IP 白名单仅在 CI 配置 |
| `wechat-miniprogram/mobx-miniprogram-bindings`（251 stars） | 以仓库 LICENSE 为准 | 仅作跨页状态管理选型对照 | 不引入：本项目采用原生 `globalData` + `Behavior` 订阅，契合「优先原生能力、不过度依赖第三方库」约定 |
| `GoogleChrome/workbox`（13094 stars） | BSD-3-Clause（以仓库为准） | 预缓存清单与版本化、`maxEntries`/`maxAgeSeconds` 过期与 LRU、StaleWhileRevalidate 与 CacheFirst 分级策略，`purgeOnQuotaError` 思路（§11） | 仅借鉴策略与限额模型；小程序无 Service Worker，不引入 Workbox 运行时 |
| `tuax/tua-storage`（47 stars，MIT） | MIT | `load({key, syncFn})` 将「读缓存 + 未命中/过期自动同步并回写」收敛为统一读取模型（§11） | 不引入该库：本项目自研轻量 `utils/precache.js`，仅复用其读取模型并叠加租户命名空间与文件缓存 |
| `wechat-miniprogram/miniprogram-demo`（7280 stars）与微信官方 `row/col` 扩展组件 | 以仓库/LICENSE 为准 | `resizable: true`、`frameset: true` 配置；`packageExtend/pages/adapt/*` 的伸缩/换行/侧边导航/分页/分层/横向扩展范式；24 份栅格与 768/992/1200/1920px 断点（§12） | 仅参考布局范式与断点数值，不复制示例业务代码；不额外引入 `@miniprogram-component-plus/{row,col}`，改用已锁定的 TDesign `t-row`/`t-col` |
| TDesign 设计体系（Layout 栅格与断点） | 随 `tdesign-miniprogram` MIT | 8px 网格、16px 槽、24px 安全边距、sm 768/md 992/lg 1200px 断点、992px 侧边栏收起、流式栅格与滚动条断点下调（§12） | 不直接套用 PC 侧边栏固定 232px 等 Web 端参数，按小程序内容区裁剪 |
| 行业成熟 POS（Square for Retail / Toast iPad POS、TranzoPOS、客如云） | 商业产品与公开设计文章，仅研读范式 | 大商品网格 + 常驻购物车 + 快捷结算 + 离线队列；1-Tap 加购与条码递增；大拇指可及热区、≥7:1 对比度、右侧抽屉与弹窗按钮充满容器（§12.8） | 仅采纳交互与视觉范式，不复制品牌资产、不引入其硬件/客户端代码；支付仍走服务端认证通道 |

与 `docs/plan/06-工程规范与计划/开源参考与对比分析.md` 七轮结论一致：**不存在可整体替代本方案的开源项目**，开源代码仅用于补强工程配置、分层与交互细节，不引入任何外部业务代码；LGPL/AGPL/GPL 或无许可证仓库的后端与业务实现一律不进入本仓库。

---

## 11. 预缓存设计（Precache）

### 11.1 定位与架构边界

预缓存是小程序端在「不阻塞首屏、不占满配额」前提下，提前把**页面静态配置、不可变接口数据与白名单图片**存到本地的轻量能力，目标是提高二次进入与弱网/离线只读展示的命中率，而非提供完整离线交易。与现有能力边界如下：

| 能力 | 载体 | 触发方式 | 与预缓存的关系 |
| --- | --- | --- | --- |
| 分包预下载 | 微信客户端代码包 | `app.json` 的 `preloadRule`（仅 Wi-Fi、同分包预下载总限额 2MB） | 代码包由框架管理，不进业务缓存；为预缓存提供「页面已就绪」前提 |
| 数据预拉取（C2/A9） | 服务端 `prefetch:*` 缓存 + 单次聚合响应 | 冷启动/扫码后一次调用 `public.prefetch`/`business.prefetch` | 与预缓存**共用资源清单与版本失效信号**；预缓存负责端侧持久化与淘汰 |
| 微信后台数据预拉取 | 微信客户端后台Fetch缓存（≤256KB） | 冷启动前微信服务器 HTTP GET，端侧 `wx.getBackgroundFetchData({fetchType:'pre'})` | 仅作首页公开静态配置的冷启动兜底，与端侧预缓存按 `version` 对账 |
| 离线降级收银（C13） | `localSkuSnapshot` + `offlineQueue` | 健康检查连续失败 3 次 | 复用 §11 文件 L3 通道（自身 ≤10MB，计入 20MB 文件额度）与监控日志；写队列完全独立 |
| 分级数据同步（O8） | `syncQueue` | 5/10/15/30 分钟批量 | 仅处理可延迟写事件，与预缓存读缓存互不混用 |

实现落在 `miniprogram/utils/precache.js` 与 `miniprogram/services/precache/`，**不引入第三方缓存库**；读取模型借鉴 `tuax/tua-storage` 的 `load({key, syncFn})`（未命中或过期自动同步并回写），淘汰与策略借鉴 Workbox 的 `maxEntries`/`maxAgeSeconds`/`purgeOnQuotaError` 与 StaleWhileRevalidate/CacheFirst/NetworkOnly 分级。

### 11.2 目标资源范围

**白名单（允许预缓存）**：

| 资源类 | 具体内容 | 来源端点 / 载体 | 读取策略 | TTL / 上限 |
| --- | --- | --- | --- | --- |
| 页面静态配置 | 首页模块注册表 `home_page_modules`、Banner、导航菜单、公告（受 `end_at` 约束）、`page_key` 静态页与售后模板的受信任 AST | `/content/public/{mini-program/items,announcements,terms,help/article}`、A9、A10 | StaleWhileRevalidate + 版本对账 | 300s（公告不超过 `end_at`）；静态页/AST 24h |
| 不可变业务配置 | 两级分类树 `categories`、公开配置白名单 `configs`、商户档案 `merchant_profile` | `/product/public/mall/category`、`/marketing/public/merchant/profile`、A9 | StaleWhileRevalidate | 300s |
| 白名单图片 | 首页 Banner 图、分类图标、商品主图缩略图、商户 logo、小程序码 | 云存储域名白名单内稳定 URL；`wx.getImageInfo` + `wx.saveFile` | CacheFirst | 7d（604800s）、文件 ≤60 个 |
| 离线降级快照 | 500 SKU 价格/规格快照（C13 专用） | C13 健康检查通过后按需写入 | 仅降级态只读 | 计文件 L3，自身 ≤10MB |

**黑名单（禁止预缓存，一律 NetworkOnly）**：`products` 动态价格与场景价、库存三态、`cartCount`、`userInfo`、`notifications`、订单与支付状态、售后与退款、地址与手机号、券/积分/储值、客户专属价、代理商业绩/佣金/提现、客服会话消息、`scene_token`、`accessToken`、任何 `admin.*`/`internal.*` 响应；含 openid/手机号/签名的响应与 `wx.request` 临时签名 URL 不得作为缓存键或缓存正文。租户/门店/用户不同视角的同名资源以命名空间隔离，不跨身份复用（与 §2.4、§7.3 一致）。

### 11.3 缓存触发时机

| 时机 | 动作 | 约束与预算 |
| --- | --- | --- |
| T0 冷启动 `App.onLaunch` | 仅同步读取 `precacheIdx` 元信息（目标 <10ms），注册 `wx.getBackgroundFetchData` / `wx.onBackgroundFetchData` 并读取 ≤256KB 后台预拉取数据 | **不发起任何预缓存网络请求**，不阻塞首屏；仅用后台配置兜底首屏静态区 |
| T1 首屏就绪后空闲 | 首页 `onReady` + `wx.nextTick` 后延迟 1500ms，按 P0 清单分批预取「首页模块、分类树、Banner 配置、静态协议页 AST、首屏 Banner 图」 | 每批 ≤2 个请求、请求间隔 ≥200ms、总预算 ≤1MB/10s；使用 `utils/request.js` 独立队列配额 ≤2（总并发 ≤10）；任一在途用户交互请求可 `RequestTask.abort()` 取消预缓存任务 |
| T2 页面切换前 / 预下载 | 由 `app.json` 的 `preloadRule` 在 Wi-Fi 下预下载下一跳分包；业务侧在首页 `onShow` 空闲时按路径预缓存详情首图与售后模板 AST；`onHide` 暂停未完成任务并保存进度 | 分包预下载仅 Wi-Fi、同分包限额 2MB；不预缓存价格/库存 |
| T3 网络恢复 / 切前台 | `wx.onNetworkStatusChange` 由断网恢复、`onShow` 距上次成功刷新 >5 分钟，补触发过期项刷新 | 先完成 `offlineQueue` 补录与强一致请求，再刷新预缓存；同 key 刷新单飞 |
| T4 后台数据预拉取 | 微信侧冷启动前 GET 配置地址返回公开首页配置串（≤256KB），端侧与本地版本对账 | MP 后台配置 HTTPS 地址与灰度比例；`wx.setBackgroundFetchToken` 仅设置会话标识（非 `accessToken` 明文），服务端校验 `appid + token`；响应不含价格/库存/个人信息 |

```mermaid
flowchart LR
    A["App.onLaunch：同步读索引 + 后台Fetch兜底"] --> B["首屏渲染（不发起预缓存请求）"]
    B --> C["onReady + 1500ms 空闲分批预取 P0 清单"]
    C --> D{"读取：key 命中？"}
    D -->|未过期| E["L1/L2/L3 直接返回 + cache_hit"]
    D -->|已过期| F["先返旧值 + 后台单飞刷新（SWR）"]
    D -->|未命中| G["NetworkOnly / syncFn 拉取并写入"]
    H["onHide / 弱网 / 离线"] --> I["暂停预取，只读已缓存静态资源"]
    J["网络恢复 / 版本变更"] --> K["先补录 offlineQueue，再刷新过期项"]
```

### 11.4 缓存存储策略

**三级载体与命名空间**：

| 层级 | 载体 | 内容 | 上限 | 生命周期 |
| --- | --- | --- | --- | --- |
| L1 内存 | `getApp().globalData.precache` | 当前会话热数据（首页模块、分类树） | ≤2MB | 进程存活；`onAppHide` 释放非活跃条目 |
| L2 Storage | `wx.setStorage` 异步 API | 不可变 JSON 与 `precacheIdx` 索引 | 业务预缓存 ≤2MB（占 10MB 总配额 20%）；单 key ≤100KB（远低于 1MB 硬限）；索引 ≤64KB | 按 TTL/LRU 淘汰；随代码包清理 |
| L3 文件 | `wx.getFileSystemManager` + `wx.saveFile` | 白名单图片与 C13 `localSkuSnapshot` | ≤20MB（远低于约 200MB 文件上限）；图片 ≤60 个；单文件 ≤1MB | 按 TTL/LRU 删除 `wxfile://` 文件 |

- **键名规范**：`mp:v1:{tenantScope}:{userScope}:{domain}:{key}`。`tenantScope` 取 `scene_code` 短哈希，`userScope` 取顾客/员工标识短哈希（匿名固定 `anon`），`v1` 为数据结构版本；结构变更升 `v2` 使旧缓存自然淘汰。图片键以 `fileId` 或去除临时签名 query 的稳定 URL 哈希命名。
- **索引表只存元信息**：`key/uri/version/size/etag/createdAt/expiresAt/lastAccess/hitCount/layer`，不存数据正文，防止索引自身膨胀；单 key 小于 100KB 可用同步读，大于 100KB 或批量写入一律异步。
- **容量与淘汰**：写入前 `wx.getStorageInfoSync()` 巡检总占用；超 2MB 或命中 `maxEntries` 时按「过期项 → 租户/门店不匹配项 → LRU（`lastAccess` 最旧）」顺序淘汰，并上报 `cache_evict`；写入失败（`exceed storage quota` 或单 key 超 1MB）触发配额清理，仍失败则降级为仅 L1 内存缓存并记 `cache_quota_exceeded`，**禁止 `wx.clearStorageSync()`**（会清掉登录态与离线队列）。图片文件用 `maxEntries=60`、`maxAgeSeconds=604800` 控制，与 Workbox ExpirationPlugin 口径一致。

### 11.5 更新与失效逻辑

- **版本对账**：服务端在 `prefetch:*` 缓存 Key 与响应中返回 `version`/`ETag`（变更 5 秒内失效，见 C2）；端侧 `onShow` 拉取轻量版本清单，对 `version` 不一致项标记 stale 并异步刷新，同 key 刷新单飞（Promise map 去重）。
- **读取策略**：`load({key, syncFn})` 统一读缓存；未过期直接返回（L1→L2→L3）；已过期先返回旧值并后台刷新（StaleWhileRevalidate），同时展示「更新中」轻提示；未命中走对应服务或按 NetworkOnly 实时请求，成功后按白名单决定是否回写。图片采用 CacheFirst + TTL 校验。
- **主动失效**：商品上下架、分类调整、场景价变更、配置更新、售后模板变更由服务端递增版本 Key；支付成功/订单状态变更/售后提交后主动清除关联展示缓存；租户/门店/用户切换、退出登录、401 不可恢复时按前缀批量 `removeStorage` 并删除对应本地文件。
- **代码包更新**：`wx.getUpdateManager()` 监听 `onUpdateReady` 提示重启；若数据结构变更则升 `mp:v1` → `mp:v2`，旧版本缓存自然淘汰，不做兼容层。

### 11.6 弱网与离线降级

- **网络分级**：`wx.getNetworkType` + `wx.onNetworkStatusChange` 区分 `wifi/4g/3g/2g/none`；弱网（2g/3g 或 RTT >800ms）停止新增预取，仅消费已命中缓存并展示「弱网，部分内容为上次更新」；分包预下载与图片批量预取仅在 Wi-Fi 下执行。
- **离线只读**：`none` 或健康检查连续失败 3 次进入 C13 降级态时，预缓存只读不写；首页/分类/静态页/已缓存图片照常渲染并标注「离线数据，最后更新 HH:mm」；价格、库存、支付、下单、券/积分/会员识别显式置灰不可用，与 C13「不可用能力清单」一致。
- **恢复顺序**：网络恢复后先补录 `offlineQueue`（按 `client_event_id` 幂等），再刷新预缓存过期项，避免预缓存抢占补录带宽。
- **失败退避**：预缓存失败不弹窗、不阻塞主链路；同资源连续失败 3 次后暂停 10 分钟（指数退避 + 抖动），并通过 `utils/monitor.js` 记录 info 级摘要，避免弱网雪崩。

### 11.7 监控与日志

| 指标 | 触发点 | 用途 |
| --- | --- | --- |
| `cache_hit` / `cache_miss` | 每次 `load`，标注 `layer=L1/L2/L3` | 分层命中率与预取收益 |
| `cache_stale_serve` | 过期旧值先返回 | 陈旧内容占比 |
| `cache_write` / `cache_refresh` / `cache_invalidate` | 写入、后台刷新、主动失效 | 更新链路可观测 |
| `cache_evict` / `cache_quota_exceeded` | LRU/过期淘汰、配额写入失败 | 容量压力与降级观测 |
| `cache_prefetch_duration` | T1/T3 批次完成 | 预缓存耗时与首屏影响 |

- **日志格式**：`utils/monitor.js` 输出 info 级单行 JSON 摘要（CLS 仅采集 info 级），携带 `event/keyHash/layer/size/ageMs/requestId/scene_code/基础库版本/页面路径`；单条 ≤512 字符、递归深度 ≤5、用户可控文本经 `sanitizeText` 防 CWE-117 日志注入，**禁报 openid/手机号/令牌/签名 URL query**；每 5 分钟或 `onAppHide` 聚合上报一次，避免逐条刷屏。
- **告警阈值**：静态资源命中率 <60%、弱网/离线命中率 <80%、淘汰率 >20%/小时、`cache_quota_exceeded` >0、刷新失败率 >5% 时输出 info 级 `[cache][告警]`；`docs/logging.md:395-401` P2 监控端点就绪后补 QPS/延迟分位面板。

### 11.8 性能与内存约束及验收

- **首屏不劣化**：启动仅读索引（<10ms），T1 在 `onReady` + 1500ms 后启动并受队列配额 ≤2、总预算 ≤1MB/10s 约束；用户交互请求抢占时预缓存任务可被 `RequestTask.abort()` 取消；验收要求首屏 ≤2s 且相对关闭预缓存劣化 ≤100ms。
- **内存与配额**：L1 ≤2MB、Storage 业务预缓存 ≤2MB、文件缓存 ≤20MB、索引 ≤64KB；`wx.setStorage` 总占用定期巡检，不得挤占 `offlineQueue`、`localSkuSnapshot`、`mallCart`。
- **验收用例**（纳入 §7.1 单元测试、§7.2 G2 与真机冒烟）：命名空间隔离与租户/用户切换清理；TTL 过期与 LRU 淘汰；版本失效与 StaleWhileRevalidate；配额超限降级为仅内存且不调用 `clearStorageSync`；弱网停取、离线只读与恢复后先补录；命中/淘汰/失效日志与告警阈值逐项通过/失败记录。

---

## 12. 平板横屏与 PC 端自适应适配

### 12.1 目标设备类型与布局适配策略

同一套微信小程序代码覆盖三类设备，**不另做独立 PC 桌面客户端或 H5 复制版**；按微信官方《大屏适配指南》将设备分为小屏手机、中屏平板、大屏 PC：

| 设备类 | 典型宽度与形态 | 核心策略 | 关键配置 |
| --- | --- | --- | --- |
| 手机竖屏 | 320–767px，`xs` | 单列卡片流、底部固定操作区、抽屉式次级导航；沿用现有 5 页与 `rpx` 等比缩放 | 默认，不额外声明 |
| 平板竖屏 / 横屏 | 768–1199px，`sm`/`md`；iPad 等 | `sm` 双列栅格与折叠导航；`md` 横屏启用侧边导航 + 主内容双列、商品详情/订单左右分栏；收银台以 `md` 横屏三栏为主力形态 | `resizable: true`、`window.pageOrientation: "auto"`；收银台默认 `auto` 以兼容手机竖屏，仅门店固定横屏设备按租户配置覆盖 `pageOrientation: "landscape"`（§12.8） |
| PC 桌面端 | ≥1200px，`lg`/`xl`；Windows/Mac 微信可自由拉伸窗口 | `lg` 侧边导航 232px + 内容区 24 份栅格多列；`xl` 内容最大宽度 1440px 居中、超宽三栏（导航 + 列表 + 详情）；手势转译为鼠标/键盘 | `resizable: true`；**默认导航栏**（PC 大屏模式不支持自定义导航栏）；`frameset: true` 仅在评估与自研双栏不冲突后启用 |

**官方能力边界（必须遵守）**：
- `app.json` 顶层 `resizable: true` 开启大屏模式后，iPad/PC 可自由拉伸窗口，框架通过 `Page.onResize` / 组件 `resize` 通知尺寸变化；`wx.onWindowResize` 不是推荐方式。
- **未接入 `resizable` 时**由框架被动缩放（0.75x–1x 缩小、1x–1.5x 单栏放大、1.5x–2x 自动双栏），本项目显式接入大屏模式，不依赖被动缩放与框架自动双栏。
- PC 大屏模式不支持自定义导航栏，Navigation Bar / Tab Bar 高度保持框架默认；PC 特有能力 `wx.onKeyUp`/`wx.onKeyDown`、二维码支付（5 分钟有效、手机扫码账号须与 PC 一致，另可推送手机）、拖入文件打开（基础库 ≥3.7.5）、Windows 添加到桌面，仅作增强不作为唯一路径。

### 12.2 响应式断点规则与布局切换逻辑

断点对齐微信官方 `row/col` 与 TDesign 设计体系（24 份栅格、8px 网格基数、16px 槽宽、24px 安全边距）：

| 断点 | 宽度范围 | 对应设备 | 栅格与导航形态 | 典型布局 |
| --- | --- | --- | --- | --- |
| `xs` | < 768px | 手机竖屏 | 单列（24 份）、抽屉/底部入口 | 卡片流 + 固定底栏 |
| `sm` | 768–991px | 平板竖屏 / PC 极窄窗 | 2 列（12+12 份）、导航折叠为图标栏 | 分类树 + 商品双列 |
| `md` | 992–1199px | 平板横屏 / PC 小窗 | 侧栏展开/收起切换（992px 阈值）、2–3 列 | 列表 + 详情左右分栏起步 |
| `lg` | 1200–1919px | PC 标准窗口 | 侧栏固定 232px + 内容 24 份栅格、3–4 列 | 多列商品 + 双栏订单/收银 |
| `xl` | ≥ 1920px | PC 宽屏 | 内容最大宽度 1440px 居中、三栏 | 导航 + 列表 + 详情常量区 |

**切换逻辑（CSS 为主、JS 为辅）**：
1. **视觉布局**用 WXSS `@media (min-width: 768px)`、`(min-width: 992px)`、`(min-width: 1200px)`、`(min-width: 1920px)` 与 `@media (orientation: landscape)` 声明，断点取值较主流屏宽略下调以规避 PC 滚动条出现/消失导致的抖动（借鉴 TDesign 断点策略）。
2. **结构差异**用 `<match-media>` 与 `wx.createMediaQueryObserver` 做组件局部条件渲染（如「侧边导航 vs 抽屉导航」「显式刷新按钮 vs 下拉刷新」），避免 CSS 隐藏但事件仍绑定。
3. **状态同步**由 `utils/responsive.js` 在 `Page.onResize` / 组件 `resize` 中统一计算 `{ breakpoint, orientation, deviceClass, windowWidth, windowHeight }`，**防抖 150ms + 16px 滞回**（宽度在断点 ±16px 内波动不触发切换），写入 `getApp().globalData` 并经 `behaviors/` 发布；`wx.request` 与 §11 预缓存按 `tenantScope/userScope/domain` 建键，**不把视口尺寸纳入缓存键**，断点切换不导致缓存失效。
4. **宽屏尺寸约束**：`rpx` 以 750rpx 为基准，在 PC 宽屏会等比放大导致元素过大，故 `md` 及以上改用 `px` + `max-width` 容器与 TDesign 8px 网格；商品卡片最小 220px、最大 320px，超出自动换行；字体与行高按 TDesign 断点统一，不随窗口无限放大。

### 12.3 横竖屏与移动端 / PC 端兼容处理

| 场景 | 兼容策略 |
| --- | --- |
| 竖屏 ↔ 横屏切换 | `onResize` 保留表单草稿、购物车 `mallCart`、滚动位置与筛选条件；**不重拉价格/库存等强一致数据**，仅刷新布局与图表尺寸；平板横屏下蓝牙/打印页仍受「前台完成、切后台 5 秒中断」约束（§2.1 C12） |
| 移动端 → PC 端 | 手势转译：下拉刷新 → 固定「刷新」按钮（PC 下拉不友好）；左滑返回 → 返回按钮 + `Esc`；长按菜单 → 显式操作按钮/右键；悬浮工具栏改为稳定停靠区；补充 `wx.onKeyUp`/`wx.onKeyDown`（`Esc` 关弹窗、`Enter` 提交搜索、`Ctrl/Cmd+K` 聚焦搜索框，输入态不拦截）；支付走 PC 二维码支付或推送手机，不强制 `wx.requestPayment` |
| PC 端 → 移动端 | 功能集合不删减，仅将 PC 侧栏与双栏折叠为抽屉与单列 Tab/分步；PC 特有 API（键盘、拖入文件）不作为唯一入口；移动端保持现有 5 页路径与交互 |
| 低版本与能力缺失 | 基础库 <2.12.0 或无 `resizable`/`match-media` 时回退到框架默认缩放与单列布局，核心交易与打印功能不阻断；不新增端云兼容层，仅做平台能力降级呈现 |

> 注：硬件执行仍限移动/平板终端（§2.1 C12、§2.3）；**PC 端只做订单查看、经营看板与配置管理，不直连 TCP/BLE 打印机**，商城订单凭证由 Web 浏览器原生打印。

### 12.4 需适配的核心页面与组件范围

| 页面 / 组件 | `xs` 手机 | `sm`/`md` 平板横竖屏 | `lg`/`xl` PC |
| --- | --- | --- | --- |
| 商城首页 | 单列 Banner + 卡片流 | 2 列商品网格 + 折叠分类 | 侧边分类 + 3–4 列商品 + 推荐区 |
| 分类检索 | 横向标签 + 单列列表 | 左侧分类树 + 右侧双列 | 左侧分类树 + 右侧 3–4 列 + 属性筛选栏 |
| 商品详情 | 主图上下堆叠 + 规格弹层 | 左图右信息双栏 | 左图集 + 中规格/售后说明 + 右购买卡片三栏 |
| 购物车 / 结算 / 支付结果 | 单列清单 + 底部栏 | 商品清单与金额汇总上下分区 | 左侧清单 + 右侧金额/优惠/支付二维码 |
| 订单列表 / 详情 / 物流轨迹 | 单列卡片 + 单页详情 | 左右分栏起步 | 左列表 + 右详情/轨迹常量区（多栏联动） |
| 收银台 / 桌台 / 打印 / 离线 | 收银台：单列商品 + 底部结算栏 + 购物车抽屉（§12.8） | 收银台：分类栏 + 商品网格 + 右侧订单结算三栏（§12.8） | 收银台：侧栏 + 商品区 + 订单结算区 + 外设状态；桌台/打印/离线同构分栏 |
| 会员中心 / 经营看板 / 租户积分 | 单列卡片 + Canvas 单列图 | 2 列指标卡 + 图表 | 侧边导航 + 多列指标 + 宽屏图表 |
| 通用组件 | `t-row`/`t-col` 24 份栅格、导航容器（侧栏/抽屉切换）、`t-form`（单列）、`t-dialog`/`t-popup`、`t-toast`、`t-result`、`t-empty`、`t-skeleton`、`t-image` 懒加载、`t-pull-down-refresh` | 表单双列、弹窗居中限宽 | 表单双列/分组、表格化列表、显式刷新按钮、停靠工具栏 |

### 12.5 交互体验一致性要求

| 维度 | 一致性要求 |
| --- | --- |
| 导航 | 菜单数据、权限码过滤与跳转白名单全端共用一套；仅呈现形态变化（侧栏 / 图标栏 / 抽屉 / 底部入口），不出现某端越权入口 |
| 滚动 | PC 端导航栏固定、主内容区独立滚动；长列表优先分页而非无限滚动；横竖屏切换保持滚动锚点，不重置到顶部 |
| 弹窗 | 宽屏居中且限宽（建议 ≤560px）、不随窗口拉伸变形；`t-dialog` 支持 `Esc` 关闭与焦点回退；`t-popup` 在 PC 采用锚点/指针跟随而非全屏底部抽屉；同文案同错误码 |
| 表单与反馈 | `t-form` 的 `rules` + `validate` 全端共用；PC 支持 Tab 顺序与 `Enter` 提交；Toast/Loading/Result 的触发条件、文案与时长一致 |
| 刷新与加载 | 移动端保留下拉刷新，PC 强制提供稳定「刷新」按钮；骨架屏与空态文案全端一致 |
| 键盘与鼠标 | PC 增加 hover/focus 态与快捷键，但所有操作均可由鼠标点击完成；快捷键在输入框聚焦时不劫持 |
| 状态与性能 | 断点切换不改缓存、不重拉强一致数据；首屏 ≤2s 与 §11 预缓存收益不因宽屏劣化；`miniprogram-automator` 与真机矩阵覆盖断点切换 |

### 12.6 开源实现选型与差异对比

| 参考对象 | 关键实现 | 本项目选型 | 差异与理由 |
| --- | --- | --- | --- |
| 微信《大屏适配指南》/《PC 小程序接入指南》/《小程序大屏适配设计指南》 | `resizable`、`pageOrientation`、`match-media`、`row/col`、分栏模式、手势转译与弹窗/刷新规则 | **采纳为规范基线** | 官方约束优先：PC 大屏不支持自定义导航栏、未适配时被动缩放与双栏 |
| `wechat-miniprogram/miniprogram-demo`（7280 stars，`app.json` 含 `resizable: true`、`frameset: true`） | `packageExtend/pages/adapt/*` 七类范式：`telescopic`（伸缩）、`linebreak`（换行）、`sidenavigation`（侧导航）、`pagination`（分页）、`freelayout`（自由布局）、`layeredpresentation`（分层呈现）、`horizontalexpansion`（横向扩展） | **采纳布局范式**，不复制示例业务代码 | 官方示例覆盖手机/平板/PC 场景，直接映射 §12.4 页面策略 |
| 微信官方 `@miniprogram-component-plus/{row,col}` | 24 份栅格；xs <768 / sm 768–992 / md 992–1200 / lg 1200–1920 / xl ≥1920px | **仅作断点基线对照，不引入** | 与 TDesign 断点一致，`xl` 更细但会新增 npm 依赖；本项目已锁定 TDesign |
| TDesign 小程序 `t-row`/`t-col` 与设计体系 | 24 份栅格；sm 768 / md 992 / lg 1200px；8px 网格、16px 槽、24px 安全边距；992px 侧边栏收起；流式栅格最小 768px | **采纳为组件实现** | 与 §1.4 #1 已锁定的 TDesign 一致，避免多套栅格与样式冲突；不照搬 Web 端固定 232px 侧栏等参数 |
| HarmonyOS `GridRow` 断点（320/600/840vp） | 多断点自适应列数 | **仅跨端思想参考** | 断点数值基于 vp，与微信小程序 px 断点不同，不直接套用 |
| 框架默认缩放 / 自适应双栏 | 未开 `resizable` 时 1.5x–2x 平台自动双栏 | **不采纳** | 本项目角色驱动入口与多栏布局需显式控制，不依赖框架被动适配 |

### 12.7 测试与验收

- **设备矩阵**（纳入 §7.1 真机与性能）：手机竖屏 375/414px、平板竖屏 768/834px、平板横屏 1024/1194px、PC 小窗/标准/宽屏 992/1200/1440/1920px；覆盖 iOS/Android/iPad/Windows/Mac 微信与开发者工具 PC 自动预览。
- **验收用例**（纳入 §7.2 G2/G4 与《小程序阶段验收单》）：逐项通过/失败列出断点切换无截断/重叠/横向溢出；横竖屏切换表单草稿与购物车保留；导航权限一致；弹窗不形变且可 `Esc` 关闭；PC 显式刷新与键盘快捷键；PC 二维码支付；§11 预缓存命中不因断点切换失效；首屏 ≤2s 不劣化；**收银台专项（§12.8）**：三档布局无遮挡、断点切换订单草稿与扫码输入态保留、折扣/抹零店主二次授权弹窗、平板横屏 TCP/BLE 真机打印与 PC 不直连硬件提示。

### 12.8 收银界面自适应专项设计

收银台（`packages/terminal/cashier/index`）是门店高频操作界面，按「商品点选区 + 订单清单区 + 结算操作区 + 状态条」四块做响应式重组，保证收银员在手机竖屏、平板横屏与 PC 窗口下都能单屏完成「选品 → 改价/折扣 → 收款 → 出票」而不频繁跳转。

**设计基线**：参考 Square for Retail / Toast iPad POS 与 TranzoPOS 的成熟三区范式（**可定制大商品网格 + 常驻购物车 + 快捷结算 + 离线队列**）及客如云 POS 的人机交互原则（大拇指可及热区、简化流程、大点击目标、高对比度、右侧抽屉优于居中弹窗、统一框架布局），全部基于已锁定的 **TDesign 组件与 Design Token** 实现，不引入新 UI 库、不复制品牌资产；界面美观现代但不牺牲高峰期的速度与可靠性。

**方向策略**：页面默认 `pageOrientation: "auto"`，兼容手机竖屏与平板横竖屏；仅门店设备固定横屏时按租户配置覆盖 `landscape`。方向变化由 `Page.onResize` 经 `utils/responsive.js` 防抖后驱动，不重新初始化页面数据。

**三档断点布局**：

| 断点 | 布局结构 | 关键约束 |
| --- | --- | --- |
| `xs` <768px 手机竖屏 | 顶部状态条（被扫/主扫、会员识别、外向屏/打印状态）→ 分类横滑 + 2 列商品卡 → 底部固定「订单摘要 + 应付金额 + 结算」栏；点击订单摘要展开购物车抽屉，折扣/抹零在结算前弹层处理 | 操作热区 ≥88rpx；订单清单以抽屉呈现，不遮挡主扫二维码 |
| `sm` 768–991px 平板竖屏 | 左侧分类栏 128px + 中部商品 2–3 列 + 右侧固定订单清单（约 1/3 宽度）；底部金额与结算栏常驻 | 商品卡最小宽度 180px，超出换行；主扫二维码在右侧订单区上方展示 |
| `md` 992–1199px 平板横屏（**门店收银主力形态**） | 顶部全宽状态条 + 三栏约 1:3:1 比例：左分类导航 160px、中商品网格 3–4 列（自适应换行）、右订单结算区 320–360px（清单 + 应付试算 + 折扣抹零 + 结算按钮） | 常驻购物车与结算按钮始终可见（参考 Square/TranzoPOS 三区）；商品价与预估可销售杯数在状态条或商品卡展示；折扣/店主二次授权用居中限宽 ≤560px 弹窗，长订单详情改用右侧抽屉而非居中弹窗（客如云范式） |
| `lg`/`xl` ≥1200px PC 桌面 | 侧边导航 232px + 左商品区（分类侧栏 + 4–6 列网格）+ 右订单结算区 380px + 可选外设/外向屏状态栏；超宽时内容最大宽度 1440px 居中 | 长清单在主内容区独立滚动；表格化订单行与键盘操作；PC 仅显示「打印任务待终端执行」提示，不直连 TCP/BLE |

**核心组件响应式排布**：

| 组件 | `xs` | `sm`/`md` | `lg`/`xl` |
| --- | --- | --- | --- |
| 分类导航 | 横向标签滑动 | 左侧固定 128–160px | 左侧固定侧栏 + 二级筛选 |
| 商品网格 | `t-row`/`t-col` 2 列 | 2–4 列按最小宽度换行 | 4–6 列 + 条码快速定位 |
| 订单清单 | 底部购物车抽屉 | 右侧常驻分栏 | 右侧常驻 + 行内数量/删除 |
| 金额与结算栏 | 底部固定单行 | 右下角固定区 | 右下角固定区 + 快捷键提示 |
| 被扫/主扫二维码 | 顶部切换 + 居中弹层 | 右侧订单区上方 | 右侧独立卡片，支持放大 |
| 会员识别与估算杯数 | 顶部状态条折叠 | 顶部状态条常驻 | 顶部状态条 + 会员卡片侧展 |
| 折扣/抹零与店主授权 | 全屏限宽弹层 | 居中限宽弹窗 | 居中限宽弹窗 + Tab 焦点 |
| 外向屏/打印/离线状态 | 顶部横幅 | 顶部状态条 | 顶部状态条 + 右侧状态栏 |

**状态保持与交互转译**：订单草稿与购物车存 `getApp().globalData` 并经 `behaviors/` 订阅，断点切换不清空、不重拉价格与库存；已发起的支付轮询、折扣授权与打印任务回执不因布局切换中断；扫码输入框在横竖屏切换后按断点重新聚焦（`md+` 下支持 `Ctrl/Cmd+K` 或 `/` 聚焦条码框、`Enter` 加购/结算、`Esc` 关闭弹层，输入态不劫持）。商品库存三态与预估可销售杯数仍由服务端下发、端侧不缓存（§2.1 O11、§2.2 O4）。

**离线降级与硬件边界**：健康检查连续失败 3 次进入 C13 降级态时，顶部降级横幅全宽置顶且不被遮挡；本地 500 SKU 快照商品区仍按断点分栏，租户自有收款码在 `md+` 固定右侧区、`xs` 底部弹层展示；本地草稿队列入口常驻状态条，不依赖易出可视区的悬浮球。**蓝牙杯贴与 TCP 小票仅由移动/平板终端执行并受前台完成约束（§2.1 C12），PC 端只展示任务状态与补打入口，不直连外设**；桌台点单、打印页、离线页复用同一套三栏骨架与状态条。

**成熟 POS 范式参考与选型**：

| 参考对象 | 成熟做法 | 本项目采纳 / 不采纳 |
| --- | --- | --- |
| Square for Retail / Toast iPad POS | 可定制大商品网格、商品图+价格+规格数一目了然、顶部快捷分类与折扣入口、常驻购物车与快速结算、离线队列 | **采纳**：常用商品/快捷分类置顶、大商品卡、常驻订单区、C13 离线队列；不复制品牌视觉与资产 |
| TranzoPOS（POS basics） | 三区布局（商品网格 / 购物车 / 操作栏）；点按加购、重复点按递增、条码与搜索、行内改数量与折扣、关联会员、一键清空 | **采纳**：完整 1-Tap 交互流与行内操作（见下）；会员识别与价格均服务端鉴权 |
| 客如云 POS 交互设计 | 大拇指可及热区（高频操作靠左右/顶部）、弹窗底部行动按钮充满容器、高对比度（关键 Tab ≥7:1）、长详情用右侧抽屉而非居中弹窗、统一框架布局 | **采纳**：热区 ≥44px、按钮充满容器、对比度 ≥7:1、订单详情右侧抽屉、三档统一骨架；不引入其硬件驱动 |
| 项目既有开源结论（`docs/plan/06-工程规范与计划/开源参考与对比分析.md` §3.1/§9.3.1） | `yshop-drink` 堂食/自取/收银统一订单模型；FloCafe 五档角色与 fail-closed；ICEPOS 依赖本地 C/S 客户端与钱箱 | **采纳**统一 `channel` 订单模型与角色权限；**不采纳** ICEPOS/Store-POS 的桌面客户端、扫码枪与钱箱控制 |

**便捷交互清单（1-Tap 收银流）**：

| 场景 | 便捷设计 | 约束 |
| --- | --- | --- |
| 条码与搜索 | 顶部扫码/搜索框常驻并自动聚焦，`wx.scanCode` 命中即加购、重复扫同码数量 +1；支持名称/条码/规格模糊匹配 | 商品与价格由服务端 `/order/pos/checkout/preview` 试算，端侧不缓存价格 |
| 高频选品 | 「常用商品 / 热销 Top10」作为默认快捷分类置顶；商品卡点按 1 次加购并显示角标数量，右上角进入规格选择 | 售罄置灰不可点，库存三态由服务端下发（§2.2 O11） |
| 订单调整 | 行内 `t-stepper` 改数量、左滑删除、点击行展开单品折扣；订单头一键清空（`t-dialog` 二次确认） | 单品/整单折扣与抹零上限由服务端配置与角色校验，超限触发店主二次授权（§2.1 C9） |
| 关联顾客 | 订单区会员字段点击即识别，显示等级/积分/券摘要与常用商品，不展示完整手机号；会员价自动应用 | 店员端会员识别卡片按 `tenant_id + store_id` 过滤（§2.2 O1） |
| 结算试算 | 默认应收金额常驻，快捷抹零/整单折扣按钮，优惠明细折叠展示；结算按钮始终可见且为全宽主按钮 | 应付金额与优惠叠加顺序以服务端试算为准（§2.1 C5） |
| 收款与反馈 | 被扫/主扫一键切换、默认金额与常见快捷金额；加购用 `t-toast` + 角标轻反馈，不打断连续点按；成功/失败用 `t-result` 明确文案 | PC 走二维码支付（5 分钟有效），手机/平板走 JSAPI（§12.1） |

**基于 TDesign Design Token 的视觉规范**（统一写入 `miniprogram/style/theme.wxss`，禁止硬编码色值）：

- **色彩语义**：`--td-brand-color`（#0052d9）用于主操作与选中态、`--td-brand-color-light` 用于浅选中底；`--td-success-color` 表示支付成功/库存充足、`--td-warning-color` 表示库存预警/离线降级、`--td-error-color` 表示售罄/超限/失败；背景层级用 `--td-bg-color-page` 画布、`--td-bg-color-container` 卡片、`--td-bg-color-secondarycontainer` 次级区；文字用 `--td-text-color-primary/secondary/placeholder`。避免大面积纯白与大面积强对比色块造成高峰时段视觉疲劳。
- **字体与数字**：商品名与列表用 `--td-font-body-medium`（14/22），面板标题用 `--td-font-title-medium`（16/24），**应付金额与结算按钮用 `--td-font-headline-small`（24/32）**并等宽对齐金额数字，突出收银核心信息；字体族 `--td-font-family`。
- **圆角、阴影与间距**：商品卡/订单卡用 `--td-radius-extraLarge`（12px）与 `--td-shadow-1` 轻投影，弹层 `--td-shadow-2`、授权弹窗 `--td-shadow-3`，边框 `--td-component-stroke`；结算主按钮用 `--td-radius-round` 胶囊形；遵循 8px 网格与 4/8/12/16/24/32px 间距韵律、16px 槽宽、24px 安全边距（与 §12.2 一致）。
- **触控、对比度与动效**：主操作热区 ≥44px（约 88rpx）、图标按钮扩展热区，弹窗底部行动按钮充满容器而非固定右对齐；高频的结算、分类、支付方式放在大拇指可及的左右两侧与顶部；关键文字/背景对比度 ≥7:1（WCAG AAA），售罄与禁用态用「灰度 + 文案」双标识不单靠颜色；加购仅做角标与 Toast 轻反馈，加载用 `t-skeleton`、空购物车用 `t-empty` + 快捷推荐，不做整页动画；暗黑模式按 §3.1 可选启用 `darkmode: true` 与主题 token，不写死色值。

**TDesign 组件映射与验收口径**：

| 收银区域 | TDesign 组件 | 关键用法 |
| --- | --- | --- |
| 顶部状态条 | `t-notice-bar`、`t-tag`、`t-badge`、`t-icon` | 降级横幅、外向屏/打印状态、待同步条数、库存预警红点 |
| 分类与商品区 | `t-side-bar` / `t-tabs`、`t-row`/`t-col`、`t-image`、`t-tag`、`t-stepper` | 24 份栅格按最小宽度换行；商品卡由 `view` + Token 样式构成（组件库无 `t-card`，§3.1），`t-image` 懒加载与缩略图 |
| 订单与结算区 | `t-cell`、`t-swipe-cell`、`t-divider`、`t-button` | 订单行左滑删除、行内数量与折扣；结算主按钮全宽胶囊、常驻可见 |
| 被扫 / 主扫 | `t-tabs`、`t-qrcode`、`t-input` | 主扫二维码展示与条码输入自动聚焦 |
| 会员与授权 | `t-avatar`、`t-dialog`、`t-popup`、`t-form` | 会员卡片脱敏；超限折扣/抹零触发店主二次授权，`t-form` 统一规则校验 |
| 反馈与状态 | `t-toast`、`t-message`、`t-result`、`t-skeleton`、`t-empty` | 加购轻反馈、支付结果、加载骨架与空态 |

验收在 §7.2 G4 与 §12.7 基础上增加：常用商品 1-Tap 加购、条码命中加购、热区 ≥44px、关键对比度 ≥7:1、结算按钮在各断点常驻可见、弹窗行动按钮充满容器、加购不打断连续操作；界面美观与硬件效果按项目约定由用户手工复核，不做截图。

---

## 变更记录

| 版本 | 日期 | 变更内容 |
| --- | --- | --- |
| 1.0 | 2026-12-27 | 首次形成基于当前代码事实的小程序开发方案，覆盖背景目标、模块划分、页面交互、数据结构、接口需求、阶段排期、测试验收与上线维护 |
| 1.1 | 2026-12-27 | 明确采用 `tdesign-miniprogram`；其余三项按规划与代码实践定稿（openid 推导顾客身份与一次性 `scene_token`、构建期注入网关地址、真实 AppID 与支付资质按确认单执行），§1.4 改为口径裁决 |
| 1.2 | 2026-12-27 | 按规划文档与代码完成全量审计补齐：新增代理商、收款接龙、数据预拉取、店员建档/分类维护、售后模板、收银台、离线降级 9 项能力、上传、评价与搜索、通知/客服、租户积分、外向屏联动等 P0/P1 功能；补齐 4/8/8 共 20 页阶段归属与 M1–M4 门禁承接；修正 §1.3 事实基线（云函数与 `jobs` 类型、6 项既有测试、运行态 `BYPASSRLS`、打印手机号明文冲突、合规未实现项）；扩充 §5.2/§5.3 端点与 A1–A12 待补清单；补充外部调度、灾备演练、安全响应头/限流/日志约束与 0.120 暂记录台账 |
| 1.3 | 2026-12-27 | 按 `/wechat-miniprogram` 与 `/tdesign-miniprogram` 技能规范补齐工程与开放能力：移除 `app.json` 的 `style: "v2"`、精确配置 `packNpmManually`/`packNpmRelationList` 与构建 npm/编译 ES5、清理 `app.wxss` 原生 `button` 规则、改 CSS 变量/`t-class` 主题、删除不存在的 `t-card`、补全 `t-toast` JS API 调用方式、基础库 2.12.0～3.5.0 兼容范围；新增 `components/` 目录、分包 `preloadRule` 与体积门禁、`sitemap.json` 禁索引、生命周期与 `wx.checkSession` 约定、`getPhoneNumber`/`chooseAvatar`/`wx.requestSubscribeMessage` 授权与降级、站内客服 TDesign Chat 组件定位及 A11 云调用触发链 |
| 1.4 | 2026-12-27 | 检索 GitHub 官方开源（TDesign 零售/通用模板、CloudBase 示例）并结合项目实际完善：新增 `lazyCodeLoading`、`requiredPrivateInfos`、`permission.scope.userLocation.desc`、全局 `t-toast`、场景码调试入口与质量开关、`sitemap.json` 的 `disallow *`、锁定 TDesign 版本与独立 ESLint/Prettier；新增 `services/`、`model/`、`style/theme.wxss` 分层与页面访问约束；补充订阅消息 `accept/reject/ban` 三态回传；明确不采纳 `custom-tab-bar`、发票页与 mock 服务；新增 §10.1 开源参考与许可证边界 |
| 1.5 | 2026-12-27 | 补齐 11 项成熟案例优化：微信隐私授权同步（`getPrivacySetting`/`onNeedPrivacyAuthorization`/`agreePrivacyAuthorization`/`__usePrivacyCheck__`）、`miniprogram-ci` 自动化构建上传与三级 CI 门禁（§6.4）、端侧异常与性能采集、请求层并发队列与 401 单飞刷新、原生 `globalData`+`Behavior` 跨页状态（不引入 MobX）、TDesign 表单/骨架屏/图片/SSE 流式交互范式、首屏 ≤2s 四项拆解、分享与来源追踪 O13、端云蓝绿灰度与回滚（不做兼容层）、BLE 重连状态机与 TCP 打印退避重试参数 |
| 1.6 | 2026-12-27 | 按安全/性能/功能/缺陷四维审计修正 23 项：P0 统一网关注入与运行时灰度路由架构、去除不可落地的 DOMPurify 改服务端 AST 白名单 + `rich-text`、打印手机号脱敏整改提前至周期二并纳入 G2、纠正 `identity_link` 未落地事实、统一主包/分包目录与页面路径口径；P1 修正周期二排期失真、预拉取端侧缓存边界与匿名返回、隐私弹窗优先级、`accessToken` 清理、C16 三态规则、商城订单打印口径、CI CLI 命令与新增风险台账；P2 统一端点花括号枚举、首屏冷/热启动与弱网口径、Wi-Fi 预下载、BLE MTU 回退、ESLint 继承关系与证据索引去重 |
| 1.7 | 2026-12-27 | 参考微信官方分包预下载/数据预拉取/Storage 规范、Workbox 与 `tuax/tua-storage`，新增 §11 预缓存设计：明确白名单资源与黑名单禁缓、T0–T4 触发时机与首屏不阻塞预算、内存/Storage/文件三级存储与命名空间/TTL/LRU 淘汰、版本对账与 StaleWhileRevalidate 失效、弱网与离线只读降级、命中/淘汰/配额指标与 info 级告警日志、性能内存约束与验收用例；同步 §1.4 裁决、§2.1 C2、§3.1、§4.3、§6.2、§7、§8.3、§9.2、§10 与 §10.1 |
| 1.8 | 2026-12-27 | 参考微信《大屏适配指南》《PC 小程序接入指南》《小程序大屏适配设计指南》、官方 `miniprogram-demo` 的 `packageExtend/pages/adapt/*` 与 TDesign 栅格断点，新增 §12 平板横屏与 PC 端自适应适配：明确手机/平板横竖屏/PC 目标设备与布局策略、768/992/1200/1920px 断点与 `@media`/`match-media`/`onResize` 切换逻辑及防抖滞回、横竖屏与移动/PC 兼容转译、核心页面与组件适配范围、交互一致性要求、开源选型差异对比与设备矩阵验收；同步 §1.2、§1.4 #13、§3.1、§7、§10 与 §10.1 |
| 1.9 | 2026-12-27 | 新增 §12.8 收银界面自适应专项设计：明确收银台默认 `pageOrientation: "auto"`（固定横屏设备按租户配置覆盖）、手机/平板竖屏/平板横屏/PC 四档布局结构与宽度常数、商品/分类/订单/结算/二维码/会员/折扣授权/状态条核心组件响应式排布、断点切换订单草稿与扫码态保持、PC 键盘转译、离线降级态自适应与 PC 不直连硬件边界；同步 §2.1 C9、§3.2、§6.2 周期四、§7.2 与 §12.1/§12.4/§12.7 |
| 1.10 | 2026-12-27 | 参考 Square for Retail / Toast iPad POS、TranzoPOS、客如云 POS 与 TDesign Design Token 升级 §12.8：确立「大商品网格 + 常驻购物车 + 快捷结算 + 离线队列」设计基线与 1:3:1 三区比例、1-Tap 收银流与条码/行内改价/会员关联/快捷收款清单、TDesign Token 色彩/字体/圆角/阴影/8px 间距与热区 ≥44px/对比度 ≥7:1 视觉规范、组件映射与验收口径；同步 §2.1 C9、§6.2、§7.2、§10 与 §10.1 |
| 1.11 | 2026-12-27 | 周期二落地启动前的口径对齐：按已上线 `schema/0064`、`0065` 将订单渠道统一为 `POS/DELIVERY/MALL/COLLECTION`（接龙订单为 `COLLECTION`），同步修订总计划 §1.1 裁决 6 与本方案 §1.4 #7、§5.4；修正 `acceptance-stage2.md` 小程序页面状态矛盾；§10 证据索引标注 `precache.js`/`responsive.js` 为周期二落地项 |
