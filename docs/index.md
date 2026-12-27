# 文档索引（Documentation Index）

| 元数据 | 值 |
|---|---|
| 状态 | 已维护 |
| 范围 | 项目根目录 `docs/` 与 `apps/scripts/README.md` |
| 事实来源 | 以代码实际实现为准；文档与代码冲突时按下文约定同步修订 |

## 1. 文档索引

### 1.1 实现说明

| 文档 | 内容 |
|---|---|
| [`framework.md`](./framework.md) | 目录职责、启动链路、后台鉴权、注册契约、自定义模块使用方法、构建与运行、环境变量与扩展方式 |
| [`authentication.md`](./authentication.md) | 认证机制、核心流程、OpenAPI 3.1 端点与错误码、数据存储、安全约束、配置项与运维 |
| [`options.md`](./options.md) | 系统配置机制、OpenAPI 3.1 端点、数据模型、安全控制、配置项与运维 |
| [`posts.md`](./posts.md) | 内容管理机制、数据模型与 RPC、自定义内容类型注册、OpenAPI 3.1 端点、前端编辑链路与安全控制 |
| [`../apps/scripts/README.md`](../apps/scripts/README.md) | `cloudbase:init`、`db:create/sync`、`cloudbase:build/verify/deploy` 操作、环境变量与排查 |

### 1.1.1 自定义模块文档

| 文档 | 内容 |
|---|---|
| [`../modules/mall/product/README.md`](../modules/mall/product/README.md) | 商品主数据模块：SPU/SKU/分类/品牌/属性/库存/规格模板/售后模板/价格日志、单事务保存与端点 |
| [`../modules/mall/scene/README.md`](../modules/mall/scene/README.md) | 场景值分销与接龙收款模块：场景商品定价、推荐位、独立库存与后续扩展边界 |
| [`../modules/mall/agent/README.md`](../modules/mall/agent/README.md) | 代理商体系模块：商品范围与佣金比例配置、订单范围校验与佣金记录 |
| [`../modules/mall/order/README.md`](../modules/mall/order/README.md) | 订单履约模块：订单状态机、金额重算、库存与佣金联动 |
| [`../modules/mall/payment/README.md`](../modules/mall/payment/README.md) | 支付退款模块：微信支付 APIv3 签名验签、三层幂等、金额重算、双人审批退款与对账 |

### 1.2 架构与方案

| 文档 | 内容 |
|---|---|
| [`../README.md`](../README.md) | 项目定位、架构、包规划、安全边界与实施路线图 |
| [`logging.md`](./logging.md) | 日志模块划分、完成钩子编排、脱敏与存储约定、依赖关系与实施路线 |
| [`media.md`](./media.md) | 媒体库与云存储复用方案：复用边界、上传链路、对外接口、安全约束与实施路线 |
| [`static-site.md`](./static-site.md) | 静态站点管理模块方案：模板渲染生成 HTML 站点、云存储桶 + 独立域名承载、内容关联、页面独立上传与 `/p/{publicId}` |
| [`gap-review-webian-merchant.md`](./gap-review-webian-merchant.md) | 对照 Webian Merchant 规划的差异缺口审查：38 模块覆盖度、云函数/数据/页面/权限缺口、改造分期与待决策项 |
| [`gap-audit-plan-vs-code.md`](./gap-audit-plan-vs-code.md) | 对照 `docs/plan/` v1.44 与当前代码的完整缺口审计：职责边界冲突、基线核对与审查稿修正、38 模块/16 函数/数据/页面/权限/安全缺口、规划内部冲突与双口径分期 |
| [`development-plan-merchant-platform.md`](./development-plan-merchant-platform.md) | 商户平台详细开发方案（cloudbaseone 单体承载口径）：阶段 0 口径冻结、16 函数目标架构、一次性切换策略、38 模块四周期实施任务与代码入口、数据库/幂等/安全/测试规范与里程碑门禁 |
| [`miniprogram-development-plan.md`](./miniprogram-development-plan.md) | 微信小程序开发方案：背景目标、核心与可选功能、页面结构与交互流程、数据结构、接口需求与待补端点、阶段排期、测试验收与上线维护 |
| [`miniprogram-remaining-checklist.md`](./miniprogram-remaining-checklist.md) | 小程序剩余事项执行清单：按小程序与云端（S1–S11）、硬件与实体终端（H1–H6）分组的可勾选清单，含前置依赖、推荐执行顺序、配置凭据核对与命令速查 |

