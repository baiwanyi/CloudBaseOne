# 微边商户运营平台（Webian Merchant CloudBase）Web 端完善方案

> 所属方案：[微边商户运营平台（Webian Merchant CloudBase）](../../README.md)。定义官网、租户展示单页与管理后台的交付范围、双用户体系、核心管理模块与实施计划。

**版本**：1.6
**日期**：2026-12-09
**状态**：方案确认稿（按默认配置执行；套餐价格数值以定价决策为准；前端静态化部署方案已确认）

### 变更记录

| 版本 | 变更摘要 |
|------|----------|
| 1.0 | 初稿。明确官网、租户展示单页、租户管理后台三块 Web 交付物；确定 CloudBase 静态托管 + 云函数 + PG RLS 部署形态；定义「租户用户走云开发用户系统、租户客户走小程序用户」的双身份边界；补齐订单/支付/商品/分类管理模块设计；完成 GitHub 开源候选检索与许可证核验，给出采用/参考/不采用结论 |
| 1.1 | 决策确认：官网与租户单页共用主域名；顾客交易支付只在小程序（Web 不做顾客下单支付，订阅付费在 Web 完成）；其余按默认配置执行（租户单页不承接交易、短码只支持停用不设有效期、企业版共用构建产物、云开发短信验证码与微信开放平台登录按默认开通）；开放问题收敛为套餐价格数值填充 |
| 1.2 | 新增 Web 端发货、订单送达/物流快递、物流快递管理与订单打印能力；租户展示单页新增营销文章与文章详情页，广告位由服务端按租户档位注入；补充运单、打印记录、文章等数据模型与实施计划 |
| 1.3 | 新增打印模板设计入口与 `print_template` 模型；小票/不干胶内容可自定义但按租户权益由服务端校验，补打按模板版本还原 |
| 1.4 | 部署形态调整：后端保留 CloudBase 云函数/CloudRun，前端改为 COS 静态网站；官网五页与租户单页 `/s/:tenantCode`（含文章页）用 `vite-react-ssg`（MIT）预渲染，管理后台与外向屏保持 CSR；COS 前置 CDN 配置安全响应头与 404 回退，环境配置改运行时拉取 `/config.json` |
| 1.5 | 静态化方案调整：移除 `vite-react-ssg`（其依赖 react-router-dom v6 的 `./server.js` 子路径，v7 不再提供），改用 React Router v7 data mode 配合官方 `createStaticHandler` / `StaticRouterProvider` 预渲染；保留 `index.html` 与 `display.html` 双入口，路径清单由 `router/index` 的 `PRERENDER_PATHS` 维护，`web:build` 拆为客户端构建、SSR 构建与预渲染脚本三步 |
| 1.6 | 三端拆分：后台 `apps/`、官网 `website/`、外向屏 `display/` 各自独立 Vite root 与构建命令；官网侧只用 Tailwind CSS 4，不使用 shadcn/ui，租户单页与文章页归官网侧一起 SSG；官网内容经 `packages/shared-types` 的 DTO 契约由构建期 content-source 提供，初次落地用类型化静态内容文件，接服务端时只替换 content-source；联系表单接入 `public.contact_submit`（后端待实现） |

---

## 0. 摘要

本方案在现有《微边商户运营平台（Webian Merchant CloudBase）》基础上补齐 Web 端。Web 端不是把小程序功能搬到浏览器，而是承担三件小程序做不到的事：**获客（官网）、租户门面（展示单页）、经营后台（订单/支付/商品/分类管理）**。

**六个关键判断**：

1. **三类页面、两种身份、一套云开发环境**。官网与租户单页匿名可读；租户管理后台只允许云开发用户登录；顾客身份始终留在小程序侧，Web 端不创建顾客账号。
2. **租户用户 = 云开发用户系统，租户客户 = 小程序用户**。前者用 `@cloudbase/js-sdk` 的 `auth.signIn* / signUp / getVerification` 体系，后者用 `wx.cloud` 云函数上下文中的 `OPENID`。两套身份通过 `identity_link` 表按 `tenant_id` 显式关联，不混用、不互相提权。
3. **Web 端只做「管理与展示」，不做顾客侧交易闭环**。顾客下单、支付、会员仍发生在小程序；Web 后台负责订单查看、发货、退款审核、支付记录对账、商品与分类维护。
4. **后端 CloudBase、前端 COS 静态网站**。API 全部走 CloudBase 云函数 HTTP 网关，密钥只留在云函数环境变量；前端构建为静态产物上传 COS，经 CDN 对外服务。官网与租户单页用 React Router v7 官方静态渲染 API 预渲染为 HTML，管理后台与外向屏保持 CSR（SPA）。
5. **业务模型直接复用参考资料中的成熟设计**：订单七态状态机、支付三重防重、SPU/SKU 双层模型与上下架级联、无限级分类树与删除守卫，避免重新发明。
6. **开源代码以「借鉴骨架、自研业务」为主**。管理后台骨架、表格、SaaS 官网模板有高质量 MIT 参考；支付 SDK 仅服务端使用；电商中台（Medusa/Spree）与 Java/PHP 商城只做业务对照，不引入代码。

---

## 1. 需求范围

### 1.1 本次交付的 Web 端范围

| 编号 | 交付物 | 面向对象 | 访问方式 | 核心内容 |
|------|--------|----------|----------|----------|
| W1 | 产品官方网站 | 公开访客、潜在租户 | 匿名可读 | 首页、简介、帮助、价格、联系方式五个页面 |
| W2 | 租户展示单页 | 租户的顾客、潜在顾客 | 匿名可读，短码定位租户 | 名称、介绍、联系方式、商品橱窗 |
| W3 | 租户管理后台 | 租户管理员/店员 | 云开发用户登录 | 订单、支付、商品、分类等管理模块 |
| W4 | 云开发部署 | 运维 | CLI/CI | COS 静态网站 + CDN + 云函数 + PG + 安全响应头与限流 |
| W5 | 用户体系接入 | 全体 | Web/小程序分流 | 云开发用户登录、小程序用户识别、身份映射 |

### 1.2 明确非目标

| 非目标 | 原因 |
|--------|------|
| Web 端顾客商城与购物车 | 顾客交易闭环在小程序，Web 只展示橱窗，不承接下单 |
| Web 端收银台、扫码枪、钱箱 | 收银载体统一小程序，见主方案非目标 |
| Web 端直接调用微信/支付宝支付 SDK | 密钥不得落前端；支付只在服务端云函数完成 |
| 租户自定义域名与多语言 | 需求未提出，不自行扩展 |
| 独立的新用户体系（自建账号表替代云开发用户系统） | 用户明确要求使用云开发用户系统 |

---

## 2. 总体架构

### 2.1 分层结构

```
┌──────────────────────────────────────────────────────────┐
│ COS 静态网站（前置 CDN）                                │
│   /  /about  /help  /pricing  /contact  官网五页（SSG）  │
│   /s/:tenantCode   租户展示单页（SSG，构建期预渲染）     │
│   /s/:tenantCode/article/:id  文章页（SSG）             │
│   /admin/*         租户管理后台（CSR，登录后可见）       │
│   display.html     外向屏（CSR，独立入口）               │
└──────────────┬───────────────────────────────────────────┘
               │ @cloudbase/js-sdk v3.1+（auth + callFunction）
┌──────────────▼───────────────────────────────────────────┐
│ CloudBase 云函数 / HTTP 网关                             │
│   public.*   官网与租户单页的匿名只读接口                 │
│   admin.*    管理后台接口（登录守卫 + 权限 + 租户上下文）  │
│   pay.*      支付、退款、对账（服务端持有证书）            │
│   auth.*     身份绑定、小程序 code 换 openid              │
└──────────────┬───────────────────────────────────────────┘
               │ CloudBase PostgreSQL（tenant_id + RLS）
┌──────────────▼───────────────────────────────────────────┐
│ 数据层：租户 / 商品 / 分类 / 订单 / 支付 / 身份映射 / 内容 │
└──────────────────────────────────────────────────────────┘
```

### 2.2 技术选型

