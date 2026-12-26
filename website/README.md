# 官网与租户展示单页

独立 root 的静态站点，包含首页、产品、定价、帮助、联系五页及租户展示单页与帮助文章详情。

## 构建与预渲染

```bash
pnpm --filter @cloudbaseone/website build
```

构建期按 `PRERENDER_PATHS`（默认 `/`、`/product`、`/pricing`、`/help`、`/contact`、`/tenant/demo`、`/help/getting-started`）通过 React Router data mode 的 `createStaticHandler` / `createStaticRouter` / `renderToString` 生成静态 HTML，输出到 `website/dist`。

联系表单提交由内容云函数 `/content/public/contact/submit` 处理，服务端执行敏感词检测与 IP/手机号分级限流。
