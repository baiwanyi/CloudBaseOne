# CloudbaseOne 业务项目

本目录由 `cloudbaseone-cli` 初始化：`cloudbaseone/` 存放从基座仓库同步的基座代码（`apps/`、`cloudfunctions/`、`scripts/`、`public/`、`packages/`、`templates/`），根目录存放业务代码（`cloudfunctions/`、`cloudruns/`、`modules/`、`miniprogram/`）与项目配置。

## 常用命令

```bash
pnpm install
pnpm run dev              # 启动前端开发服务器
pnpm run cloudbase:init   # 补齐 .env、建表、部署云函数并播种默认配置
pnpm run cloudbase:build  # 构建基座与业务云函数
pnpm run cloudbase:verify # 校验构建产物
pnpm run base:sync        # 从基座仓库同步最新基座到 cloudbaseone/
pnpm run base:status      # 查看基座版本与同步状态
```

## 目录边界

- `cloudbaseone/`：基座同步区，由 CLI 维护，不要手改；本地需要改动基座时请到基座仓开发并发布新版本。
- `cloudfunctions/`：业务云函数；`cloudruns/`：业务云托管服务；`modules/`：业务模块；`miniprogram/`：小程序端工程。
- 根配置文件（`package.json`、`pnpm-workspace.yaml`、`tsconfig*.json`、`eslint.config.mjs`、`vitest.config.ts`、`.env.example`、`cloudbaseone.config.ts`）由初始化模板生成，属业务项目维护，基座更新时由 `base:sync` 报告差异而非覆盖。
