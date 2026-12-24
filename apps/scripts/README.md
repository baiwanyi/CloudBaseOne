# scripts 命令说明

本目录承载项目级 Node 脚本（Node 原生运行 TypeScript，无额外构建），并在根 `package.json` 中以 `pnpm run <命令>` 暴露。日常统一通过 pnpm 执行，禁止改用 npm / yarn。

> 安全约定：`.env`、`.env.local` 已被 `.gitignore` 忽略；任何密钥只能写入这两个被忽略的文件或程序环境变量，禁止写入源码、文档或 `.env.example` 的真实值，命令日志也只输出键名、不回显取值。

---

## 1. 命令总览

| pnpm 命令 | 脚本 / 实现 | 作用 |
|---|---|---|
| `pnpm run cloudbase:init` | `node apps/scripts/cloudbase-init.ts` | 认证链路一键初始化：建立 `.env` / `.env.local`、生成随机密钥、校验必填配置，执行建表与 `cbf deploy` 构建部署，并在部署后幂等播种站点默认参数到文档库 |
| `pnpm run db:create` | `node apps/scripts/db.ts create` | 连接 PostgreSQL，新建 `cms` schema 与迁移记录表，应用 `packages/database/migrations/*.sql` 并执行 `packages/database/seeds/*.sql`（首次初始化）；全新建库最终态 SQL 见 `packages/database/schema/*.sql` |
| `pnpm run db:sync` | `node apps/scripts/db.ts sync` | 应用未执行过的迁移，并幂等刷新种子（日常同步） |
| `pnpm run cloudbase:build` | `cbf build` | 调用 cloudfunctionone CLI 构建云函数产物到 `.cloudbase/<函数名>/`（自动执行 `prepare-env`） |
| `pnpm run cloudbase:verify` | `cbf verify` | 对 `.cloudbase/` 产物做结构、依赖声明、环境变量注入与可加载性自检 |
| `pnpm run cloudbase:deploy` | `cbf deploy` | 构建并部署消费端云函数（需本机 `tcb login` 登录态） |

> 说明：日常云函数构建与部署统一使用 `pnpm run cloudbase:deploy`；`cloudbase:init` 用于补齐 `.env` 密钥、建表与初始化后播种默认配置。`cloudbase:build` / `cloudbase:verify` 用于单独重跑构建或自检阶段。
>
> 首次运行前需已执行 `pnpm install`（`apps/scripts/db.ts` 复用 `cloudbaseone` 依赖中的 `pg` 驱动，`cbf` 位于 `node_modules/cloudbaseone`）。

---

## 2. `pnpm run cloudbase:init` 认证链路初始化

脚本：`apps/scripts/cloudbase-init.ts`。面向新项目 / 新环境完成 CloudBase 登录与换票链路的端到端准备，幂等可重复执行。

### 2.1 执行流程

1. **补齐 `.env`**：读取根目录 `.env.example` 作为模板与现有 `.env` 合并。
   - 只追加 `.env` 中缺失的键，**已有值绝不覆盖**。
   - 新追加的非密钥键使用模板默认值（如 `CLOUDBASE_REGION=ap-shanghai`、`VITE_API_BASE=/api`）。
   - `VITE_PUBLISHABLE_KEY` 不进入 `.env` 的模板合并，统一由 `.env.local` 承载。
2. **生成随机密钥**：模板中的随机密钥若缺失或为空，自动使用 `crypto.randomBytes(32)` 生成并写入 `.env`（非空已有值不覆盖）：
   - 32 字节 base64：`AUTH_SESSION_KEY`、`OPTIONS_ENCRYPTION_KEY`、`CLOUDBASE_MASTER_KEY`、`CLOUDBASE_MASTER_KEY_NEXT`
   - 64 位十六进制：`CSRF_TOKEN_SECRET`、`OPTIONS_ADMIN_KEY`
   - 程序只输出“已生成”的键名，不打印任何密钥值。