### 1.3 开发规范与约定

| 文档 | 内容 |
|---|---|
| [`guide-standards.md`](./guide-standards.md) | 当前代码事实基线：仓库结构、页面与路由、组件分层、数据层与 Hooks、类型与编码规范、云函数与数据库、测试与命令 |
| [`guide-security.md`](./guide-security.md) | 当前安全实现：认证与会话、鉴权与权限、限流与封禁、响应头与 CSP、密钥与配置、输入校验与日志脱敏、未实现项事实表 |
| [`guide-page-module.md`](./guide-page-module.md) | 页面模块结构与编写规范：入口、三件套 Hook、`layout/` 与 `block` / `layout` 层级边界、验收标准 |
| [`guide-custom-module.md`](./guide-custom-module.md) | 自定义模块编写规范与模板：`modules/<group>/<name>/` 声明与约定式页面、补充路由与小部件、启停与冲突处理、权限与模块配置值、验收标准 |
| [`suite-organization.md`](./suite-organization.md) | 模块分组组织方案：小程序、商城与外向屏内容归入 `modules/`（外向屏 `modules/display/ws/` 与 `cloudrun/`）、上传管理并入 `apps/src/pages/Uploads/`、官网与静态站点合并为 `apps/src/pages/Sites/`、云函数留在根 `cloudfunctions/` 并做域归类、`packages/` 内容审计与归位（业务 SQL 迁入模块，根引用契约/工具改为云函数侧自包含或保留根公共层）、删除 `modules/` 即复用默认项目、SO-00～SO-06 验收与实施顺序 |

## 2. 文档与代码一致性约定

### 2.1 原则

以代码的实际实现为准，文档必须随代码同步更新。发现冲突时，禁止为迁就过时文档回退正确实现，也禁止让冲突长期留存；应在同一批次内核实并修订文档。

### 2.2 适用范围

| 范围 | 具体内容 |
|---|---|
| 接口定义 | 端点与方法、鉴权、请求/响应字段、V4 包络与错误码、HTTP 状态、类型契约与 DTO、调用签名 |
| 配置说明 | 环境变量名与默认值、必填/可选性、构建期注入清单、前端注入规则、环境差异 |
| 功能描述 | 业务流程、权限规则、会话与令牌生命周期、限流封禁、TTL、异常安全场景、目录与架构 |
| 使用示例 | 命令、代码片段、调用示例、运维 Runbook、验证清单与测试结论 |
| 变更依据 | 代码位置（文件:行号或模块）与版本/日期元信息 |

### 2.3 冲突处理流程

1. **发现与核实**：对照生效代码（含构建注入与部署配置）及提交历史，区分「代码已变更、文档未同步」与「代码本身存在缺陷」。
2. **判定与处置**：代码正确时按代码修文档；代码有缺陷时先修代码再同步文档，以生效代码为唯一事实来源。
3. **同批同步**：在同一改动批次内更新所有受影响文档，保持原有结构与术语风格，清理过时内容而非简单追加，必要时注明代码依据。
4. **一致性校验**：逐项核对端点、配置项、错误码与示例，扫描过时关键词与失效链接，运行相关测试与构建。
5. **记录与提交**：按工作日志规范记录；文档随对应代码同批提交，工作日志随该批最后一次提交一并提交，不单独成 commit。

### 2.4 责任归属

| 角色 | 职责 |
|---|---|
| 代码改动发起人 | 对所涉文档负首要同步责任，提交前自查并更新 |
| 评审者 / 模块负责人 | 核对文档与代码一致性，要求同批修正；不得合并已知冲突 |
| 文档维护者 | 维护索引并定期巡检（版本发布前、阶段验收时），发现冲突牵头修订；任何成员均可先行修正 |
| AI 辅助开发 | 代码改动后主动核对并更新文档；发现冲突先给出代码依据，禁止按过时文档反向修改代码 |
