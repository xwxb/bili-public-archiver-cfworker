# Bilibili Video Archiver (Cloudflare Workers + D1)

B站的“点赞”和“投币”列表对于普通用户和游客通常有历史展示的限制。例如，使用常规的无限制游客接口（公开空间API），点赞列表最多只能获取前 20 条，而投币列表可能只能获取最近的少数几条。

本项目旨在通过定期自动抓取这些接口，并将数据持久化存储到 Cloudflare D1（SQLite）数据库中，从而**突破官方的前台展示限制，实现点赞和投币历史视频的永久归档**。

## 核心特性
1. **持久化保存**: 将视频元数据（`aid`, `bvid`, 标题, 封面, 作者等）以及完整的 API JSON 响应存入数据库。即使视频在 B站的前台列表中被挤掉，数据库里依然有记录。
2. **失效视频标记**: 当抓取到某个视频变成“已失效”状态时，项目会自动将该条记录标记为 `is_deleted = 1`，但**不会覆盖**原有的视频标题、封面和简介。这样你可以保留失效视频的历史信息。
3. **增量与全量同步策略**:
   - **每日增量同步**: 通过 Cloudflare Workers 的 Cron 触发器，每天自动抓取最新的1~2页数据（Diff 模式），降低请求压力。
   - **手动全量同步**: 支持通过携带 `?full=true` 参数手动触发一次达到接口上限的深度抓取。
4. **无限制游客接口**: 目前使用的皆为最基础的 B 站公开空间接口，部署简单。未来考虑扩展使用带身份验证的更高权限接口来拉取更深度的历史数据。

## 技术栈
- **框架**: [Hono](https://hono.dev/) on Cloudflare Workers
- **数据库**: [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite)
- **环境与包管理**: [Bun](https://bun.sh/)

## 本地开发与测试

建议在部署前先在本地尝试好效果：

### 1. 初始化本地数据库表结构
```bash
bunx wrangler d1 execute bili-db --local --file=schema.sql
```

### 2. 启动本地 Worker
```bash
bunx wrangler dev --local
```

### 3. 同步数据 (Diff/增量模式)
默认只会抓取最新的前几页：
```bash
curl -X POST http://localhost:8787/sync
```

### 4. 同步数据 (Full/全量模式)
如果你是第一次运行，建议跑一次全量同步，拉取接口能提供的最大数量（目前其实没什么用）：
```bash
curl -X POST "http://localhost:8787/sync?full=true"
```

### 5. 查看数据
- 查看已归档的点赞视频：
  ```bash
  curl http://localhost:8787/likes
  ```
- 查看已归档的投币视频：
  ```bash
  curl http://localhost:8787/coins
  ```

## 部署到 Cloudflare

1. **创建远程 D1 数据库**:
   ```bash
   bunx wrangler d1 create bili-db
   ```
2. **更新配置**: 将终端输出的 `database_id` 填入 `wrangler.toml` 的对应位置，并可按需修改 `VMID`。
3. **初始化远程数据库**:
   ```bash
   bunx wrangler d1 execute bili-db --remote --file=schema.sql
   ```
4. **发布**:
   ```bash
   bunx wrangler deploy
   ```

## 待办事项 (TODO)
- 探索并集成可拉取更多历史记录的高级接口。
- 支持私有数据抓取（需配置 Cookies 环境）。