3. **创建 / 补齐 `.env.local`**：确保存在 `VITE_PUBLISHABLE_KEY=` 行；若 `.env` 中已有非空的 `VITE_PUBLISHABLE_KEY` 值而 `.env.local` 为空，会回填到 `.env.local`（保留已有其他行）。
4. **校验必填项**（合并 `.env` 与 `.env.local` 的值，并允许进程环境变量兜底）。若有缺失，逐项输出获取方式后以退出码 1 停止，**不执行任何云端写入**：
   - `CLOUDBASE_ENV_ID`：CloudBase 环境 ID（MCP `queryEnv` 或控制台）
   - `CLOUDBASE_REGION`：运行地域（模板默认 `ap-shanghai`）
   - `CLOUDBASE_APIKEY`：服务端 API Key（`service_role`，MCP `manageAppAuth(action="createApiKey", keyType="api_key")` 或控制台；`cbf build` 必填，auth 云函数用于令牌校验/文档库/CloudBase PG RPC）
   - `VITE_PUBLISHABLE_KEY`：Web SDK publishable key（MCP `manageAppAuth(action="ensurePublishableKey")` 或控制台，需写入 `.env.local`）
   - `AUTH_SESSION_KEY`、`CSRF_TOKEN_SECRET`、`OPTIONS_ENCRYPTION_KEY`、`OPTIONS_ADMIN_KEY`、`CLOUDBASE_MASTER_KEY`：上一步自动生成，正常不会缺失
5. **串行执行后续步骤**（校验通过后，按顺序执行，任一环节失败即停止并返回非零退出码）：
   1. `node apps/scripts/db.ts create`：建表（`cbos.permissions` / `cbos.roles` / `cbos.users`）并写入种子（**仅在配置了 `PG_DSN` 时执行**；共享 PG 无 TCP 连接串时明确提示并跳过，需已通过控制台 DMC 等途径应用 `packages/database/schema` 全新建库或 `packages/database/migrations` 增量迁移）
   2. `cbf deploy`：一次完成云函数构建、目标自检与部署，默认只部署消费端函数（不含框架内建 `health` 等），避免覆盖已上线且使用不同主密钥的框架函数
   3. **播种系统默认配置**：以 `OPTIONS_ADMIN_KEY` Bearer 调用 `POST /options/internal/seed`（默认 `https://<CLOUDBASE_ENV_ID>.service.tcloudbase.com/options/internal/seed`，`VITE_API_URL` 优先取域名 origin，不附加 `/api` 前缀；超时 30 秒），向文档库 `cb_options` 幂等写入 20 项系统预设（站点名、作者、描述、关键词、默认语言及 15 项图片处理参数，含 `defaultValue` 与 `candidates`）；已存在键不覆盖，仅输出新建与跳过数量；模块 `module.ts` 的 `options` 仅作为管理页可添加配置项目录，不参与初始化播种

### 2.2 使用示例

```bash
# 首次初始化（补齐 .env / .env.local 与随机密钥；有 PG_DSN 时执行建表）
pnpm run cloudbase:init

# 日常云函数构建与部署（增量构建 + 定向自检 + 仅上传变更函数）
pnpm run cloudbase:deploy

# 仅部署单个函数（强制上传，不受跳过机制影响；注意不带 "--"）
pnpm run cloudbase:deploy --only auth
```

执行部署前本机需有 `tcb login` 登录态（`cbf deploy` 依赖 `@cloudbase/cli`）；未登录会由部署步骤报错。

### 2.3 只跑部分阶段

```bash
pnpm run db:create                 # 仅建表与种子
pnpm run db:sync                   # 仅增量迁移与幂等种子同步
pnpm run cloudbase:build           # 仅构建云函数
pnpm run cloudbase:verify          # 仅自检产物
pnpm run cloudbase:deploy          # 部署全部已构建函数
pnpm exec cbf deploy --only auth   # 仅部署 auth（推荐）
pnpm exec cbf deploy --only auth,options  # 同时部署多个函数
```

---

## 3. 环境文件与变量

### 3.1 文件职责