| 层 | 选型 | 依据 |
|----|------|------|
| 框架 | React 19 + TypeScript + Vite | 参考资料 `shop.wxamp` 前端栈一致；Vite 静态产物直接上传 COS |
| 样式 | 官网 Tailwind CSS 4（不用 shadcn/ui）；后台 Tailwind CSS 4 + shadcn/ui | 官网与后台独立构建、独立部署；官网组件用 Tailwind 工具类手写，后台沿用 shadcn/ui 组件源码入库 |
| 静态生成 | React Router v7 data mode + 官方 `createStaticHandler` / `StaticRouterProvider` / `renderToString` | 官网与租户单页预渲染为 HTML；与浏览器路由共用同一份路由表；构建期按 `PRERENDER_PATHS` 逐条渲染 |
| 表格/表单 | TanStack Table + TanStack Query + react-hook-form + zod | 服务端分页、筛选、排序统一；入参 zod 校验 |
| 路由 | React Router v7（data routes） | 预渲染与 CSR 共用路由定义；后台刷新由 CDN 404 回退 `index.html` |
| 云 SDK | `@cloudbase/js-sdk` v3.1+ | 官方最新大版本，含 Node 适配器；前端仅用 auth/callFunction |
| 前端部署 | COS 静态网站 + CDN | 静态产物上传 COS，CDN 提供 HTTPS、安全响应头与 404 回退 |
| 后端部署 | CloudBase 云函数 + HTTP 网关 + CloudRun | API 与长连接走云端；密钥只在云函数环境变量 |
| 数据库 | CloudBase PostgreSQL，RLS + `tenant_id` | 沿用主方案双模式部署与租户隔离约定 |

### 2.3 部署约定

- 构建产物目录固定，部署命令纳入 `pnpm` 脚本；禁止手工上传。
- 官网与租户展示单页共用主域名，租户单页使用 `/s/:tenantCode` 路由，不启用独立域名或租户子域名。
- 前端产物上传 COS 静态网站，经 CDN 对外服务；COS 配置错误文档为 `index.html`（404/403 回退），保证 `/admin/*` 等 CSR 路由直接访问可用。
- CDN 层统一配置安全响应头（CSP、HSTS、X-Content-Type-Options、X-Frame-Options、Referrer-Policy）与缓存策略；云函数网关同样开启安全响应头与分级限流。
- `.env`、`*.pem`、APIv3 密钥等一律不进前端产物；环境配置改为运行时从 CDN 拉取 `/config.json`，一份产物可部署多环境。
- 免费/个人/标准/专业版共享环境用 RLS + 套餐配额隔离；企业/定制版独立环境。
- 租户单页构建期从服务端读取租户 code 列表生成静态页；新增/停用租户须触发增量重建与 CDN 刷新。

### 2.4 静态化策略

| 页面 | 生成方式 | 数据源 | 运行时行为 |
|------|----------|--------|------------|
| 官网五页 | SSG 预渲染 | 构建期读取 `site_content` / `pricing_plan` | 联系表单走 `public.contact_submit` 云函数 |
| 租户单页 `/s/:tenantCode` | SSG 预渲染（`getStaticPaths`） | 构建期读取租户 code 列表 + `public.tenant_page` 返回的数据 | 短码停用/欠费由云函数校验，静态页展示统一空态 |
| 文章页 `/s/:tenantCode/article/:id` | SSG 预渲染 | 构建期读取已发布文章 | 广告位由服务端按档位注入，构建期固化 |
| 管理后台 `/admin/*` | CSR（SPA） | 运行时调用 `admin.*` 接口 | 登录守卫 + 权限 + 租户上下文 |
| 外向屏 `display.html` | CSR（独立入口） | 运行时 WebSocket | 只渲染服务端推送状态 |

预渲染使用约定：① `web:build` 拆为 `vite build` → `vite build --ssr src/prerender.tsx` → `node scripts/prerender.mjs` 三步；② 预渲染路径来自 `router/index` 的 `PRERENDER_PATHS`，租户 code 与文章 ID 由构建期服务端数据源提供后追加；③ 浏览器专属逻辑（登录态、WebSocket、上传）用 `shared/components/ClientOnly` 包裹；④ 产物按目录式写入（`/s/<code>` → `s/<code>/index.html`），契合 COS 目录索引；⑤ 构建期取数不得在产物中留下数据库连接信息，客户端入口对已渲染页面用 `hydrateRoot` 接管。

---

## 3. 用户体系与身份边界

### 3.1 两类用户

| 维度 | 租户用户（管理后台） | 租户客户（小程序顾客） |
|------|---------------------|------------------------|
| 身份来源 | CloudBase 云开发用户系统 | 微信小程序用户 |
| 获取方式 | Web SDK `auth.signIn* / signUp` 或短信验证码 | `wx.login` + 云函数上下文 `OPENID`；开放平台绑定后可取 `UNIONID` |
| 存放位置 | 云开发用户表 | 业务表 `customer` + `identity_link` |
| 权限 | RBAC 角色（以[总体架构](../02-架构与设计/总体架构.md)第 4 节为唯一字典）：`platform_admin`、`tenant_owner`、`store_manager`、`cashier`、`finance`、`support` | 无管理权限，仅本人数据可读 |
| 登录入口 | `/admin/login` | 小程序内无感登录 |
| 是否可互相登录 | 不允许 | 不允许 |

### 3.2 云开发 Web 登录流程（采用官方范式）

依据 `TencentCloudBase/awesome-cloudbase-examples` 的 `web/crm/skills/auth-skill/web-sdk/web_login_flows.md`：

```ts
const app = cloudbase.init({ env: import.meta.env.VITE_CLOUDBASE_ENV_ID });
const auth = app.auth();

// 手机号验证码登录（租户管理员首选）
const verification = await auth.getVerification({ phone_number: '+86 13800000000' });
const token = await auth.verify({
  verification_id: verification.verification_id,
  verification_code: code,
});
if (verification.is_user) {
  await auth.signIn({ username: phone, verification_token: token.verification_token });
} else {
  await auth.signUp({
    phone_number: phone,
    verification_code: code,
    verification_token: token.verification_token,
  });
}

// 用户名/密码登录（店员）
await auth.signIn({ username, password });
```

- Web 端微信登录如后续需要，走 `genProviderRedirectUri → grantProviderToken → signInWithProvider` 三步，并校验 `state` 防 CSRF。
- 匿名登录不用于管理后台，避免匿名身份持有管理权限。
- 登录后由云函数按 `uid` 查询 `tenant_user` 绑定关系，返回 tenant_id 与角色；前端只保存会话令牌，不保存权限判定结果。

### 3.3 小程序客户身份

- 小程序端调用云函数，云函数从 `cloud.getWXContext()` 取 `OPENID`（绑定开放平台后取 `UNIONID`）。
- 云函数按 `tenant_id + openid`  upsert `customer`，生成 `customer_id`。
- 租户展示单页不登录也可浏览橱窗；点击联系/客服入口跳小程序时才建立客户身份。
- 跨租户同一微信用户产生多条 `customer` 记录，以 `tenant_id` 隔离，不自动合并。

### 3.4 身份映射表

```sql
identity_link (
  id            uuid primary key,
  tenant_id     bigint not null,      -- 与全库业务表 tenant_id 类型一致
  provider      text not null,        -- 'cloudbase' | 'wechat_mini'
  provider_uid  text not null,        -- 云开发 uid 或 openid
  subject_type  text not null,        -- 'tenant_user' | 'customer'
  subject_id    bigint not null,      -- tenant_user.id 或 customer.id
  union_id      text,                 -- 仅小程序侧，需开放平台绑定
  created_at    timestamptz not null default now(),
  unique (tenant_id, provider, provider_uid)
)
```

**约束**：

- 映射关系创建后不可变更 `subject_type` / `subject_id`；解绑需管理员显式操作并留审计。
- 后台接口只认云开发 `uid → tenant_user → tenant_id` 链路；小程序接口只认 `openid → customer → tenant_id` 链路。
- 任何接口不得通过传入 `tenant_id` 参数自行切换租户；租户上下文只由服务端从身份推导。

---

## 4. 信息架构与页面清单

### 4.1 官方网站（公开）

