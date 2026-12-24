# im-gateway（共盈沟通在线服务 · P1 / P2）

> 阶段 1 的在线服务：零第三方依赖、单进程、**SQLite 持久化**（Node ≥ 22.5 内置 `node:sqlite`，WAL 模式），同时可同源托管统一 APP 静态页面。
> P2 追加：**内容安全**（敏感词拦截、拉黑、举报、口令保护的人工审核后台）与**交易闭环**（商家入驻、商品、订单、支付通道）。
> P3 追加：**成员资格**（登录即建档、服务端发放唯一成员编号 `CG-000001…`，实名认证待接入）、**在线议事**（服务端提案 / 讨论 / 一人一票、同一账号只能一票可改票、提案人推进阶段与计票）、**待支付订单 30 分钟超时自动取消并回补库存**、**审核后台登录审计与失败限流**（同 IP 连续 5 次口令错误锁定 10 分钟）。
> 仍**不是**完整生产版：不含实名认证、真实资金托管与分账清算、消息推送和多实例扩展；默认支付通道是不产生真实扣款的 **mock 测试通道**，真实收款须配置持牌支付网关 webhook。公开运营前须完成《共盈沟通技术方案》§4 合规清单（见 `docs/architecture/在线服务部署指南.md` 第 11 节）。

## 运行

```bash
node services/im-gateway/index.js                          # 默认 127.0.0.1:8787，数据写到 services/im-gateway/data/gateway.db
node services/im-gateway/index.js --port 9000 --web apps/commongain   # 同源托管统一 APP：打开 http://127.0.0.1:8787/
npm run start:gateway                                      # 等价于上一行
node services/im-gateway/index.js --db :memory:            # 纯内存（测试/临时）
```

常用参数与环境变量：`--port / PORT`（8787）、`--host / HOST`（127.0.0.1）、`--db / CG_DB_PATH`、`--web / CG_WEB_ROOT`、`CG_CORS_ORIGIN`（默认 `*`）。
短信验证码默认 dev 模式（只打印日志并在响应里带 `devCode`）；设置 `CG_SMS_WEBHOOK_URL`（+ `CG_SMS_WEBHOOK_TOKEN`）后改为 webhook 真实发送，`CG_SMS_DEV_EXPOSE=0` 可关闭 `devCode`。详见 `services/im-gateway/sms.js`。

P2 新增环境变量：

| 变量 | 说明 |
| --- | --- |
| `CG_ADMIN_TOKEN` | 审核后台口令（`/admin.html` 与 `/v1/admin/*` 用 `X-Admin-Token` 或 `Authorization: Bearer` 携带）。未设置则每次启动随机生成并打印在启动日志。**生产必须显式设置强口令。** |
| `CG_SENSITIVE_WORDS` | 逗号分隔的自定义敏感词，追加到内置默认词库（`safety.js`） |
| `CG_SENSITIVE_WORDS_ONLY=1` | 只用 `CG_SENSITIVE_WORDS`，不用内置默认词库 |
| `CG_PAY_PROVIDER` | `mock`（默认，模拟支付测试通道，不扣款）或 `webhook`（对接持牌支付网关） |
| `CG_PAY_WEBHOOK_URL` / `CG_PAY_WEBHOOK_TOKEN` / `CG_PAY_PUBLIC_URL` | webhook 模式下单地址、签名密钥、本服务对外可达地址（用于拼 `notifyUrl`） |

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