| 文件 | 生成 / 维护方式 | 是否提交 | 说明 |
|---|---|---|---|
| `.env.example` | 手工维护 | 是 | 模板，所有真实值留空；含前端、数据库与云函数部署变量 |
| `.env` | `cloudbase:init` 首次生成并按模板补齐 | 否 | 环境 ID、地域、云函数密钥、数据库连接串；已有值不被覆盖 |
| `.env.local` | `cloudbase:init` 创建 / 补齐 | 否 | 承载前端 `VITE_PUBLISHABLE_KEY`（公开凭证） |
| `.cloudbase/` | `cbf build` 生成 | 否（已 gitignore） | 云函数构建产物与根 `cloudbaserc.json`；已被 ESLint 忽略 |
| `cloudbase/` | 勿提交 | 否 | **禁止保留**：CloudBase MCP 迁移工具可能在根生成该目录及 `cloudbase/migrations/`，会被 cloudbaseone CLI 误判为项目根；MCP 迁移执行后应确认删除 |

### 3.2 变量速查

| 变量 | 归属 | 来源 | 说明 |
|---|---|---|---|
| `CLOUDBASE_ENV_ID` | 前端 + 云函数 | MCP / 控制台 | CloudBase 环境 ID，构建时注入前端 `import.meta.env` |
| `VITE_PUBLISHABLE_KEY` | 前端 | MCP / 控制台 | Web SDK publishable key（公开凭证），写入 `.env.local`，由 `cloudbase.init({ accessKey })` 使用 |
| `VITE_API_BASE` / `VITE_API_URL` | 前端 | 模板默认 / 按部署填 | 网关路径前缀（默认 `/api`）与跨域部署时的完整网关域名 |
| `VITE_FILE_DOMAIN` | 前端 | 选填 | 云存储文件访问域名 |
| `CLOUDBASE_REGION` | 云函数 | 模板默认 | 云函数运行时地域（默认 `ap-shanghai`） |
| `CLOUDBASE_APIKEY` | 云函数部署 + auth 云函数 | MCP / 控制台 | 服务端 API Key（`service_role`）；`cbf build` 必填，auth 用于网关令牌校验、文档库与 PG RPC，禁止暴露到前端 |
| `AUTH_SESSION_KEY` | auth 云函数 | `cloudbase:init` 自动生成 | 32 字节 base64；会话 sid 派生 |
| `CSRF_TOKEN_SECRET` | auth 云函数 | `cloudbase:init` 自动生成 | 64 位十六进制；CSRF Token 签名 |
| `REFRESH_ENABLED` / `REFRESH_TTL_SECONDS` / `ABSOLUTE_SESSION_TTL_SECONDS` / `AUTH_CORS_ORIGINS` | auth 云函数 | 模板默认 / 按需填写 | 刷新端点开关（默认关闭）、刷新令牌与会话绝对寿命、跨站精确来源白名单；均须列入 `function.config.ts` 才会注入云端产物 |
| `OPTIONS_ENCRYPTION_KEY` | options 云函数 | `cloudbase:init` 自动生成 | 32 字节 base64；敏感配置项加密主密钥 |
| `OPTIONS_ADMIN_KEY` | options 云函数 | `cloudbase:init` 自动生成 | 64 位十六进制；管理面 Bearer 密钥 |
| `CLOUDBASE_MASTER_KEY` / `CLOUDBASE_MASTER_KEY_NEXT` | 框架主密钥 | `cloudbase:init` 自动生成 | 32 字节 base64；加解密框架敏感数据，轮换期用 NEXT，生成后需备份（丢失后历史密文无法解密） |
| `PG_DSN` | 仅 `pnpm db:create/db:sync` 本地直连脚本 | 控制台 PostgreSQL「连接管理」（选填） | PostgreSQL 连接串（不注入前端）；共享 PG 无 TCP 连接串时 auth 云函数不读取该变量 |
| `PG_SSL_CA` | 仅数据库直连脚本 | 选填 | PostgreSQL TLS 根证书 PEM |
| `PG_SCHEMA` | 数据库脚本与 SQL 渲染 | 选填，留空默认 `cbos` | 业务表所在 PostgreSQL schema；仅允许 `A-Za-z0-9` 且最长 8 位，非法值立即报错 |

---

## 4. CloudBase 平台侧配置（MCP / 控制台）

以下配置属于 CloudBase 平台管理面，**不在本地脚本内自动完成**，需在启动前通过 CloudBase MCP 或控制台配置：