| 路由 | 页面 | 核心内容 | 数据来源 |
|------|------|----------|----------|
| `/` | 首页 | 产品定位、核心能力（小程序收银/外向屏/打印/多租户）、场景图、行动按钮「免费试用」「查看价格」 | `site_content` 静态配置 |
| `/about` | 简介 | 产品由来、能力边界、技术底座、适用业态（咖啡/茶饮/服装/零售） | `site_content` |
| `/help` | 帮助 | 快速开始、常见问题、操作指南分组、联系客服入口 | `help_article` |
| `/pricing` | 价格 | 六档套餐对比，月/季/半年/年周期切换，配额、权益（云存储/AI token/商品数/去广告）与隔离级别说明 | `pricing_plan`；定价与计费规则见[收费模式](收费模式.md) |
| `/contact` | 联系方式 | 咨询表单、电话/邮箱/微信、提交成功反馈 | 前端表单 → `public.contact_submit` 云函数 |

**官网内容管理**：不引入 CMS。页面文案与套餐数据存 `site_content` / `pricing_plan` 表，后台提供最小编辑页；表单提交进入云函数做频率限制和内容安全检测。

### 4.2 租户展示单页（公开只读）

- 路由：`/s/:tenantCode`，短码由租户后台生成，服务端解析租户，**短码本身不携带可推断的租户 ID**。
- 展示内容：租户名称、Logo/主图、介绍、营业时间、地址、电话、微信/客服入口、商品橱窗（名称、主图、价格区间）、营销文章列表。
- 商品橱窗只展示 `is_showcase = true` 且 `status = 上架` 的 SPU；租户可在后台勾选橱窗商品并排序。
- 文章列表展示已发布文章（标题、摘要、封面、发布时间）；详情页路由 `/s/:tenantCode/article/:articleId`，只展示已发布文章。
- **文章详情页广告由服务端按租户档位判定**：免费版注入平台广告位，个人版及以上去广告；前端只渲染服务端返回的 `ad_slots`，不自行判断或隐藏。
- 单页与文章页不展示库存、成本、会员价、订单数据；接口走 `public.tenant_page`、`public.tenant_showcase`、`public.article_list`、`public.article_detail`，只返回白名单字段。
- 短码停用/租户欠费时返回统一空态页，不泄露租户存在性差异。
- **租户单页与文章页均构建期预渲染**：构建脚本从服务端读取租户 code 与已发布文章列表，通过 `getStaticPaths()` 生成静态 HTML；新增/停用租户、文章发布/下架须触发增量重建与 CDN 刷新。静态页只包含白名单展示字段，不含库存、成本、会员价与订单数据。

### 4.3 租户管理后台（登录可见）

| 菜单 | 页面 | 关键操作 |
|------|------|----------|
| 经营情况 | 店铺状态 / 库存健康 / 综合分析 / 预估与分析 | 经营状态切换与历史、库存健康等级与建议、收支与订单多维分析、库存与财务预估及实际对比、异常趋势与预警；与小程序端共用数据（见 5.8 节） |
| 工作台 | 仪表盘 | 待办概览、当日成交、订单状态分布、低库存告警 |
| 订单 | 订单列表 / 订单详情 | 筛选、分页、详情、取消、发货、退款审核、导出、订单打印 |
| 支付 | 支付记录 / 退款记录 / 对账 | 支付流水查询、退款明细、对账差异标记 |
| 物流/快递 | 运单列表 / 运单详情 / 面单打印 | 物流下单、轨迹查询、送达状态、电子面单预览/单张/批量打印、打印记录 |
| 打印模板 | 小票模板 / 杯贴模板 | 模板设计器、字段库、实时预览、复制、设为默认、版本管理；可用能力按租户档位限制 |
| 商品 | SPU 列表 / 编辑 / SKU 批量面板 | 上下架、克隆、规格管理、橱窗勾选、售后模板关联；物料/成品标记与使用配方开关 |
| 配方 | 配方列表 / 配方编辑 / 版本历史 | 为成品配置物料用量与单位、版本号、停用与回滚；仅店长及以上可编辑 |
| 分类 | 分类树 | 无限级新增/编辑/排序/删除守卫 |
| 库存 | 库存列表 / 入库单 / 流水 / 补货提醒 | 预警阈值、入库（填进货价）、手动调整、流水查询、补货提醒处理与预估可销售 |
| 客服 | 关键词题库 / 命中统计 / 会话记录 | 标准问答 CRUD、关键词批量导入、优先级、命中率与 AI 降级率统计；会话只读与人工接管入口 |
| 场景码 | 场景码列表 / 生成 / 停用 | 生成商户主页、专属报价、代理商、接龙、商城（L1 `MALL`）场景码；查看 `code_type`、`biz_id`、命中与归因统计；停用不设有效期 |
| 展示页 | 单页配置 | 名称、介绍、联系方式、橱窗排序、短码状态 |
| 内容 | 文章分类 / 文章列表 / 文章编辑 | 营销文章 CRUD、发布/下架、封面与正文、置顶排序 |
| 订阅与付费 | 订阅状态 / 付费订单列表 / 付费订单详情 / **积分使用明细** | 档位与周期选择、服务端试算、Web 端支付、订单查询、退款审批、导出、到期提醒设置；积分余额概览、逐笔流水、来源分布、消耗趋势与导出（见 5.11 节） |
| 设置 | 租户用户 / 角色权限 / 系统配置 | 店员邀请、角色分配、secret 脱敏展示 |

**页面工程规范**（沿用参考资料 `guide-standards.md`）：

- 每个模块使用文件夹结构：`index.tsx` + `types.ts` + `ListTable.tsx` + `CreateEdit.tsx` + `DeleteConfirm.tsx` + `hooks/useXxx.ts`。
- Hook 超过 150 行或包含多组 mutation 必须拆分；组件优先级 shared > shadcn > 原生。
- 列表强制后端分页（`page/pageSize`），禁止前端 `.slice()`；筛选条件变更重置页码。
- DTO 白名单返回，禁止直接把数据库实体透传到前端；加载、空态、错误三态齐全。

---

## 5. 核心管理模块设计

### 5.1 订单管理

**状态机**（沿用参考资料 `order-state-machine.md`）：

| 状态 | 含义 | 允许流转 |
|------|------|----------|
| 1 | 待付款 | → 7 已取消、2 待发货 |
| 2 | 待发货 | → 3 已发货、5 退款中 |
| 3 | 已发货 | → 4 已完成、5 退款中 |
| 4 | 已完成 | → 5 退款中（售后期内） |
| 5 | 退款中 | → 6 已退款、4 已完成（驳回退款） |
| 6 | 已退款 | 终态 |
| 7 | 已取消 | 终态 |

- 后台每次状态变更先查 `ALLOWED_TRANSITIONS` 白名单，非法跳跃直接拒绝；前端按钮按同一白名单禁用。
- **订单来源 `channel` 权威字典**（全库唯一）：`POS` 门店收银 / `DELIVERY` 外卖平台 / `MALL` 小程序商城（L1）。商城订单与门店订单共用 `orders` 表与七态状态机，仅 `channel` 不同；`(channel, external_order_no)` 唯一索引承担渠道订单幂等。
- 30 分钟未支付自动取消；发货后 15 天自动签收；完成后 7 天售后期。
- 接口：`GET /admin/orders`（分页筛选）、`GET /admin/orders/:id`、`PUT /admin/orders/:id/cancel`、`PUT /admin/orders/:id/ship`、`POST /admin/orders/:id/refund`、`POST /admin/orders/:id/print`。
- 发货操作：状态 2→3 时服务端校验 `ALLOWED_TRANSITIONS`，写入运单信息并触发面单打印任务与小程序订阅消息通知；发货接口幂等，重复点击不重复建单。
- 订单打印：Web 端负责预览、生成打印任务与补打记录；门店小票/杯贴仍由小程序局域网 TCP / BLE 直连执行，云端无法直连门店打印机；商城订单凭证由 Web 端浏览器原生打印输出（见 5.6 节与[打印方案](打印方案.md)）。
- 订单详情展示支付流水、退款记录、物流信息（运单号/承运商/轨迹/送达时间）、打印记录、操作审计；导出走流式接口并记录导出审计。