**P2 内容安全**（鉴权后；敏感词拦截作用于群公告、消息文本/标题/备注/投票问题、商家入驻、商品、订单备注与收货信息；命中返回 `400 code:"sensitive"`，存在拉黑关系返回 `403 code:"blocked"`，被封禁账号一律 `403 code:"banned"`）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/v1/blocks` | 我的拉黑名单 / 拉黑用户 `{ userId }`（双向都发不了私聊消息） |
| POST | `/v1/blocks/remove` | 解除拉黑 `{ userId }` |
| GET / POST | `/v1/reports` | 我的举报 / 提交举报 `{ targetType: "message"\|"user"\|"product"\|"experience", chatId?, clientMsgId?, targetId?, reason, detail? }`（消息举报自动保存原文快照；待处理满 20 条返回 429） |

**P2 交易闭环**（鉴权后；金额一律为整数“分”）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/v1/merchants` | 已通过审核的商家列表 + 当前支付通道说明 `payment:{ provider, label, mock }` |
| GET / POST | `/v1/merchants/mine`、`/v1/merchants/apply` | 我的入驻申请 / 提交入驻 `{ name, category, contact, description?, license? }`（已有审核中或已通过申请返回 409） |
| GET | `/v1/products`、`/v1/products/mine` | 在售商品（可选 `merchantId`） / 我的商品 |
| POST | `/v1/products`、`/v1/products/update` | 发布商品（需商家已通过审核） / 修改或上下架（仅商家本人） |
| POST | `/v1/orders` | 下单 `{ items:[{ productId, qty }], contact:{ name, phone, address }, note? }`（下单即扣库存，状态 `pending_payment`） |
| GET | `/v1/orders`、`/v1/orders/sold`、`/v1/orders/detail?orderId=` | 我买到的 / 我卖出的 / 订单详情（仅买卖双方） |
| POST | `/v1/orders/cancel`、`/confirm`、`/ship`、`/refund` | 取消（待支付，回补库存）/ 确认收货（已发货→已完成）/ 发货 `+ tracking`（已支付→已发货）/ 退款（已支付或已发货，回补库存） |
| POST | `/v1/orders/pay` | 发起支付（仅买家、待支付）：创建支付单并调用支付通道，返回 `{ payment:{ paymentId, amountCents, provider, mode:"mock"\|"redirect", payUrl?, label }, order }` |
| POST | `/v1/payments/mock/confirm` | **仅 mock 模式**：确认模拟支付 `{ paymentId }`（幂等），订单进入 `paid` |
| POST | `/v1/payments/notify` | **仅 webhook 模式**（无需登录）：持牌网关异步回调，请求体 `{ paymentId, orderId, amountCents, status }`，请求头 `X-Pay-Sign` = `HMAC-SHA256(CG_PAY_WEBHOOK_TOKEN, "paymentId|orderId|amountCents|status")`，校验金额一致后幂等入账 |

**P3 成员资格与在线议事**（鉴权后）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/v1/me` | 返回 `{ user, member }`；`member = { memberNo: "CG-000001", joinedAt, status, realnameVerified: false }`（首次登录自动建档，登录接口同样返回 `member`） |
| GET / POST | `/v1/council/proposals` | 提案列表（含 `myVote`、`commentCount`、`activeParticipants`=当前成员数） / 发起提案 `{ title, category: "product"\|"rule"\|"tech"\|"params", problem, solution, risk, review, metric?, scope?, rollback?, trialDays? }`（敏感词拦截；进入讨论阶段） |
| GET | `/v1/council/proposal?proposalId=` | 提案详情 + 讨论列表 + 成员数 |
| POST | `/v1/council/vote` | 一人一票 `{ proposalId, choice: "for"\|"against"\|"abstain" }`：按账号唯一计票（重复返回 `duplicate`，改票只更新自己），仅表决中可投；`params` 讨论阶段即可表态；`tech` 不进入表决；已截止 409 |
| POST | `/v1/council/comment` | 发表讨论 `{ proposalId, text }`（2-240 字，敏感词拦截） |
| POST | `/v1/council/advance` | 提案人推进阶段 `{ proposalId, action: "start-vote"\|"close" }`；`close` 计票：`rule` 需 2/3 且赞成 ≥ 7，普通需过半且赞成 ≥ 5，参与人数 ≥ 成员数 20%，否则 `opinion` 或 `not_passed`；通过则按 `trialDays` 设置试点到期时间 |

**P3 交易与审核后台加固**：待支付订单超过 30 分钟未支付在查单 / 列表 / 下单前惰性取消（`cancelReason: "timeout"`）并回补库存；`POST /v1/admin/login` 校验口令并写审计 `admin.login`；同一 IP 连续 5 次口令错误（10 分钟窗口）返回 429 `retryAfter`，锁定期间正确口令也拒绝，失败写入审计 `admin.login_fail`。

**审核后台**（公开路由，`X-Admin-Token` 或 `Authorization: Bearer <CG_ADMIN_TOKEN>`，否则 401；所有处置写入审计日志）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/v1/admin/overview` | 概览：待处理举报、待审核商家、订单数、已支付、待发货、GMV（分）、当前敏感词与支付通道 |
| GET / POST | `/v1/admin/reports?status=`、`/v1/admin/reports/resolve` | 举报列表 / 处置 `{ reportId, status:"resolved"\|"dismissed", note?, removeMessage? }`（`removeMessage` 可强制下架被举报的消息，不受 2 分钟撤回窗口限制） |
| GET / POST | `/v1/admin/merchants?status=`、`/v1/admin/merchants/review` | 入驻申请列表 / 审核 `{ merchantId, status:"approved"\|"rejected", reason? }` |
| GET | `/v1/admin/orders?status=` | 全部订单（人工查看） |
| POST | `/v1/admin/users/ban` | 封禁 / 解封 `{ userId, banned, reason? }` |
| GET | `/v1/admin/audit?limit=` | 审计日志 |