1. **安全域名**：`queryEnv(action="domains")` 检查；`manageEnv(action="addSecurityDomain", domains=["localhost:5173", "<生产域名>"])` 加入浏览器实际访问的 `host:port`。平台侧生效可能需要数分钟。
2. **登录方式**：
   - `queryAppAuth(action="getLoginConfig")` 查看当前方式；`manageAppAuth(action="patchLoginStrategy", patch={ usernamePassword: true })` 开启用户名密码登录。
   - 邮箱验证码登录：先 `manageAppAuth(action="updateProvider", providerId="email", config={ On: "TRUE", EmailConfig: { On: "TRUE", SmtpConfig: {} } })` 开启邮箱 provider 与内置邮件代发，再 `manageAppAuth(action="patchLoginStrategy", patch={ email: true })`；最后换热查询确认 `email: true`。
   - Google / 微信 OAuth：需用户提供第三方 Client ID / Secret 后，通过 `manageAppAuth(action="addProvider" / "updateProvider")` 配置；无凭据时不要伪造配置。
3. **Publishable Key**：`queryAppAuth(action="getPublishableKey")` 为空时执行 `manageAppAuth(action="ensurePublishableKey")` 获取，写入 `.env.local` 的 `VITE_PUBLISHABLE_KEY`（不要写入源码或提交仓库）。
4. **服务端 API Key**：`manageAppAuth(action="createApiKey", keyType="api_key", keyName="<project>-server", expireIn=0)` 创建并只写入 `.env` 的 `CLOUDBASE_APIKEY`。
5. **数据库表结构**（可选 MCP 路径）：已通过 MCP `managePgDatabase(action="applyMigration")` 与 `action="execute"` 执行过迁移和种子时，本地 `db:create` 仍可幂等重跑；但请注意删除 MCP 自动生成的根 `cloudbase/` 目录（见 3.1）。

---

## 5. 数据库脚本（`apps/scripts/db.ts`）

### 5.1 `db:create` / `db:sync`

- 入口：`node apps/scripts/db.ts create|sync`（经 `pnpm run db:create` / `pnpm run db:sync` 调用）。
- 读取根 `.env` 的 `PG_DSN`，`PG_SSL_CA` 非空时启用 TLS 并校验服务端证书；读取 `PG_SCHEMA`（留空默认 `cbos`，仅允许 `A-Za-z0-9` 且最长 8 位），通过 `apps/scripts/pg-schema.ts` 校验并以双引号渲染 SQL；使用 `cloudbaseone` 依赖内的 `pg` 驱动直连。
- `packages/database/schema/` 存放全新建库最终态 SQL（表、RLS、RPC、触发器，按 `0001`–`0006` 顺序执行，以默认名 `cbos` 落盘），不含迁移记录；`packages/database/migrations/` 只存放增量更新。
- 增量迁移文件位于 `packages/database/migrations/`，按文件名升序经 `renderPgSql` 替换默认 schema 后执行；在事务内执行并写入 `<PG_SCHEMA>.schema_migrations`，已记录的版本跳过（`db:create` 与 `db:sync` 当前都执行「应用未执行迁移 + 全部种子」，种子文件使用 `ON CONFLICT DO NOTHING` 幂等）。
- 种子文件位于 `packages/database/seeds/`，同样经 `renderPgSql` 渲染后按文件名升序幂等执行；当前包含权限字典与 `admin` / `user` 角色种子。
- 日志只输出应用/跳过/执行的迁移与种子文件名摘要与当前 schema；不打印连接串、账号或密码。
- 缺少 `PG_DSN` 或 `PG_SCHEMA` 格式非法时立即报中文错误并退出码 1。

### 5.2 与 MCP 执行迁移的差异

