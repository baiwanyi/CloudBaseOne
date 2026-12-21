# Options 模块安全自检表

> 版本：1.0
> 日期：2026-12-16
> 范围：系统配置云函数 `cloudfunctions/options/` 与前端公开读取链路。
> 说明：本表按安全机制逐项核对实现与验证状态；未实施项明确标注，不以"计划中"充当已落实。

## 1. 敏感数据保护

| 检查项 | 实现 | 验证 |
|---|---|---|
| secret 值加密存储 | `secret.service.ts` 用 AES-256-GCM（`cloudbaseone/device-auth/crypto` 的 `encryptSecret`），密文格式 `v1:iv:tag:data` | 单测「密文往返一致且不含明文」通过 |
| 主密钥不硬编码 | `OPTIONS_ENCRYPTION_KEY` 经环境变量注入，支持 `_NEXT` 双槽轮换；缺失时写 secret 失败 | 代码审查：`lib/config.ts` 唯一读取 env，无默认值 |
| DTO 脱敏下发 | `toDto` 对 `isEncrypted` 项以 `maskSecret()` 置空，明文永不出网 | 代码审查 + 公开端点只回非加密键 |
| 公开端点过滤 | `batchPublicValues` 仅放行 `scope=public && !encrypt` 的键，非白名单与 secret 静默忽略 | 单测「仅返回白名单非加密键」通过 |
| 审计不落配置值 | `writeAudit` 只记录 requestId/action/key/租户/IP/状态，不写配置值 | 代码审查：`audit.service.ts` |

## 2. 租户隔离

| 检查项 | 实现 | 验证 |
|---|---|---|
| 查询强制注入 tenantId | `store.queryDocs` 所有查询拼 `{ tenantId, ...condition }`；文档主键 `tenantId::key` | 单测「租户 A 写入后租户 B 读不到」通过 |
| 跨租户 CAS 拒绝 | `updateWhere` 条件含 tenantId，版本与租户双重匹配 | 单测「CAS 版本冲突时不改动数据」通过 |
| 播种租户隔离 | `seedOptions` 按 tenantId 独立写入，重复执行不覆盖 | 单测「不同租户独立播种」「重复执行不覆盖」通过 |

## 3. 输入校验与并发

| 检查项 | 实现 | 验证 |
|---|---|---|
| 键名白名单 | `validateOptionKey` 只允许预设内的合法键名 | 单测「键名校验拒绝非法与未知键」通过 |
| 值类型校验 | `validateOptionValue` 按 select/number/boolean/大小上限校验 | 单测「值校验覆盖候选值与布尔」通过 |
| 批量上限与去重 | `validateBatchKeys` 限制数量且拒绝重复键 | 单测「批量校验拒绝重复键」通过 |
| 乐观锁 CAS | 更新/启停带 version 条件，冲突不改数据 | 单测「CAS 版本冲突」通过 |
| 系统项禁删 | `removeOption` 拒绝 `isSystem` 项 | 单测「系统内置项禁删」通过 |

## 4. 鉴权与边界（当前状态）

| 检查项 | 实现 | 状态 |
|---|---|---|
| 管理端点鉴权 | `admin.options.*` 用管理 Bearer + CIDR 守卫 | 已实现于云函数；**前端管理页面未接入**（鉴权底座缺失，见下） |
| 内部端点鉴权 | `internal.options.get` 用内部 Bearer 守卫 | 已实现于云函数 |
| 公开端点 | 无鉴权，仅限流；只回白名单非加密值 | 已实现并接入前端查看页 |
| 前端管理页面 | P4 仅做公开配置查看页，未接 admin 增删改 | 当前交付边界：前端不持有任何管理密钥 |
| 权限守卫负向测试 | 越权 403/404 的端到端测试 | **未实施**：依赖尚未存在的登录/BFF 鉴权链路 |

## 5. 明确未实施项（不冒充已完成）

- **旧数据迁移脚本**（`kv_cache` → `cb_options`）：本仓库为全新底座，无旧 `kv_cache` 存量数据；参考项目 cloudbaseone 的数据不属本仓库，故不臆造迁移脚本。待确有迁移需求时按对账/dry-run/回滚三要素补做。
- **鉴权端到端负向测试**：依赖登录换票 + 会话校验 + BFF 链路，该底座当前缺失，未实施。
- **产物构建/部署验证**：需真实 `.env` 与目标环境，留待部署阶段。

## 6. 当前验证结论

- `pnpm typecheck`：通过
- `pnpm lint`：通过
- `pnpm test`：27/27 通过（其中 options 云函数 14 项，覆盖上述加密/租户/校验/CAS/播种/公开过滤全部可测安全点）
