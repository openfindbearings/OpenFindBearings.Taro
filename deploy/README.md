# deploy（OpenFindBearings.Taro 部署模板）

本目录是 Taro 前端（H5 静态站 + APK 下载服务）的 K8s 清单模板。部署时请将占位符替换为真实域名。

## 步骤

1. **替换占位符**：
   - `<your-mobile-domain>`：H5 站点域名（deploy.yml Ingress，TLS 由 cert-manager 签发）
   - `<your-bff-domain>`：BFF 域名（apk-server.yml 的 /dl 下载路径 Ingress，与 BFF 共用域名）
   - `<your-bff-service>`：BFF 在集群内的 Service 名（deploy.yml 的 `BFF_SERVICE` 环境变量，容器启动时注入 nginx 模板的 `${BFF_SERVICE}`，用于 `/mobile/`、`/s/` 同源反代）
2. **Secret**：apk-server 的 apk-sync CronJob 复用 `openfindbearings-api-secrets`（数据库连接串，见 API 仓库 deploy/secrets 模板）
3. 镜像：自行构建，或使用公开镜像 `ghcr.io/openfindbearings/openfindbearings-taro`（公开包）

## apply

```
deploy.yml → apk-server.yml
```

> 完整运维清单（真实域名/密钥）在私有运维库，本目录只提供模板，占位符请在部署时替换为真实值。
