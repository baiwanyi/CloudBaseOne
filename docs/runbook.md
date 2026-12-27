# 商户平台运维 Runbook

> 所属方案：[微边商户运营平台开发方案](development-plan-merchant-platform.md)。面向部署、定时调度、终端外设、故障排查与灾备演练的标准操作步骤。

## 1. 环境与部署

- 环境 ID 以项目根 `.env` 的 `CLOUDBASE_ENV_ID` 为准；`.env` 不入库，模板见 `.env.example`。
- 云函数构建与校验：`pnpm run cloudbase:build && pnpm run cloudbase:verify`；按修改函数分批部署 `pnpm exec cbf deploy --only <函数名>`。
- 新增 HTTP 函数首次部署若出现路由补建失败，再执行一次同名部署完成路由校正；用网关路由表确认 `Domain="*"`、`UpstreamResourceType=WEB_SCF`、`EnablePathTransmission=true`。
- 后台静态托管：`pnpm run build` 后部署 `dist`；官网预渲染 `node apps/src/pages/Sites/website/scripts/prerender.mjs` 后部署 `apps/src/pages/Sites/website/dist` 至 `website`；外向屏经主应用站点 `/ws/<storeId>` 访问，不再单独上传静态托管。
- 官网内容同步：设置 `WEBIAN_CONTENT_API_BASE=https://<env>.service.tcloudbase.com` 后执行官网构建，构建期从 `/content/public/*` 拉取非空栏目、套餐与帮助文章覆盖展示基线，请求超时 5 秒且失败即终止构建；`PRERENDER_PATHS` 可指定增量重建路径，部署后由部署侧刷新 CDN。未配置该变量时使用静态展示基线。
- 数据库迁移与 `packages/database/schema/*.sql` 必须逐字同步，执行后登记 `cbos.schema_migrations(version, applied_at)`。

## 2. 定时调度

当前 CBF 环境不支持 timer 触发器，且 PG 环境无 `pg_cron` 安装权限。每日任务由外部调度服务按 UTC 01:00 调用：

```bash
curl -X POST https://<env>.service.tcloudbase.com/jobs/internal/run \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $JOBS_INTERNAL_KEY" \
  -d '{}'
```

任务依次执行日聚合、7 日移动均值预估、积分过期、券过期与离线补录扫描；单项失败以 info 级输出摘要并继续执行，日志可在 CLS 中按 `[Jobs]` 检索。外部调度需配置超时 ≥ 15 秒、指数退避重试与失败告警。

## 3. 打印与外向屏

- 终端打印任务由支付回调或管理端生成，按 `(tenant_id, order_id, print_type)` 幂等；小程序端经 `/terminal/business/print/pending|report` 拉取与回执，不保存内部密钥。
- TCP 9100 小票按 `deviceKey=host:port` 连接；BLE 杯贴按 20 字节分包串行写入，失败必须回报 `success=false` 以保留待打重试。
- 外向屏 CloudRun 服务 `cloudruns/display-ws` 由 `cbf build`/`verify`/`deploy` 统一构建部署（产物 `.cloudbase/cloudruns/display-ws/`），监听 `PORT`，需配置 `DISPLAY_ANON_TOKENS` 与 `DISPLAY_INTERNAL_KEY`；H5 访问路径 `/ws/<storeId>?tenantId=<tenantId>&token=<匿名令牌>&wsHost=<CloudRun 主机>`，重连携带 `version` 补状态。推送消息仅含三态白名单字段，禁止 openid/手机号。

## 4. 故障排查

1. **接口 401/403**：核对 CloudBase Auth Bearer 与权限码矩阵；内部端点核对 `*_INTERNAL_KEY` 是否配置且长度 ≥ 32，来源 IP 是否在 `*_ALLOWED_CIDRS`。
2. **路由 404**：先查网关路由表与 `EnablePathTransmission`，再查函数类型是否为 `HTTP`（Event 类型需重建为 HTTP 函数）。
3. **持续降级/兜底**：先验证降级分支触发条件与异常来源，再怀疑外部依赖；所有异常摘要以 info 级输出，便于 CLS 采集。
4. **数据库主键被拒**：按作用域生成文档主键时先规范化字符集（字母、数字、下划线、连字符），不得拼接冒号。
5. **打印任务积压**：查 `cbos.print_task` 状态与 `retry_count`、`cbos.print_task_record` 设备结果；补打写独立审计记录，不覆盖原任务幂等键。

## 5. 安全自检

- 权限码矩阵与 `packages/contracts/permission.ts` 一致；所有租户表启用 `ENABLE + FORCE ROW LEVEL SECURITY` 与 `tenant_isolation`。
- PG 函数 `SECURITY DEFINER`、固定 `search_path`、`REVOKE PUBLIC` 仅授 `service_role`；无 SQL 拼接。
- 日志与响应脱敏手机号、Token、API Key；生产错误堆栈不返回前端；敏感词 BLOCK 与回调 5 分钟防重放生效。

## 6. 灾备演练与快照恢复（P1）

1. 通过 `system` 管理端点创建加密数据快照（`OPS_SNAPSHOT_KEY`），确认 `snapshots/{tenantId}/*.json.enc` 已上传 `cms` 桶且状态 `READY`。
2. 恢复须在维护窗口执行，需 `OPS_SNAPSHOT_KEY` 与 `OPS_RESTORE_TOKEN` 同时配置，并携带 `snapshot:manage` 会话、显式 `confirmation: "RESTORE"` 与 `confirmToken` 双重确认：

```bash
curl -X POST https://<env>.service.tcloudbase.com/system/snapshots/<id>/restore \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $SESSION_TOKEN" \
  -d '{"confirmation":"RESTORE","confirmToken":"'"$OPS_RESTORE_TOKEN"'","allowedTables":["system_config","orders"]}'
```

3. RPC 仅允许导出白名单表，按快照行 `id` 冲突更新且强制租户一致；值为 `"***"` 的掩码字段跳过不写回，避免覆盖真实敏感数据。恢复结果与失败原因写入 `cbos.snapshot_restore` 审计表。
4. 演练需在隔离环境执行，恢复后运行对账（`credit_reconcile`、支付对账、外卖对账 `takeout_reconcile`）并记录耗时、差异条目与回滚步骤。

## 7. 性能基线

目标：API P95 ≤ 500ms、首屏 ≤ 2s、回调 ≤ 1s。压测需在真实支付与终端联调环境执行并留存报告；当前尚未完成 M4 性能压测与真机硬件测试。