### 5.2 支付管理

**服务端支付网关约束**（沿用参考资料 `payment-security.md` 与主方案支付方案）：

1. `payment.out_trade_no` 数据库唯一键做第一层幂等。
2. 支付回调先 CAS 更新支付子状态（`payment.status`），再按 5.1 节订单状态白名单推进 `orders.status`；支付子状态与订单状态分字段记录，详见[支付方案](../05-支付安全与运维/支付方案.md)第 5 节。
3. 回调金额不信任，后端按 `scenePrice ?? totalAmount` 减折扣重算，差异超过 0.01 元进人工审核。
4. 事务内同时写 `payment`、`order` 状态、`stock_log`；失败返回 5xx 触发支付方重试。
5. 支持部分退款，同一支付事务累计退款不超过实付；按月退款次数上限可配置，退款二级审批（A 提交、B 审核），详见[支付方案](../05-支付安全与运维/支付方案.md)与[并发安全性能与支付安全方案](../05-支付安全与运维/并发安全性能与支付安全方案.md)第 4.4 节。
6. 订阅付费走平台自有商户号，微信支付商户号、APIv3 密钥与支付证书**只在 CloudBase 集成中心控制台配置**，云函数内不出现、不读取这些凭证；租户交易支付按档位接入（见[支付方案](../05-支付安全与运维/支付方案.md)第 6 节）：小程序主体收款、租户自有小程序第三方授权或企业版自有商户号直连。支付宝商户私钥、第三方 API Key 与发票接口凭证走云函数环境变量/加密配置。前端不可见任何密钥，证书到期前 30 天告警（见[安全与合规](../05-支付安全与运维/安全与合规.md)第 4 节）。
7. Web 管理后台**不发起支付**，只查询支付记录、审核退款、查看对账差异；发起支付仍由小程序侧服务端完成。

**选型**：`klover2/wechatpay-node-v3-ts`（MIT，773 stars）可作为服务端签名、JSAPI/小程序支付、查单、退款、回调解密、验签的参考实现；引入前按当前微信支付 APIv3 文档复核字段与版本，密钥只放服务端。

### 5.3 商品管理

- 模型：`category → spu → sku`，支持 `hasSku = true/false`。
- 无规格商品由后端事务自动创建默认 SKU（`specName = '默认'`，`specValue = '{}'`），模式切换同事务完成。
- `spu.code` 数据库唯一；SKU 编码按 `{spuCode}-{规格值1}-{规格值2}` 自动生成。
- 上下架状态机：`1 ↔ 0`，`1|0 → -1` 逻辑删除，`-1` 终态；上架状态级联同步所有 SKU。
- SKU 多规格 `specValue` 存 JSON；SKU 批量编辑接口事务内先删后建。
- 橱窗字段：`spu.is_showcase boolean`、`spu.showcase_sort int`，仅影响租户展示单页。
- 图片/附件走 `file_relation` 引用追踪，删除前检查引用；富文本图片同样登记引用。
- 页面：SPU 列表、SKU 折叠批量面板、克隆、30 秒自动保存、售后模板下拉关联。

### 5.4 分类管理

- 无限级分类树，`parent_id IS NULL` 为顶级节点；`GET /admin/categories/tree` 返回带 `children` 的树。
- 删除守卫：存在子分类或已关联 SPU 时禁止删除，返回明确错误码。
- 排序字段 `sort` 可拖拽调整；分类图标纳入 `file_relation`。
- 筛选参数：`parentId`、`sortBy(sort/name/createdAt/updatedAt)`、`sortOrder`、`page/pageSize`。

### 5.5 物流与快递管理

- 采用策略模式：`ExpressProvider`（微信物流助手/快递）与 `FlashProvider`（即时配送/同城）按订单履约方式切换，统一 `createShipment / getTracking / cancelShipment` 接口（参考主方案《小程序端能力》与参考资料 `4.10-物流模块.md`）。
- 运单状态：待取件 → 运输中 → 派送中 → 已签收；异常态单独标记。送达后回填 `delivered_at`，订单状态 3→4 由轨迹签收事件或 15 天自动签收触发，服务端校验。
- 后台页面：运单列表（订单号/运单号/承运商/状态/时间筛选，后端分页）、轨迹详情、电子面单预览与单张/批量打印、打印记录、供应商凭证配置（secret 加密存储，不回显）。
- 接口：`GET /admin/shipments`、`GET /admin/shipments/:id`、`GET /admin/shipments/:id/tracking`、`POST /admin/orders/:id/ship`、`POST /admin/shipments/:id/print`。
- 物流商轨迹回调必须验签并幂等更新运单，不重复推送通知；凭证与回调密钥只存云函数侧。

### 5.6 订单打印

- 打印类型：`receipt` 门店小票、`label` 门店杯贴、`waybill` 电子面单、`mall_order` 商城订单凭证。
- 按订单来源分两类执行端：
  - **门店点单**（POS / DELIVERY）：`receipt`/`label` 由店员小程序经局域网 TCP / BLE 直连外设执行；Web 端只做打印预览、任务管理、模板设计与补打记录，**不驱动门店收银外设**。
  - **商城订单**（MALL）：`mall_order` 由 Web 端在 PC 上用**浏览器原生打印**输出——服务端下发打印数据 DTO，浏览器调系统打印对话框输出 PDF/热敏纸；不引入桌面客户端、不直连串口/USB 设备。`waybill` 电子面单同属浏览器打印形态（见 5.5 节）。
- `print_record` 记录 `order_id, print_type, content_snapshot, status, printed_at, operator, retry_count`；失败可重试，补打需二次确认并留审计。商城订单打印数据在 `admin.print.mallOrderData` 返回，不生成小程序打印任务。
- 租户可在 Web 端设计小票与不干胶模板（字段库 + 预览 + 区块属性），可用能力按 `pricing_plan.entitlements_json.print_template_level` 由服务端校验；设计器与权益矩阵见[打印方案](打印方案.md)第 5 章。商城订单模板单独维护，含商城订单号、收货信息、商品与数量。
- 门店小票/杯贴的字节指令按《打印方案》的 ESC/POS 约定在服务端渲染，小程序端只做字节写入；补打按打印记录中的 `template_version` 还原历史内容。商城订单打印由浏览器按系统打印驱动渲染，服务端只提供数据。

### 5.7 租户营销文章

- 数据模型：`article_category(tenant_id, name, sort)` 与 `article(tenant_id, category_id, title, summary, cover, body_md, status, is_top, sort, published_at, author_id)`；`status` 取草稿/已发布/下架。
- 后台：文章 CRUD、封面上传（纳入 `file_relation`）、Markdown/富文本正文、内容安全检测、发布/下架/置顶/排序；列表强制后端分页。
- 前台：租户单页展示文章列表，详情页路由 `/s/:tenantCode/article/:articleId`，只返回已发布文章。
- **广告按档位渲染**：`public.article_detail` 由服务端按租户订阅档位决定 `ad_slots`——免费版返回平台广告位内容，个人版及以上返回空数组；前端只渲染服务端结果，不接收档位编码、不自行判断，避免欠费租户绕过。
- 接口：`/admin/articles`、`/admin/articles/:id`、`POST /admin/articles/:id/publish`、`/admin/article-categories`、`public.article_list`、`public.article_detail`。

### 5.8 经营情况

经营情况面向店长与店主，提供店铺经营状态、库存健康与综合分析三个子模块。Web 端与小程序端**共用同一套云函数业务服务与数据表**，仅表现层按平台特性适配；任一端的状态变更写入 PG 后，另一端下次进入或刷新即读到最新数据。完整业务规则见[小程序端能力](小程序端能力.md)第 6 节。

**页面设计**：

