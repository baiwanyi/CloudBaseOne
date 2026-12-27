# 阶段 3 验收单

> 所属方案：[微边商户运营平台开发方案](development-plan-merchant-platform.md)。阶段 3（周期三，第 13–20 周）覆盖商城 6.2/6.3 闭环、内容运营与发现、会员营销与券/积分、评价与售后模板、场景代理接龙、经营预估、官网与智能客服，门禁为 M3。

## 1. 元数据

| 项目 | 内容 |
| --- | --- |
| 阶段 | 阶段 3（商城闭环 + 内容运营 + 增长分析） |
| 门禁 | M3（第 20 周末） |
| 验收日期 | 2026-12-26 |
| 实施批次 | 0.54–0.99 |
| 部署环境 | `cloudbaseone-d1goqvyky371438e7` |
| 云函数数量 | 18 个 HTTP 函数 |

## 2. 验收范围与方法

- **范围**：任务 3.1–3.11 全部条目，含数据库增量与迁移登记、RPC 幂等与租户隔离、云函数守卫与 V4 包络、Web 管理页、官网静态预渲染与线上冒烟。
- **方法**：静态单测 + SQL 迁移冒烟（线上真实执行并清理测试数据）+ HTTP 网关冒烟 + 静态托管页面检查 + 自动化构建产物自检。
- **证据来源**：`__tests__/stage2-acceptance.test.ts`、`__tests__/stage3-acceptance.test.ts`、各域专项测试、`docs/development-plan-merchant-platform.md` 变更记录与 `.codebuddy/memory/2026-12-26*.md`。

## 3. 自动化命令结果

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `pnpm run typecheck` | 通过 | TypeScript 严格模式，无类型错误 |
| `pnpm run lint` | 0 error / 14 warning | 14 条为既有 React Hook 依赖警告 |
| `pnpm run test` | 94 文件 / 594 项通过 | 含本阶段全链路验收用例 |
| `pnpm run build` | 通过 | Web 后台构建成功 |
| `node apps/src/pages/Sites/website/scripts/prerender.mjs` | 通过 | 7 页静态预渲染 HTML 输出 |
| `pnpm run cloudbase:build` | 18 个函数 | 产物构建完成 |
| `pnpm run cloudbase:verify` | 18 个函数，失败 0 项 | 产物自检通过 |

## 4. 任务验收明细

| # | 任务 | 核心产出 | 验证结果 |
| --- | --- | --- | --- |
| 3.1 | 商城 6.2 | `0042/0093`、`0043/0094`；MALL 短码解析、服务端结算重算、运费模板、express 签收联动、订单渠道筛选与凭证打印 | 通过：SQL 冒烟覆盖价格/库存/运费重算、签收推进订单完成、幂等与渠道筛选 |
| 3.2 | 商城 6.3 | `0044/0095`、`0045/0096`；售后单唯一键、双人分离审核、原路退款与三条会员账本回退、Web 审核队列 | 通过：SQL 冒烟覆盖申请幂等、同账号拒绝、审核通过与账本回退余额一致 |
| 3.3 | 会员/营销/券/积分 | `0046–0050`、`0052–0055`、`0059–0063`；券全生命周期、满减/满折/包邮/充值赠送叠加顺序、签到与积分过期、等级权益、每日登录积分活动与明细导出 | 通过：SQL 冒烟覆盖抵扣顺序、券幂等、签到阶梯、活动领取与流水/趋势/导出 |
| 3.4 | 评价与售后模板 | `0051/0102`；评价提交/审核/回复/统计与公开脱敏列表；售后模板已按内容类型 `aftersale_template` 落地 | 通过：SQL 冒烟覆盖提交幂等、审核状态机、回复更新、统计与公开脱敏 |
| 3.5 | 内容与发现 | `0052–0059`；搜索热词、收藏、浏览历史、运营位/档位广告、公告、小程序首页模块、敏感词、内容审核、风控规则与告警 | 通过：SQL 冒烟覆盖热词累计、顾客归属、按档位广告注入、三级敏感词、审核双人分离与告警幂等 |
| 3.6 | 场景/代理/接龙/报价 | `0060–0066`；场景访问统计、小程序码、商户档案、代理商等级/团队/计佣冲正/提现审核、收款接龙与专属报价 | 通过：SQL 冒烟覆盖计佣 1000 分与幂等、超额提现拒绝、支付成功生成 COLLECTION 订单、报价策略 |
| 3.7 | 经营数据与预估 | `0067/0068`；日聚合、近 7 日移动均值预估、偏差原因、分析告警与单请求预拉取聚合 | 通过：SQL 冒烟覆盖日聚合 5000 分、7 日预估 35000 分与告警处理幂等 |
| 3.8 | 积分计费全量 | `0069/0070`；DAILY_LOGIN 活动领取、流水/趋势/CSV 导出/平台账本只读接口与积分明细页 | 通过：SQL 冒烟覆盖登录领取 20 积分幂等与平台账本聚合 |
| 3.9 | 官网与租户单页 | `0071/0072`；`website/` 独立 root 与 React Router data mode 静态预渲染 7 页、联系表单分级限流与脱敏、档位广告注入 | 通过：SQL 冒烟与 HTTP 冒烟；`/website/`、`/website/pricing/` 返回 SSR 内容 |
| 3.10 | 智能客服 | `0073/0074`；题库命中、会话三级路由、当日配额、AI 调用留痕、微信客服账号与控制台 | 通过：SQL 冒烟覆盖题库命中、配额拒绝、FAQ 回复、转人工与 AI 跳过留痕 |
| 3.11 | 测试与验收 | 本验收单与 `__tests__/stage3-acceptance.test.ts` 全链路用例 | 通过：自动化 94 文件 594 项全部通过 |