静态页：`apps/commongain/admin.html` 是配套的人工审核后台单页（同源托管时访问 `/admin.html`，口令只存 `sessionStorage`）。

CORS：带 `OPTIONS` 预检，来源由 `CG_CORS_ORIGIN` 控制。同源托管（`--web`）时 `/v1/*` 与 `/healthz` 优先匹配接口，其余路径映射到静态文件（拒绝路径穿越）。

## 文件

- `protocol.js`：消息模型与校验（纯函数，前后端可共用口径）
- `store.js`：`MemoryStore` 完整实现（幂等、同步游标、已读游标、订阅、好友、群聊、短信码）
- `sqlite-store.js`：`SqliteStore`，与 `MemoryStore` 同一套接口，落盘到 `CG_DB_PATH`（Node ≥ 22.5 可用，否则回退内存）
- `sms.js`：短信发送适配层（dev 日志 / webhook）
- `safety.js`：敏感词库与文本检查（默认词库 + `CG_SENSITIVE_WORDS` 追加）
- `payments.js`：支付通道适配（mock 测试通道 / 持牌网关 webhook，下单 + 回调验签）
- `domain.js`：P2 业务域方法（拉黑、封禁、举报、审计、商家、商品、订单、支付单、概览），挂在两种 Store 原型上，数据存 `docs(kind,id,body)` 通用文档表
- `index.js`：HTTP 服务、全部 P1 + P2 路由、`/v1/admin/*`、`/v1/payments/notify`、SSE、CORS、静态托管与命令行入口
- `Dockerfile`、`deploy/common-gain.service`：镜像与 systemd 单元
- 完整架构、协议、合规清单与阶段计划见 `docs/architecture/共盈沟通技术方案.md`

## 测试

```bash
node tests/im-gateway.test.js        # 兼容旧骨架的 15 项
node tests/im-gateway-p1.test.js     # P1：短信登录/好友/群聊/接龙投票/撤回/SSE/SQLite 重启持久化/静态托管
node tests/online-client.test.js     # cloud.js 客户端对接真实网关
node tests/unified-online.test.js    # 统一 APP 双用户在线联调（自动上线、缓存、SSE、投票、退出）
node tests/safety-commerce.test.js   # P2 后端：敏感词/拉黑/举报/审核后台/商家入驻/商品/订单/支付（mock 与 webhook 验签）
node tests/unified-market.test.js    # 统一 APP 阶段 2 联调：集市下单→支付→发货→收货、举报/拉黑/敏感词拦截、离线诚实提示
node tests/p3-membership-council.test.js # P3 后端：成员资格、在线议事一人一票、订单超时取消、审核后台限流
node tests/unified-council.test.js   # 统一 APP 阶段 3 联调：成员编号、在线提案/讨论/投票/改票、退出恢复本地
```