| 页面 | 核心内容 | 交互 |
|------|----------|------|
| 店铺状态 | 当前状态（营业中/休息中/异常）、生效时间、变更人、原因、最近心跳；历史变更列表 | 店长及以上可切换状态；异常需填写原因；历史按时间倒序后端分页 |
| 库存健康 | 健康等级、库存总量、SKU 数、周转率、滞销与缺货数量、改进建议 | 按门店筛选；等级与建议由服务端返回，前端只渲染；点击预警可跳转库存列表 |
| 综合分析 | 收支趋势、订单量趋势、状态分布、关键指标卡片 | 时间范围 `today/7d/30d/custom`，服务端校验跨度 ≤ 366 天；金额展示由整数分转换 |

**接口**（与小程序端共享业务服务）：

- `GET /admin/business/store-status`、`PUT /admin/business/store-status`、`GET /admin/business/store-status/log`
- `GET /admin/business/inventory-health?storeId=`
- `GET /admin/business/analysis?range=&from=&to=&storeId=`
- `GET /admin/business/analysis/export`（导出写审计，纳入分级限流）

**数据口径**：

- 状态存 `store.business_status`，变更写 `store_status_log`；状态未变化不写记录（幂等）。
- 库存健康来自 `sku_store_stock` + `stock_log` 计算，快照写 `inventory_health_snapshot`；阈值按租户配置，服务端计算等级与建议。
- 综合分析优先读 `business_daily_stats` 预聚合表，当日数据读实时订单与支付并在服务端合并；端侧不自行拼接或计算金额。
- 所有查询强制服务端推导 `tenant_id` + `store_id`，叠加 PG RLS；`finance` 可跨店查看收支但不可修改店铺状态，`cashier` 无入口。

**预估与分析**：经营情况增加「预估与分析」页，对库存水平（数量/周转/结构）与收入、成本、毛利、毛利率做预测，按时间周期与业务维度对比实际与预估，识别异常与趋势并输出预警。页面含预测区间图、偏差对比表、异常预警列表、摘要卡片与建议清单；Web 端额外支持偏差原因确认（`PROMOTION / SUPPLY_DELAY / PRICE_CHANGE / RECIPE_CHANGE / SEASONAL / UNKNOWN`）与 CSV 导出（走审计与限流）。接口 `GET /admin/business/forecast`，与小程序端 `business.forecast.get` 共享服务与 DTO。预测不自动触发补货或定价，历史不足 7 天返回引导文案；完整模型、规则与 DTO 见[经营预估与分析](经营预估与分析.md)。

**页面工程规范**：沿用第 4.3 节约定——文件夹结构 `index.tsx + types.ts + hooks/useBusiness.ts` 等；列表强制后端分页；DTO 白名单；加载/空态/错误三态齐全；宽屏用表格 + 多列图表，窄屏由小程序端卡片式适配，功能集合不做删减。

### 5.9 配方、入库与收银联动

本节落实物料（奶粉/糖浆/杯子/吸管）到成品（奶茶）的库存联动，完整业务规则见[商品与库存模型](../02-架构与设计/商品与库存模型.md)第 4.1–4.4 节。

**配方管理**：

- SKU 以 `item_type` 区分 `MATERIAL`（物料）与 `PRODUCT`（成品），成品以 `use_recipe` 决定是否按配方扣料；物料不进入收银选品页。
- `recipe(tenant_id, product_sku_id, material_sku_id, quantity, unit, version, status)` 配置 1 单位成品消耗的各物料用量；同一成品多条记录构成完整配方。
- 编辑配方生成新版本并保留旧版本；订单按支付时的 `recipe_version` 扣料与回补，不受后续配方调整影响。
- 页面：按成品筛选配方、物料行增删改、用量与单位校验（与物料 `unit` 一致）、版本历史与回滚；仅 `store_manager` 及以上可编辑，改动写审计。

**入库与进货价**：

- 入库单页面必填 SKU、数量、**进货单价（整数分）**、供应商（可选）；总成本由服务端计算，不接受前端传入。
- `sku_store_stock.unit_cost_cents` 采用移动加权平均更新，入库与成本更新同事务；`stock_log` 记 `INBOUND` 并关联入库单。
- 入库成功后将对应未处理的 `stock_alert` 标记为 `RESOLVED`；补货提醒列出缺口 SKU、当前库存、预警阈值与建议补货量。

**收银联动与预估**：

- 卖出 1 杯启用配方的成品，服务端按配方扣减各物料库存；多行 CAS 同事务、任一行失败整笔回滚（见[并发安全性能与支付安全方案](../05-支付安全与运维/并发安全性能与支付安全方案.md)第 1.3 节）。
- 库存列表与经营情况-库存健康页展示**预估可销售杯数** = 各物料 `floor(stock_qty / recipe.quantity)` 的最小值；示例：奶粉 1000g/50g=20、糖浆 1000g/10g=100、杯子 1000/1=1000、吸管 1000/1=1000，则奶茶可售 20 杯（奶粉为瓶颈）。
- 预估仅作提示，不锁定库存；实际扣减以服务端为准。

**盈利分析**：

- 订单行快照保存 `recipe_version` 与 `unit_cost_snapshot_cents`（扣减时物料移动加权成本 × 配方用量）；收入取实付金额，成本取快照成本，**毛利 = 收入 - 成本**，不受后续进货价变动影响。
- 综合分析页增加「收支与盈利」维度：收入、成本、毛利、毛利率，按日/周/月与时间范围筛选，与订单量、客单价交叉展示；数据源为 `business_daily_stats` 扩展 `cost_amount / gross_profit` 字段。
- 退款按订单行快照回补成本，毛利同步冲正；导出走审计接口。

### 5.10 客服关键词题库

客服采用三级应答：关键词题库 → AI → 人工（见[运营增长能力](运营增长能力.md)第 4 节）。Web 后台提供题库维护与效果统计：

- **题库管理**：按分类（营业/配送/支付/会员/售后/商品）维护标准问答，支持关键词批量导入、优先级调整、停用与版本记录；答案中的订单/配送占位符由服务端按会话上下文替换。
- **匹配规则**：服务端归一化消息后做关键词包含匹配，多条命中按 `priority` → `hit_count` → `faq_id` 顺序取唯一答案；关键词长度下限 2 字符，避免单字误命中。
- **效果统计**：展示题库命中率、AI 降级率、平均响应时间、热门未命中问题；未命中问题可一键转为新题库条目草稿。
- **会话与接管**：会话列表只读查看，标记 `HUMAN_PENDING` 的会话提供人工接管入口；仅 `store_manager` 及以上可维护题库与接管会话，操作写审计。
- 统一部署按 `tenant_id` 隔离题库与会话，独立部署可导入商户专属题库；题库命中不消耗 AI token，命中率纳入经营分析的客服效率指标。
- **场景判定**：坐席工作台的会话列表只显示当前租户会话，租户由 `cs_session_context` 的服务端绑定结果决定（扫码 `scene.resolve` 或订单归属），不信任前端传参；`TENANT_UNKNOWN` 会话由平台坐席统一接待，不加载租户题库。客服接待页展示来源场景（`scene_code` / 码类型 / 关联业务），便于针对性应答（见[运营增长能力](运营增长能力.md)第 4.3 节）。

### 5.11 积分使用明细

积分采用[租户积分计费改造方案](租户积分计费改造方案.md)的阶梯规则后，Web 后台「订阅与付费」下提供**积分概览 + 使用明细**，让租户查明「还剩多少、花在哪、什么时候到期」。数据与扣减规则完全由服务端权威提供，前端只展示，不自行计算余额或判断档位。

**页面结构**（沿用第 4.3 节工程规范，文件夹 `features/billing/credits/`）：

| 区块 | 内容 |
|---|---|
| 余额概览卡 | 可用余额 `available`、冻结 `frozen`、7 天内到期 `expiring_soon`、本月已消耗；余额以 `credit_ledger` 流水汇总为准 |
| 来源分布卡 | 按来源（订阅基础 / 加赠 / 加量包 / 补偿 / 迁移 / **活动**）分组展示剩余与到期日，点击可筛选明细；活动来源见[租户积分计费改造方案](租户积分计费改造方案.md)第 3.6 节 |
| 明细表 | 服务端分页的逐笔流水，支持按时间范围、类型、事件、来源筛选 |
| 用量趋势 | 按日/月展示消耗积分，数据源为 `credit_consumption` 聚合 |

**明细表字段**（DTO 白名单）：

