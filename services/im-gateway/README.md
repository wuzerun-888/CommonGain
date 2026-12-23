# im-gateway（共盈沟通在线服务 · P1）

> 阶段 1 的在线服务：零第三方依赖、单进程、**SQLite 持久化**（Node ≥ 22.5 内置 `node:sqlite`，WAL 模式），同时可同源托管统一 APP 静态页面。
> 仍**不是**完整生产版：不含实名认证、内容审核后台、消息推送、交易支付和多实例扩展；公开运营前须完成《共盈沟通技术方案》§4 合规清单（见 `docs/architecture/在线服务部署指南.md` 第 11 节）。

## 运行

```bash
node services/im-gateway/index.js                          # 默认 127.0.0.1:8787，数据写到 services/im-gateway/data/gateway.db
node services/im-gateway/index.js --port 9000 --web apps/commongain   # 同源托管统一 APP：打开 http://127.0.0.1:8787/
npm run start:gateway                                      # 等价于上一行
node services/im-gateway/index.js --db :memory:            # 纯内存（测试/临时）
```

常用参数与环境变量：`--port / PORT`（8787）、`--host / HOST`（127.0.0.1）、`--db / CG_DB_PATH`、`--web / CG_WEB_ROOT`、`CG_CORS_ORIGIN`（默认 `*`）。
短信验证码默认 dev 模式（只打印日志并在响应里带 `devCode`）；设置 `CG_SMS_WEBHOOK_URL`（+ `CG_SMS_WEBHOOK_TOKEN`）后改为 webhook 真实发送，`CG_SMS_DEV_EXPOSE=0` 可关闭 `devCode`。详见 `services/im-gateway/sms.js`。

部署（systemd / Docker / Caddy HTTPS + SSE）见 [`docs/architecture/在线服务部署指南.md`](../../docs/architecture/在线服务部署指南.md)。

## 接口

除 `/healthz` 与两个登录接口外均需 `Authorization: Bearer <token>`（SSE 可用 `?token=`）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/healthz` | 健康检查：`{ ok, protocol, storage: "sqlite" \| "memory" }` |
| POST | `/v1/auth/device` | 设备匿名登录（内测/离线过渡）：`{ deviceId?, name? }` → `{ token, user }` |
| POST | `/v1/auth/sms/code` | 发送手机验证码 `{ phone }`；60 秒限流（429 + `retryAfter`），5 分钟有效，6 位数字 |
| POST | `/v1/auth/sms/login` | 验证码登录 `{ phone, code, name? }`；连错 5 次作废，同一手机号同一账号 |
| GET / POST | `/v1/me` | 读取 / 修改我的资料（`{ name }`） |
| GET / POST | `/v1/friends` | 好友列表 / 加好友 `{ userId }`（幂等） |
| GET | `/v1/users/search?q=` | 按昵称/ID 搜索用户（加好友用） |
| GET / POST | `/v1/chats` | 我的会话列表 / 新建会话：`{ type: "direct", peerId }`（需是好友）或 `{ type: "group", name, members: [] }` |
| POST | `/v1/chats/notice` | 设置群公告 `{ chatId, notice }`（仅成员） |
| GET | `/v1/chat/sync?chatId=&since=` | 增量拉取 `seq > since` 的消息 + 会话元信息（`reads` / `lastSeq` / `members`） |
| POST | `/v1/chat/messages` | 发送消息，`clientMsgId` 幂等；类型 `text / image / chain / poll` |
| POST | `/v1/chat/update` | 修改可协作消息：`{ chatId, clientMsgId, action: "chain-join" \| "poll-vote", ... }`（重复/非法选项 409） |
| POST | `/v1/chat/recall` | 撤回自己的消息 `{ chatId, clientMsgId }`（2 分钟内，仅本人） |
| POST | `/v1/chat/read` | 更新已读游标 `{ chatId, upToSeq }` |
| GET | `/v1/chat/stream?chatId=&token=` | SSE 实时事件流：`ready` / `message` / `message_update` / `message_recalled` / `chat_update`，15s 心跳 |

CORS：带 `OPTIONS` 预检，来源由 `CG_CORS_ORIGIN` 控制。同源托管（`--web`）时 `/v1/*` 与 `/healthz` 优先匹配接口，其余路径映射到静态文件（拒绝路径穿越）。

## 文件

- `protocol.js`：消息模型与校验（纯函数，前后端可共用口径）
- `store.js`：`MemoryStore` 完整实现（幂等、同步游标、已读游标、订阅、好友、群聊、短信码）
- `sqlite-store.js`：`SqliteStore`，与 `MemoryStore` 同一套接口，落盘到 `CG_DB_PATH`（Node ≥ 22.5 可用，否则回退内存）
- `sms.js`：短信发送适配层（dev 日志 / webhook）
- `index.js`：HTTP 服务、全部 P1 路由、SSE、CORS、静态托管与命令行入口
- `Dockerfile`、`deploy/common-gain.service`：镜像与 systemd 单元
- 完整架构、协议、合规清单与阶段计划见 `docs/architecture/共盈沟通技术方案.md`

## 测试

```bash
node tests/im-gateway.test.js        # 兼容旧骨架的 15 项
node tests/im-gateway-p1.test.js     # P1：短信登录/好友/群聊/接龙投票/撤回/SSE/SQLite 重启持久化/静态托管
node tests/online-client.test.js     # cloud.js 客户端对接真实网关
node tests/unified-online.test.js    # 统一 APP 双用户在线联调（自动上线、缓存、SSE、投票、退出）
```