## 5. M3 门禁核对

| 门禁项 | 要求 | 结果 |
| --- | --- | --- |
| 商城全链路闭环 | 浏览→结算→下单→支付→发货/签收→售后→评价可用 | 通过：结算重算、express 签收联动、售后双人审核与账本回退、评价审核链路均通过冒烟 |
| 官网与租户单页上线 | 五页、租户单页与文章详情静态预渲染 | 通过：7 页 `PRERENDER_PATHS` 产物已部署至 `/website/` |
| 经营四页与预估可展示 | 日统计、预估、告警、场景访问与单请求聚合 | 通过：`/dashboard/admin/prefetch` 装配并验证四域聚合 |
| 代理商/接龙/客服题库可用 | 等级团队、计佣冲正、提现审核、接龙与客服三级路由 | 通过：SQL 与 HTTP 冒烟验证 |
| 售后与账本一致性 | 售后幂等、双人分离、积分/储值/成长值三条账本回退 | 通过：SQL 冒烟验证回退后余额与审计差异一致 |
| 公开字段白名单与租户隔离 | 商城公开无编码/成本、地址快照仅管理端、全部业务表 FORCE RLS | 通过：专项测试与 SQL 断言 |
| 端到端用例通过 | 阶段 3 全链路自动化与线上冒烟 | 通过：94 文件 594 项测试通过 |

## 6. 安全与数据核验

- 全部新增业务表启用 `ENABLE + FORCE ROW LEVEL SECURITY` 与 `tenant_isolation`；函数均为 `SECURITY DEFINER`、固定 `search_path`、`REVOKE PUBLIC` 仅授 `service_role`。
- 权限码由 30 个扩展至 35 个（`coupon:read/manage`、`promotion:read/manage`、`dashboard:read`），审计差异写 `audit_diff_json`，审核人与申请人/提交人分离。
- 联系表单手机号仅保存尾号脱敏摘要 `****xxxx`，`ipHash` 由服务端按 `clientIp` 生成，不接受客户端伪造；敏感词 BLOCK 拦截与 IP/手机号分级限流生效。
- 积分与营销金额统一整数分，折扣/佣金统一千分比整数，避免浮点误差；测试产生的业务数据在各次冒烟后全部清理。

## 7. 遗留项与阻塞

> 第 3、5 项已收口；第 1、2、4、6 项为暂记录项，待外部凭据、调度服务或用户手工复核后推进。