| 字段 | 说明 |
|---|---|
| `createdAt` | 变动时间，ISO 8601 |
| `type` | `GRANT` 发放 / `USE` 消耗 / `ROLLBACK` 回滚 / `EXPIRE` 过期 / `FREEZE` 预留 / `ADJUST` 补偿 |
| `eventType` | 业务事件，如 `order.create`、`ai.chat`、`ai.image` |
| `delta` | 变动积分，正为发放、负为消耗 |
| `balanceAfter` | 变动后余额 |
| `source` | 积分来源（基础/加赠/加量包/补偿/迁移） |
| `expiresAt` | 该批次到期日，消耗行展示所扣批次的到期日 |
| `refId` | 关联业务单据号，可跳转订单/导出/会话详情 |
| `idempotencyKey` | 幂等键，仅平台管理员可见，用于争议排查 |
| `operator` | 操作人（补偿/调整类流水） |

**交互与约束**：

- 强制服务端分页（`page/pageSize`），筛选变更重置页码；禁止前端 `.slice()`。
- 时间范围上限 366 天；导出需二次确认并写审计，导出文件手机号/openid 等敏感字段脱敏。
- 三态齐全：加载骨架、空态（「暂无积分流水」+ 去购买入口）、错误态（重试按钮）。
- 仅 `tenant_owner` / `finance` 可查看完整明细与导出；`support` 只读最近 20 笔；平台管理员跨租户查询走独立授权视图并审计。
- 预留（`FREEZE`）与回滚（`ROLLBACK`）成对展示，失败释放不产生净消耗；租户侧隐藏幂等键与内部批次 ID。
- 按 `tenant_id` RLS 过滤，租户/门店切换后重置查询键与缓存（C25）；`credit_ledger` 为 append-only，页面不提供编辑或删除入口。

**端点契约**：

| 端点 | 说明 | 权限 |
|---|---|---|
| `admin.credit.balance` | 余额概览与来源分布 | `tenant_owner` / `finance` |
| `admin.credit.campaignList` | 当前可参与活动与今日领取状态（如每日登录 +100 积分） | 登录态 |
| `admin.credit.ledger` | 明细分页查询（时间/类型/事件/来源筛选） | `tenant_owner` / `finance` |
| `admin.credit.trend` | 按日/月消耗趋势 | `tenant_owner` / `finance` |
| `admin.credit.export` | 导出流水 CSV（审计 + 脱敏） | `tenant_owner` |
| `platform.credit.ledger` | 平台管理员跨租户查询（独立授权） | `platform_admin` |

**数据来源**：`credit_account`（余额快照）、`credit_grant`（发放批次）、`credit_ledger`（逐笔流水）、`credit_consumption`（消耗单）与 `credit_price_catalog`（功能单价），表结构见[租户积分计费改造方案](租户积分计费改造方案.md)第 7 节。

---

## 6. GitHub 开源代码调研结论

检索日期：2026-12-06。Stars 与更新时间为检索时快照；许可证以仓库 LICENSE 文件为准，未逐文件核验的已明确标注。

### 6.1 候选仓库总表

