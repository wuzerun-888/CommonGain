# im-gateway（共盈沟通最小后端骨架）

> P1 起点的协议联调服务：零第三方依赖、Node ≥ 18、内存存储（重启即清空）。
> **不是生产实现**：不含实名、内容审核、持久化、推送与多端能力，公开使用前必须完成《共盈沟通技术方案》§4 合规清单。

## 运行

```bash
node services/im-gateway/index.js            # 默认 127.0.0.1:8787
node services/im-gateway/index.js --port 9000
node tests/im-gateway.test.js                # 15 项自测
```

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/healthz` | 健康检查，返回协议版本 |
| POST | `/v1/auth/device` | 匿名设备登录（内测用）：`{ deviceId?, name? }` → `{ token, user }` |
| GET | `/v1/chats` | 会话列表 |
| GET | `/v1/chat/sync?chatId=&since=` | 增量拉取 `seq > since` 的消息 |
| POST | `/v1/chat/messages` | 发送消息，`clientMsgId` 幂等；类型 `text / image / chain / poll` |
| POST | `/v1/chat/read` | 更新已读游标 `{ chatId, upToSeq }` |
| GET | `/v1/chat/stream?chatId=&token=` | SSE 实时事件流（`ready` / `message`，15s 心跳） |

鉴权：除 `/healthz` 与 `/v1/auth/device` 外需 `Authorization: Bearer <token>`（SSE 可用 `?token=`）。

## 文件

- `protocol.js`：消息模型与校验（纯函数，前后端可共用口径）
- `store.js`：内存存储（幂等、同步游标、已读游标、订阅）
- `index.js`：HTTP 服务与 SSE
- 完整架构、协议、合规清单与阶段计划见 `docs/architecture/共盈沟通技术方案.md`
