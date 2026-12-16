# 文档索引

## 当前实现

| 文档 | 说明 |
|---|---|
| [apps 框架底座说明](./apps-framework.md) | 目录职责、启动链路、注册契约、CloudBase 配置、请求与扩展方式 |
| [scripts 命令说明](../scripts/README.md) | `cloudbase:init`、`db:create/sync`、`cloudbase:build/verify/deploy` 操作、环境变量与排查 |

## 工程方案

| 文档 | 说明 |
|---|---|
| [项目总体方案](../README.md) | 项目定位、架构、包规划、安全边界与实施路线图 |
| [项目结构方案](./project-structure.md) | core / extensions / content 分层目标与注册契约设计 |
| [构建与运行方案](./build-and-run.md) | Vite 归属、站点调试、别名与 SSG 规划 |
| [Options 系统配置模块落地方案](./options-module.md) | 文档数据库存储、预设契约、加密缓存、端点交互与分阶段实施 |
| [Options 模块安全自检表](./options-security-checklist.md) | 敏感数据、租户隔离、输入校验与鉴权边界的逐项核对 |
| [Auth 认证登录模块落地方案](./auth-module.md) | 登录登出与会话刷新流程、接口数据结构、验签前置、异常安全场景与分阶段实施 |
| [Auth 模块安全自检表](./auth-security-checklist.md) | 凭据令牌保护、会话 CSRF、限流封禁、鉴权边界与未实施项逐项核对 |

总体方案描述目标架构；已落地的代码以《apps 框架底座说明》为准。两者差异在对应文档顶部标注。