| 类别 | 仓库 | Stars / 更新 | 许可证 | 用途 | 结论 |
|------|------|--------------|--------|------|------|
| 后台骨架 | [satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin) | 17146 / 2026-12 | MIT（已核验） | Vite + React + shadcn/ui 管理后台，布局、侧边栏、表格、主题 | **采用**：作为 `/admin` 布局与组件组织骨架 |
| 后台骨架 | [marmelab/shadcn-admin-kit](https://github.com/marmelab/shadcn-admin-kit) | 1168 / 2026-12 | MIT（已核验） | shadcn/ui 管理组件套件 | **采用**：参考其 CRUD 组件拆分与表单范式 |
| 后台骨架 | [arhamkhnz/next-shadcn-admin-dashboard](https://github.com/arhamkhnz/next-shadcn-admin-dashboard) | 3370 / 2026-12 | 未逐文件核验 | Next.js 16 + shadcn/ui 仪表盘 | **参考**：仅看页面划分，不引入（本项目用 Vite SPA） |
| 表格 | [TanStack/table](https://github.com/TanStack/table) | 28729 / 2026-12 | MIT（已核验） | Headless 表格，排序/筛选/分页 | **采用依赖**：所有后台列表统一使用 |
| SSG | [Daydreamer-riri/vite-react-ssg](https://github.com/Daydreamer-riri/vite-react-ssg) | 240 / 2026-10 | MIT（已核验 LICENSE） | Vite + React Router data routes 静态生成；`getStaticPaths`、`loader` 构建期取数、`<ClientOnly/>`、`dirStyle: nested` | **未采用**：其 SSG 运行时 `await import('react-router-dom/server.js')` 依赖 v6 子路径，v7 已移除该导出；改用 React Router v7 官方静态渲染 API |
| SaaS 官网 | [nextjs/saas-starter](https://github.com/nextjs/saas-starter) | 16289 / 2026-12 | MIT（已核验） | 官网 + 定价页 + 登录 + shadcn/ui | **采用结构**：官网五页与定价对比的页面结构参考 |
| SaaS 官网 | [boxyhq/saas-starter-kit](https://github.com/boxyhq/saas-starter-kit) | 4973 / 2026-12 | 未逐文件核验 | 企业级 SaaS、组织/多租户范式 | **参考**：组织切换与权限边界设计 |
| SaaS 官网 | [mickasmt/next-saas-stripe-starter](https://github.com/mickasmt/next-saas-stripe-starter) | 3019 / 2026-12 | 未逐文件核验 | 用户角色 + 组织 + 定价表 + 管理面板 | **参考**：角色矩阵与套餐页信息层次 |
| 官网模板 | [saas-js/saas-ui-nextjs-landing-page](https://github.com/saas-js/saas-ui-nextjs-landing-page) | 408 / 2026-11 | 未逐文件核验 | SaaS 落地页分区 | **参考**：分区顺序，不引入 Chakra 依赖 |
| 官网模板 | [ShadcnDeck/chatdeck-shadcn-saas-landing-page-template](https://github.com/ShadcnDeck/chatdeck-shadcn-saas-landing-page-template) | 70 / 2026-12 | 未逐文件核验 | shadcn/ui 官网模板 | **参考**：与本项目样式栈一致的分区写法 |
| 云开发官方 | [TencentCloudBase/awesome-cloudbase-examples](https://github.com/TencentCloudBase/awesome-cloudbase-examples) | 438 / 2026-12 | MIT（readme 声明） | `web/ecommerce-management-backend`、`web/custom-login`、`web/cloudbase-react-template`、`miniprogram/tcb-demo-user` | **采用为官方范式**：SDK 初始化、登录流程、云函数目录 |
| 云开发工具 | [TencentCloudBase/CloudBase-AI-Toolkit](https://github.com/TencentCloudBase/CloudBase-AI-Toolkit) | 1177 / 2026-12 | 未逐文件核验 | CloudBase MCP/Skill、PG 与 Auth 操作规范 | **工具参考**：部署与数据库操作规范来源 |
| 支付 | [klover2/wechatpay-node-v3-ts](https://github.com/klover2/wechatpay-node-v3-ts) | 773 / 2026-11 | MIT（已核验） | 微信支付 APIv3 TS SDK，含 JSAPI/小程序支付、退款、验签、回调解密 | **服务端参考/可选依赖**：仅云函数使用 |
| 支付 | [vikingmute/better-wechatpay](https://github.com/vikingmute/better-wechatpay) | 327 / 2026-11 | 未逐文件核验 | 现代化 Node.js 微信支付 SDK | **备选**：SDK 选型对比用 |
| 电商中台 | [medusajs/medusa](https://github.com/medusajs/medusa) | 37654 / 2026-12 | MIT（企业版除外，已核验） | 商品/订单/支付领域模型 | **仅业务参考**：不引入，技术栈与部署形态不匹配 |
| 电商中台 | [spree/spree](https://github.com/spree/spree) | 15876 / 2026-12 | 未逐文件核验 | 多商户/市场电商 | **仅业务参考**：Ruby 栈，不引入 |
| 业务参考 | Tigshop / CRMEB | 见主方案《开源参考与对比分析》 | 需按仓库复核 | 商品/订单/会员/RBAC 后台页面 | **仅页面核对**：不复制代码 |

### 6.2 不采用清单

| 项目 | 不采用原因 |
|------|-----------|
| `fushengqian/fuint`、`fuintCatering` | AGPL-3.0，许可证不允许进入本项目代码 |
| `jeequan/jeepay`、`dromara/dax-pay` | LGPL-3.0，仅可研读设计 |
| `tgo` | 修改版 Apache-2.0，明确禁止多租户运营 |
| ICEPOS、ShopXO、likeshop 等 Java/PHP/PC 收银项目 | 技术栈、部署形态与本方案冲突 |
| `TencentCloudBase/cloudbase-js-sdk`（已归档） | 仅作历史实现查阅，不作为依赖来源；使用 npm 官方包 |
| 各类 awesome 列表仓库 | 只用于发现候选，不是可复用代码 |

### 6.3 复用方式总结

- **直接采用代码/依赖**：shadcn/ui、TanStack Query、react-hook-form、zod、`@cloudbase/js-sdk` v3.1+、React Router v7（含官方静态渲染 API）；后台布局参考 `satnaing/shadcn-admin`（MIT，保留版权声明）。
- **参考后自研**：订单状态机、支付三重防重、SPU/SKU 模型、分类删除守卫、后台页面文件夹结构、官网分区结构。
- **仅服务端使用**：微信支付 SDK；前端永远不接触证书与密钥。
- **许可证红线**：AGPL/LGPL/GPL 项目不得复制代码；无许可证项目不得商用复用；MIT 项目保留版权声明。

### 6.4 五轮检索补充：多租户切换、计费信息与缓存一致性

- **采用（C25）**：租户/门店切换器切换后必须按新上下文重置所有查询键与缓存；CRUD 变更后先 patch 可见行再 invalidate 相关查询，禁止返回旧数据。依据 `hexclave/multi-tenant-starter-template`（MIT）的 Teams / Team Switcher 与 `arnobt78/Warehouse-Stock-Inventory-Management-System--NextJS-FullStack`（MIT）的 `patch → invalidate` 实践。
- **参考**：`dodopayments/billingsdk`（GPL-3.0）的定价表、订阅管理、用量计、升降级与取消流程信息架构；代码不得引入，仅用于校验后台菜单与价格页结构。
- **不采用**：Next.js 15 + Vercel 运行时、MongoDB + Prisma + JWT 全栈迁移、GPL-3.0 组件复制；本方案仍为 Vite SPA + CloudBase Auth + PG RLS。
- 完整优劣与关键实现要点见[开源参考与对比分析](../06-工程规范与计划/开源参考与对比分析.md)第 10.3.5、10.5、10.6 节。

---

## 7. 数据模型扩展清单

在现有主方案模型上新增（仅列关键字段）：

| 表 | 关键字段 | 说明 |
|----|----------|------|
| `tenant` | `id, code, name, description, logo_url, contact_phone, contact_wechat, address, business_hours, status` | `code` 全局唯一，供 `/s/:tenantCode` 解析 |
| `tenant_page` | `tenant_id, hero_image, introduction, showcase_title, updated_at` | 展示单页配置，租户唯一一行 |
| `tenant_showcase` | `tenant_id, spu_id, sort` | 橱窗商品勾选与排序 |
| `site_content` | `page_key, section_key, title, body_json, sort, status` | 官网五页静态内容 |
| `help_article` | `id, category, title, body_md, sort, status` | 帮助中心文章 |
| `pricing_plan` | `code, name, price_monthly, price_yearly, quota_json, features_json, sort, status` | 价格页套餐口径 |
| `contact_message` | `id, name, phone, email, content, ip, handled, created_at` | 联系表单，脱敏展示 |
| `identity_link` | 见 3.4 节 | 云开发用户与小程序客户映射 |
| `tenant_user` | `tenant_id, cloudbase_uid, role_code, status` | 云开发用户到租户角色的绑定 |
| `spu`（扩展） | 增加 `is_showcase, showcase_sort` | 橱窗控制 |
| `article_category` | `tenant_id, name, sort` | 文章分类 |
| `article` | `tenant_id, category_id, title, summary, cover, body_md, status, is_top, sort, published_at, author_id` | 营销文章；`status` 取草稿/已发布/下架 |
| `delivery_order` | `tenant_id, order_id, provider, provider_order_no, tracking_no, carrier, status, shipped_at, delivered_at, tracking_json` | 运单；`provider` 取 express/flash |
| `print_record` | `tenant_id, order_id, print_type, content_snapshot, status, printed_at, operator, retry_count` | 打印任务与补打审计 |
| `print_template` | `tenant_id, type, name, content_json, is_default, version, status` | 小票/杯贴模板；`type` 取 receipt/label |
| `payment`（沿用） | `out_trade_no unique, order_id, amount, status, paid_at` | 支付记录与幂等 |
| `stock_log`（沿用） | `tenant_id, store_id, sku_id, before, after, change, type, ref_id, operator, created_at` | 库存流水，`type` 枚举见[商品与库存模型](../02-架构与设计/商品与库存模型.md)第 4 节 |
| `store`（扩展） | 增加 `business_status, status_updated_at, status_reason, status_operator_id` | 店铺经营状态 OPEN/CLOSED/ABNORMAL |
| `store_status_log` | `tenant_id, store_id, from_status, to_status, reason, operator_id, created_at` | 状态变更历史；状态未变化不写记录 |
| `inventory_health_snapshot` | `tenant_id, store_id, total_sku, total_qty, turnover_rate, slow_moving_count, out_of_stock_count, health_level, advice_json, computed_at` | 库存健康快照，定时刷新 |
| `business_daily_stats` | `tenant_id, store_id, stat_date, order_count, paid_amount, refund_amount, net_amount, cost_amount, gross_profit, new_members, coupon_redeemed` | 经营分析预聚合；`(tenant_id, store_id, stat_date)` 唯一 |
| `sku` 扩展 | `item_type, use_recipe, unit` | 物料/成品标记、是否按配方扣料、计量单位 |
| `sku_store_stock` 扩展 | `unit_cost_cents` | 移动加权平均成本 |
| `recipe` | `tenant_id, product_sku_id, material_sku_id, quantity, unit, version, status` | 配方明细，按成品聚合；版本化保留 |
| `stock_inbound` | `tenant_id, store_id, sku_id, quantity, unit_cost_cents, total_cost_cents, supplier, operator_id, created_at` | 入库单，进货价必填 |
| `stock_alert` | `tenant_id, store_id, sku_id, alert_type, current_qty, warning_qty, suggest_qty, status, created_at` | 补货提醒；`(tenant_id, store_id, sku_id, status=OPEN)` 唯一 |
| `forecast_snapshot` | `tenant_id, store_id, dimension, period_start, period_end, metric, predicted_low, predicted_expected, predicted_high, model_version, created_at` | 预测快照；`(tenant_id, store_id, dimension, period_start, metric, model_version)` 唯一 |
| `analysis_alert` | `tenant_id, store_id, alert_type, severity, metric, actual, expected, deviation, dimension_key, status, created_at` | 异常与趋势预警；`(tenant_id, store_id, alert_type, dimension_key, status)` 去重 |
| `forecast_deviation_reason` | `tenant_id, store_id, period_start, period_end, dimension, metric, reason_code, confirmed_by, created_at` | 偏差原因确认，Web 端管理动作 |
| `cs_faq_category` | `tenant_id, name, sort, status` | 客服题库分类 |
| `cs_faq` | `tenant_id, category_id, question, answer, keywords[], priority, status, hit_count, version` | 标准问答与关键词；按 `priority` 决定命中顺序 |
| `cs_faq_log` | `tenant_id, faq_id, user_question, matched_keyword, source, reply_type, created_at` | 命中日志，统计题库命中率与 AI 降级率 |
| `cs_session_context` | `tenant_id, openid, conversation_id, scene_code, code_type, biz_id, status, expires_at, created_at` | 客服会话租户上下文，由 `scene.resolve` 或订单归属推导；`(tenant_id, openid, conversation_id, status=ACTIVE)` 唯一 |
| `credit_account` / `credit_grant` / `credit_ledger` | 见[租户积分计费改造方案](租户积分计费改造方案.md)第 7 节 | 积分余额快照、发放批次与逐笔流水；`credit_ledger` append-only，供 5.11 节明细页查询 |

**索引与隔离**：所有业务表带 `tenant_id` 并纳入 PG RLS。唯一索引（幂等权威，云数据库仅作短 Key 缓存、不参与正确性判定）：

| 唯一键 | 用途 |
|--------|------|
| `tenant.code` | 租户短码 |
| `payment.out_trade_no` | 支付下单幂等 |
| `callback_event(provider, event_id, out_trade_no)` | 支付回调幂等三层防线第二层 |
| `(channel, external_order_no)` | 外卖/渠道订单幂等 |
| `(external_order_no, refund_no)` | 外卖退款逆向幂等 |
| `(out_trade_no, refund_no)` | 支付退款逆向幂等 |
| `member_wallet_ledger(order_id, type, refund_no)` | 会员账本幂等 |
| `client_event_id` | 本地离线/分级同步幂等 |
| `(order_id, print_type)` | 自动打印幂等 |
| `identity_link(tenant_id, provider, provider_uid)` | 身份映射唯一 |
| `(tenant_id, store_id, sku_id, status=OPEN)` | 补货提醒未处理去重 |
| `(tenant_id, product_sku_id, material_sku_id, version)` | 配方版本唯一 |

查询索引：`article(tenant_id, status, published_at)`、`delivery_order(tenant_id, order_id)`、`print_record(tenant_id, order_id)`、`recipe(tenant_id, product_sku_id, status)`、`stock_inbound(tenant_id, store_id, created_at)`。

---

## 8. 安全与合规

| 项 | 要求 |
|----|------|
| 租户隔离 | 服务端统一租户上下文，从身份推导 `tenant_id`；所有查询叠加 RLS；禁止前端传 tenant_id 越权 |
| 公开接口 | 官网与租户单页只读接口限定字段白名单；联系表单按 IP + 手机号分级限流 |
| 身份认证 | 管理后台接口强制校验云开发登录态；权限按 `{module}:{action}` 编码，接口级守卫 |
| 密钥管理 | 支付证书、APIv3 密钥、第三方 API Key 只存云函数环境变量/加密配置；`.env` 加入 `.gitignore`；无默认回退值 |
| 传输与响应头 | 强制 HTTPS；CSP、HSTS、X-Content-Type-Options、X-Frame-Options、Referrer-Policy 由网关统一注入 |
| 限流 | 全局、登录、支付、AI、导出分级限流，防止暴力破解与 API 账单刷爆 |
| 数据返回 | DTO 白名单；日志脱敏 Token、密码、手机号、身份证；生产错误堆栈不返回前端 |
| PIPL | 联系表单与会员数据遵循最小必要原则，配套《隐私政策》；敏感信息单独同意 |
| 内容安全 | 联系表单、帮助反馈等 UGC 入口做内容安全检测 |
| 审计 | 订单状态变更、退款审批、权限变更、橱窗配置变更写操作日志 |

**安全设计说明**：本方案不把任何身份判定放在前端；前端的按钮禁用与路由守卫仅为体验优化，真正的授权在云函数与 RLS 双层完成。公开接口与后台接口使用不同的云函数入口，避免共用处理器导致权限绕过。

---

## 9. 实施计划

| 阶段 | 周期 | 交付物 | 依赖 |
|------|------|--------|------|
| P0 | 1 周 | 工程骨架：Vite + React 19 + Tailwind 4 + shadcn/ui + 路由；配置 React Router v7 预渲染链（客户端 + SSR + prerender 脚本）与 CSR 混合产物；COS 静态网站 + CDN 配置（404 回退、安全响应头）；云函数网关配置 | 环境 ID、CloudBase PG 已开通、COS 与 CDN 已开通 |
| P1 | 2 周 | 云开发用户登录、租户绑定与 RBAC；后台布局；商品、分类管理；商品配置向导（分类→规格→商品） | 云开发用户系统开通、角色口径确认 |
| P2 | 2 周 | 订单管理与发货、支付记录、退款审批、库存流水；物流/快递管理与订单打印；仪表盘；报表订阅（指标摘要定时推送）；订阅付费与付费订单管理 | 主方案 Phase 1 支付链路可用、订阅支付网关开通、物流凭证申请 |
| P3 | 1.5 周 | 官网五页与内容配置；租户展示单页与文章页预渲染（含 `getStaticPaths` 与增量重建）；橱窗配置、营销文章按档位广告；价格页四周期与权益展示 | 品牌素材、四周期价格与权益数值确认、租户 code 列表可用 |
| P4 | 1 周 | 联调、安全自检、导出审计、部署脚本固化 | 全部前置阶段 |

关键路径：P0 → P1 → P2；P3 可与 P2 并行（不同页面域，共享组件需先冻结）。

规划项归属：商品配置向导随 P1 商品管理交付，按「分类 → 规格 → 商品」顺序引导，复用现有分类与规格模板接口；报表订阅随 P2 仪表盘交付，推送渠道与限流沿用现有订阅消息与分级限流机制。两项均不改动已定稿的页面与权限设计。

---

## 10. 决策与剩余事项

### 10.1 已确认决策

| 事项 | 结论 |
|------|------|
| 官网与租户单页域名 | 共用主域名，租户单页走 `/s/:tenantCode` 路由，不启用独立域名 |
| Web 端支付范围 | 顾客交易支付只在小程序；订阅付费（购买/续费/升级/加购）在 Web 管理后台完成，由云函数发起支付、前端展示二维码或结果 |
| 租户展示单页交易能力 | 只展示联系方式、商品橱窗与营销文章，不承接下单交易 |
| 物流/快递方式 | 快递走微信物流助手、即时配送走同城能力，策略模式按履约方式切换；Web 负责运单管理与面单打印，门店小票/杯贴仍由小程序直连；商城订单凭证走 Web 浏览器原生打印 |
| 文章详情页广告 | 服务端按租户档位注入 `ad_slots`：免费版展示平台广告，个人版及以上去广告；前端只渲染，不自行判断 |
| 短码规则 | 支持停用态，不引入有效期 |
| 企业版独立环境 | 共用同一份前端构建产物，环境配置运行时从 `/config.json` 拉取；租户静态页按环境各自的租户 code 列表构建 |
| 云开发登录能力 | 短信验证码与微信开放平台登录按默认开通；管理后台主用手机号验证码，店员可用用户名/密码 |
| 套餐能力口径 | 按《部署模式》版本套餐能力矩阵与配额建议执行 |

### 10.2 剩余事项

| 事项 | 归属 | 影响 |
|------|------|------|
| 套餐价格数值填充 | 决策者 | 建议锚点见[收费模式](收费模式.md)第 1 节，计费规则见第 2、3 节；只影响 `/pricing` 页文案与 `pricing_plan` 表数据，不阻塞页面结构与开发 |

---

## 11. 参考来源

- 本项目：`README.md`、`docs/总体架构.md`、`docs/支付方案.md`、`docs/打印方案.md`、`docs/商品与库存模型.md`、`docs/小程序端能力.md`、`docs/部署模式.md`、`docs/收费模式.md`、`docs/安全与合规.md`、`docs/开源参考与对比分析.md`
- 业务参考：项目外部参考资料（非交付物）`docs/design/order-state-machine.md`、`docs/design/payment-security.md`、`docs/design/product-api-design.md`、`docs/design/stock-design.md`、`docs/modules/4.1-商品管理模块.md`、`docs/modules/4.2-商品分类模块.md`、`docs/modules/4.7-订单管理模块.md`、`docs/modules/4.10-物流模块.md`、`docs/guide-standards.md`、`docs/guide-security.md`
- GitHub 候选：见第 6 节表格链接；CloudBase 登录流程取自 `TencentCloudBase/awesome-cloudbase-examples` 的 `web/crm/skills/auth-skill/web-sdk/web_login_flows.md`