| 方式 | 适用场景 | 迁移记录 |
|---|---|---|
| `pnpm run db:create` / `db:sync` | 本地 / CI 持有 `PG_DSN` 直连（共享 PG 不支持） | 写入 `<PG_SCHEMA>.schema_migrations` |
| 控制台 DMC SQL 窗口执行 `packages/database/schema/*.sql`（全新建库）或 `packages/database/migrations/*.sql`（增量） | 无 TCP 连接串或由 AI 操作（当前共享 PG 采用） | 全新建库 SQL 唯一来源为 `packages/database/schema/`，增量迁移唯一来源为 `packages/database/migrations/`；**禁止**使用 MCP `managePgDatabase(action="applyMigration")` 生成迁移，该工具会在根目录新建 `cloudbase/migrations/` 与根 `cloudbase/` 目录；若已生成，须将内容并入对应目录并删除根 `cloudbase/` 目录 |
| `cloudfunctions/auth` 运行时访问 | API Key 经网关调用 `public.auth_dir_*` RPC（迁移 0002/0003） | 不直连数据库；仅 `service_role` 有执行权限 |

---

## 6. 云函数构建与部署（cloudfunctionone CLI）

- 底层命令来自 `cloudfunctionone` 的 `cbf`，消费端通过根 `package.json` 直接引用为 `cloudbase:build` / `cloudbase:verify` / `cloudbase:deploy`，不在本仓建立部署命令。
- 构建产物位于 `.cloudbase/<函数名>/`，根目录同时生成 `.cloudbase/cloudbaserc.json` 与 `.cloudbase/manifest.json`（记录函数来源）；**构建期**由 `prepare-env.mjs` 从框架模板补齐缺失键并自动生成 `CLOUDBASE_MASTER_KEY` / `CLOUDBASE_MASTER_KEY_NEXT`（写入 `.env`）。
- 环境变量不写入 `cloudbaserc.json`，而是以 `process.env["KEY"]="value"` 注入 `.cloudbase/<函数名>/index.js` 头部，再由部署上传；接口字段（超时、内存、运行时、触发路径、`envKeys`）来自各函数 `cloudfunctions/<函数名>/function.config.ts`。
- `auth` 云函数运行时：令牌复核调用网关 `/auth/v1/user/me`；用户资料/权限经 `app.rdb()` 调用 `auth_dir_*` RPC（迁移 0002/0003）；会话、封禁、限流、刷新令牌与票据黑名单使用 `app.database()` 集合 `auth_sessions` / `login_blocks` / `auth_rate_windows` / `auth_refresh_tokens` / `auth_revoked_tickets`（首次自动创建并写入 `_expireAt` TTL）。必填环境变量为 `CLOUDBASE_ENV_ID`、`CLOUDBASE_APIKEY`、`AUTH_SESSION_KEY`、`CSRF_TOKEN_SECRET`；可选调优与刷新开关见第 3 节表格。
- 消费方 Web 函数入口：cloudbaseone 构建器生成的 `server.ts` 直接按构建器所在框架仓的绝对路径引用 `packages/runtime/src/middleware/http/server.ts`，本仓无需保留本地转发文件。
- 部署范围：`pnpm run cloudbase:deploy` 默认只部署消费端函数（`auth`、`options`、`content`、`system`、`auditor`），不触碰框架内建函数；分批上线用 `--only auth,options`（强制上传），需连框架内建函数一起部署时用 `--all`，全量强制重传用 `--force`。传参不要加 `--`（`pnpm run cloudbase:deploy -- --only auth` 会让 `--only` 失效并退化为全量部署）。
- 跳过机制：默认全量部署按 `.cloudbase/manifest.json` 的产物摘要与云端 `ModTime`（与 `node_modules/.cache/cbf-deploy-state.json` 记录比对）判定未变更函数并跳过上传；全部命中时直接返回，不执行自检与路由查询。云端被其他途径改写时 `ModTime` 变化会自动重新上传；需要显式重传时用 `--force` 或 `--only`。
- 部署前产物自检：`pnpm run cloudbase:verify`；自检包含依赖随包携带、配置展开与临时目录加载入口导出等；`cbf deploy` 仅对待上传函数做定向自检。
- `cbf deploy` 需要本机 `tcb login` 登录态；若未登录，先执行 `tcb login`。
- 部署后校验（推荐用 MCP）：`queryFunctions(action="listFunctions")` 确认 `auth` 为 Active；`queryGateway(action="listRoutes")` 确认 `Domain: "*"`、`UpstreamResourceType: "WEB_SCF"`、`UpstreamResourceName: "auth"`、`UpstreamResourceVersion: "$LATEST"`、`EnablePathTransmission: true`、`Path: "/auth"`。