1. **真实 AI 模型接入**：智能客服未命中时按 `AI_NOT_CONFIGURED` 留痕并转人工，接入 CloudBase AI 需配置模型凭据与配额策略。
2. **微信客服回调 `callback.wxcs`**：已建 `wx_cs_account` 绑定与会话渠道，微信客服消息加解密回调待凭据就绪后接入。
3. **官网动态内容同步**：已支持设置 `WEBIAN_CONTENT_API_BASE` 后在构建期经 `/content/public/*` 拉取非空公开内容覆盖展示基线，`PRERENDER_PATHS` 支持增量重建；未配置或线上表为空时保留静态展示基线，CDN 刷新由部署侧执行。
4. **真实支付与外部调度**：收款接龙支付成功 RPC 已就绪，需与真实支付回调及外部定时任务（日聚合、预估、积分过期、会话清理）对接。
5. **数据预拉取短 Key 缓存**：已接入 `prefetch:${tenantId}` 进程内 15 秒 TTL 缓存（复用 `createTtlCache`，并发回源合并），三条内部写端点成功后主动失效；多实例间由短 TTL 收敛。
6. **手工 Web 交互复核**：需在浏览器人工核对商城订单凭证打印、优惠券/积分明细、官网表单与客服控制台交互。

## 8. 结论与后续建议

**结论：阶段 3 验收通过，M3 门禁满足，可进入阶段 4（收银主链路 + 外设 + 全链路验收）。** 建议优先完成支付回调与定时任务编排，再推进收银台、打印与外向屏链路，并在阶段 4 末尾统一补齐安全审计与性能压测。

## 9. 参考来源

- [阶段 2 验收单](acceptance-stage2.md)
- [开发方案与变更记录](development-plan-merchant-platform.md)
- [小程序商城能力规划](plan/01-产品与需求/小程序商城能力规划.md)
- [定价与优惠模型](plan/02-架构与设计/定价与优惠模型.md)
- [支付方案](plan/05-支付安全与运维/支付方案.md)

---

## 10. 小程序阶段验收单（G3，周期三）

依据 `docs/miniprogram-development-plan.md` v1.11 §7.2 逐项核对；自动化用例逐项列出通过/失败，环境与真机项单列待复核。

### 10.1 自动化用例（逐项）

| 用例 | 结果 |
| --- | --- |
| `__tests__/miniprogram-phase3-customer.test.ts`：0086/0137 逐字一致与函数授权 | 通过 |
| `__tests__/miniprogram-phase3-customer.test.ts`：`verifySceneCustomer` 推导 openid 并校验绑定 | 通过 |
| `__tests__/miniprogram-phase3-customer.test.ts`：微信凭据缺失 503 与令牌无效 401 | 通过 |
| `__tests__/miniprogram-phase3-customer.test.ts`：地址新增强制服务端 `customerId` | 通过 |
| `__tests__/miniprogram-phase3-customer.test.ts`：地址列表与删除按顾客归属 | 通过 |
| `__tests__/miniprogram-phase3-customer.test.ts`：非法手机号 400 与无效令牌 401 | 通过 |
| `__tests__/miniprogram-phase3-customer.test.ts`：订单/售后列表按服务端 `customerId` 查询 | 通过 |
| `__tests__/miniprogram-phase3-customer.test.ts`：售后提交人 `customer:{id}` 与审批分离 | 通过 |
| `__tests__/miniprogram-phase3-customer.test.ts`：物流归属 404 与正常查询 | 通过 |
| `__tests__/miniprogram-phase3-customer.test.ts`：预支付订单归属与凭据缺失 503 | 通过 |
| `__tests__/miniprogram-phase3-growth.test.ts`：0087/0138 逐字一致与 FORCE RLS / 函数授权 | 通过 |
| `__tests__/miniprogram-phase3-growth.test.ts`：接龙解析、报名注入 `customerId` 与本人记录 | 通过 |
| `__tests__/miniprogram-phase3-growth.test.ts`：接龙内容 BLOCK 拒绝且不回显原文 | 通过 |
| `__tests__/miniprogram-phase3-growth.test.ts`：按 openid 业务身份申请入网并查业绩看板 | 通过 |
| `__tests__/miniprogram-phase3-growth.test.ts`：代理商姓名 BLOCK 拒绝入网 | 通过 |
| `__tests__/miniprogram-phase3-growth.test.ts`：评价安全检测通过后创建并注入顾客编号 | 通过 |
| `__tests__/miniprogram-phase3-growth.test.ts`：评价 BLOCK 拒绝与评分越界 400 | 通过 |
| `__tests__/miniprogram-phase3-growth.test.ts`：七天后追评前置检测与顾客编号注入 | 通过 |
| `__tests__/miniprogram-phase3.test.ts`：10 个分包页注册与文件齐备 | 通过 |
| `__tests__/miniprogram-phase3.test.ts`：页面仅经 `services`、不传租户/顾客编号 | 通过 |
| `__tests__/miniprogram-phase3.test.ts`：无 `scene_token` 时拒绝顾客态请求 | 通过 |
| `__tests__/miniprogram-phase3.test.ts`：携带 `sceneToken`/`wxLoginCode` 注入身份 | 通过 |
| `__tests__/miniprogram-phase3.test.ts`：购物车加购、递增、改数量、删除、清空 | 通过 |
| `__tests__/miniprogram-phase3.test.ts`：售罄 SKU 不可加购 | 通过 |