---

## 7. 验收与排查

### 7.1 验收清单

1. `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build` 全部通过。
2. `pnpm run cloudbase:verify` 通过。
3. `auth` 云函数 Active 且 `/auth` 网关路由为 `WEB_SCF` + 通配域名 + 路径透传。
4. 初始化完成后文档库 `cb_options` 已写入站点名、站点描述、时区等默认参数，管理端「系统配置」可见且页面标题使用站点应用名。
5. MCP 查询认证配置：`usernamePassword: true`、`email: true`（启用邮箱时）；`publishableKey` 有值；安全域名包含浏览器实际 origin。
6. 端到端（需先确认测试账号，不要在命令中自行创建生产管理员）：重启 `pnpm dev` 后访问 `/auth/login`，密码 / 邮箱验证码登录成功；Network 中 `/api/auth/cloudbase/login` 返回 `code: 0` 且带 `Set-Cookie`（HttpOnly）；受保护路由不跳回登录页；登出后受保护路由跳回登录页。

### 7.2 常见问题

| 现象 | 原因 / 处理 |
|---|---|
| `cbf build` 在项目根误建 `cloudbase/.env` 或提示环境未配置 | 项目根存在 `cloudbase/` 目录被 CLI 当成项目根；删除该目录（MCP 迁移自动产物）后重试 |
| `cloudbase:init` 退出码 1 并列出缺项 | 按 2.1 第 4 步提示补齐 `.env` / `.env.local` 后重跑；不要绕过校验 |
| `cbf build` 报未展开环境变量 | 对应云函数 `function.config.ts` 的 `envKeys` / `optionalEnvKeys` 在 `.env` 中为空；按提示补齐 |
| `cbf deploy` 失败 / 未登录 | 执行 `tcb login`；确认 `.env` 的 `CLOUDBASE_ENV_ID` 与登录账号下目标环境一致 |
| 登录换票成功但返回未配置 / 验签失败 | 检查 `CLOUDBASE_APIKEY` 是否正确注入、用户 access_token 是否过期，以及网关 `/auth/v1/user/me` 返回的 `sub/user_id` 与请求 uid 是否一致；查看 `[Auth]` 函数日志 |
| 浏览器请求登录接口 CORS | 安全域名未包含当前 origin；用 MCP 添加后等待生效并重启/清缓存 |
| 登录或封禁操作返回 `DB_INVALID_DOC_ID` / 500 | 文档主键须匹配 `^[A-Za-z0-9_-]{1,128}$`；`doc-store.ts` 已对维度与作用域键做规范化，修改主键拼接时需保留该约束 |
| PG 连接失败（本地 `db:*` 脚本） | 仅当环境是独享/可访问 PG 且配置了 `PG_DSN` 时使用；个人版共享 PG 无 TCP 连接串，请通过控制台 DMC SQL 窗口执行 `packages/database/schema/`（全新建库）或 `packages/database/migrations/`（增量）中的 SQL，并让云函数走 RPC |
| MCP `applyMigration` 在根目录生成 `cloudbase/migrations/` | 禁止使用 `applyMigration`；若已生成，将内容并入 `packages/database/schema/`（全新建库）或 `packages/database/migrations/`（增量）后删除根 `cloudbase/` 目录，避免两套目录分叉 |
| lint 报 `.cloudbase/` 下压缩 JS 错误 | 已在 `eslint.config.mjs` 忽略 `.cloudbase/**`；如修改配置需保留该忽略 |

---

## 8. 测试

- `__tests__/cloudbase-init.test.ts`：覆盖 `.env` 解析、模板合并（不覆盖已有值 / 补齐缺失 / 生成随机密钥）、publishable key 仅进入 `.env.local`、缺失键校验与必填清单唯一性、播种地址组装与内部端点请求（含超时与错误归一）。
- `__tests__/db.test.ts`：覆盖 `db.ts` 动作解析与 SQL 文件枚举排序。
- 运行：`pnpm test`（根 Vitest，统一扫描 `__tests__/**/*.test.ts`）。