### 10.2 构建与静态门禁（逐项）

| 门禁命令 | 结果 |
| --- | --- |
| `pnpm run typecheck` | 通过 |
| `pnpm run lint`（0 error，14 项既有 warning） | 通过 |
| `pnpm exec eslint -c miniprogram/eslint.config.mjs miniprogram` | 通过 |
| `pnpm run test`（109 文件 695 项） | 通过 |
| `pnpm run build` | 通过 |
| `pnpm run cloudbase:build`（20 函数） | 通过 |
| `pnpm run cloudbase:verify`（20 函数，失败 0 项） | 通过 |
| `pnpm run mp:check` | 通过 |

### 10.3 待环境与手工复核（未判定通过）

| 项 | 状态 | 阻塞原因 / 复核方式 |
| --- | --- | --- |
| 线上执行 `migrations/0136`、`0137`、`0138` 并登记迁移历史 | 通过 | 经 `managePgDatabase.applyMigration` 以 `20261227160000`/`160100`/`160300` 应用成功；`0138` 首推暴露 `v_updated_id` 未声明缺陷，修复后以新版本重推成功 |
| `WECHAT_MINI_APP_ID/SECRET` 与真实 AppID | 通过 | 已写入本地 `.env`（不入库）并注入 6 个函数 `envKeys`；线上冒烟 `/scene/public/code/resolve`、顾客态端点均返回 401 `WECHAT_LOGIN_INVALID` |
| 分批部署 `scene`/`content`/`product`/`order`/`logistics`/`payment`/`marketing` | 通过 | 7 个函数分批部署成功，路由保持且统一为 `Domain="*"`、`WEB_SCF`、`EnablePathTransmission=true` |
| 微信公众平台合法域名 | 通过 | 已配置 `request` 合法域名 `https://cloudbaseone-d1goqvyky371438e7.service.tcloudbase.com` |
| 真实支付凭据（`WECHAT_PAY_*`）与真实资金联调 | 待复核 | 支付凭据未配置，A2 按设计返回 503，不接真实资金 |
| `pnpm mp:preview` / `mp:upload` 体积门禁与基础库 2.12.0～3.5.0 真机链路 | 待复核 | `MP_APPID`/`MP_PRIVATE_KEY_PATH` 需配置于 CI；界面与真机按约定由用户手工复核，不做截图 |

**G3 结论**：自动化、构建门禁、线上迁移、凭据注入与 7 个云函数部署全部通过；`/scene/public/prefetch` 线上 200 返回 8 模块。合法域名、支付凭据与真机交互由用户手工复核，售后与三条账本一致性在线上冒烟通过前不得进入收银（G4）。
