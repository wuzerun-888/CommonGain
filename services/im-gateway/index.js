#!/usr/bin/env node
/* 共盈沟通 · im-gateway（P1：持久化 + 账号 + 好友/群聊 + 实时同步，零第三方依赖）
 *
 * 能力：
 *  - 账号：设备匿名登录 / 手机号验证码登录（短信发送可插拔，见 sms.js）
 *  - 好友：搜索用户、互加好友、好友列表
 *  - 会话：单聊（须为好友）、群聊（创建者 + 成员）、群公告
 *  - 消息：文本 / 图片 / 接龙 / 投票（幂等），接龙报名、投票改票、2 分钟内撤回、增量同步、已读游标
 *  - 实时：SSE（ready / message / message_update / message_recalled / chat_update），15s 心跳
 *  - 托管：设置 webRoot 后同源托管统一 APP 静态文件（单进程即可部署）
 *
 * 默认存储：SQLite（node:sqlite，Node ≥ 22.5，落盘到 data/gateway.db）；老版本 Node 回退到内存存储。
 * 内容安全（P2）：敏感词拦截、拉黑、举报、审核后台（/v1/admin/* + /admin.html，X-Admin-Token）、封禁账号
 * 交易闭环（P2）：商家入驻（人工审核）、商品、订单（下单占库存 / 取消 / 发货 / 收货 / 退款）、支付适配层（mock 测试通道 / webhook 持牌网关）
 * 仍不含：实名认证、推送、多端登录管理、HTTPS 终止（由反向代理负责）、资金托管与分账清算（由持牌支付网关完成）。
 * 用法：node services/im-gateway/index.js [--port 8787] [--host 127.0.0.1] [--db data/gateway.db] [--web ../apps/commongain]
 *      或环境变量：PORT / HOST / CG_DB_PATH / CG_WEB_ROOT / CG_CORS_ORIGIN / CG_SMS_WEBHOOK_URL
 */
'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');
var url = require('url');
var crypto = require('crypto');
var protocol = require('./protocol');
var MemoryStore = require('./store').MemoryStore;
var smsLib = require('./sms');
var safety = require('./safety');
var payments = require('./payments');

var MAX_BODY = 2 * 1024 * 1024;
var SMS_TTL_MS = 5 * 60 * 1000;
var SMS_RESEND_MS = 60 * 1000;
var SMS_MAX_ATTEMPTS = 5;
var ADMIN_MAX_FAILS = 5; /* 同一 IP 连续口令错误上限 */
var ADMIN_LOCK_WINDOW_MS = 10 * 60 * 1000; /* 锁定时长：10 分钟 */
var PHONE_RE = /^1[3-9]\d{9}$/;
var MERCHANT_CATEGORIES = ['小店零售', '餐饮生鲜', '手作文创', '生活服务', '其他'];
var REPORT_TYPES = ['message', 'user', 'product', 'experience'];

function publicMerchant(m) {
  if (!m) return null;
  return { merchantId: m.merchantId, name: m.name, category: m.category, description: m.description || '', status: m.status, createdAt: m.createdAt };
}

function publicProduct(p) {
  if (!p) return null;
  return {
    productId: p.productId, merchantId: p.merchantId, merchantName: p.merchantName, name: p.name,
    description: p.description || '', category: p.category || '其他', priceCents: p.priceCents, stock: p.stock,
    unit: p.unit || '件', status: p.status, createdAt: p.createdAt, updatedAt: p.updatedAt
  };
}

function str(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }
function intIn(v, min, max) {
  var n = Number(v);
  return (Number.isInteger(n) && n >= min && n <= max) ? n : null;
}
function orderError(res, r, headers) {
  var st = r.error === 'order not found' ? 404 : (r.error === 'forbidden' ? 403 : 409);
  return sendJson(res, st, { error: r.error }, headers);
}

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function corsHeaders(options) {
  var origin = options && options.corsOrigin != null ? options.corsOrigin : (process.env.CG_CORS_ORIGIN || '*');
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Admin-Token, X-Pay-Sign',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '600'
  };
}

function sendJson(res, status, obj, extraHeaders) {
  var headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, extraHeaders || {});
  var body = JSON.stringify(obj);
  res.writeHead(status, headers);
  res.end(body);
}

function readBody(req, cb) {
  var chunks = [];
  var size = 0;
  var aborted = false;
  req.on('data', function (c) {
    size += c.length;
    if (size > MAX_BODY) {
      aborted = true;
      if (req.res && !req.res.headersSent) sendJson(req.res, 413, { error: 'body too large' }, req.res._cgCors || {});
      req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on('end', function () {
    if (aborted) return;
    if (!chunks.length) return cb(null, {});
    try { cb(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
    catch (e) { cb({ error: 'invalid json' }); }
  });
  req.on('error', function () { /* 客户端断开 */ });
}

function authOf(store, req, parsedUrl) {
  var h = req.headers.authorization || '';
  var token = h.indexOf('Bearer ') === 0 ? h.slice(7).trim() : (parsedUrl.query.token || '');
  if (!protocol.validateToken(token)) return null;
  var user = store.userByToken(token);
  if (!user) return null;
  return { token: token, user: user };
}

function presentChat(store, chat, userId) {
  var reads = {};
  var names = {};
  var members = Array.from(chat.members || []);
  members.forEach(function (m) {
    reads[m] = store.getRead(m, chat.chatId);
    var u = store.getUser(m);
    names[m] = u ? u.name : m;
  });
  return {
    chatId: chat.chatId, type: chat.type, name: chat.name, peerId: chat.peerId, notice: chat.notice,
    members: members, memberNames: names, reads: reads, lastSeq: store.lastSeqOf(chat.chatId),
    createdAt: chat.createdAt, updatedAt: chat.updatedAt
  };
}

function serveStatic(req, res, pathname, webRoot, headers) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'method not allowed' }, headers);
  var rel = decodeURIComponent(pathname.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  var root = path.resolve(webRoot);
  var file = path.resolve(root, '.' + rel);
  if (file !== root && file.indexOf(root + path.sep) !== 0) return sendJson(res, 403, { error: 'forbidden' }, headers);
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) return sendJson(res, 404, { error: 'not found' }, headers);
    var ext = path.extname(file).toLowerCase();
    var h = Object.assign({ 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' }, headers);
    res.writeHead(200, h);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', function () { res.end(); }).pipe(res);
  });
}

function createServer(store, options) {
  options = options || {};
  store = store || new MemoryStore();
  var sender = options.smsSender || smsLib.createSmsSender({ url: options.smsWebhookUrl, token: options.smsWebhookToken, quiet: options.smsQuiet });
  var exposeDev = options.devExposeCode != null ? options.devExposeCode : (sender.dev && process.env.CG_SMS_DEV_EXPOSE !== '0');
  var baseHeaders = corsHeaders(options);
  var adminToken = options.adminToken || process.env.CG_ADMIN_TOKEN || crypto.randomBytes(12).toString('hex');
  var adminFails = new Map();
  var payProvider = options.paymentProvider || payments.createProvider({
    provider: options.payProvider, webhookUrl: options.payWebhookUrl, webhookToken: options.payWebhookToken, publicUrl: options.payPublicUrl
  });

  var server = http.createServer(function (req, res) {
    req.res = res;
    var parsed = url.parse(req.url, true);
    var pathname = parsed.pathname;
    res._cgCors = baseHeaders;

    /* 预检 */
    if (req.method === 'OPTIONS') {
      res.writeHead(204, baseHeaders);
      return res.end();
    }

    if (req.method === 'GET' && pathname === '/healthz') {
      return sendJson(res, 200, { ok: true, protocol: protocol.PROTOCOL_VERSION, storage: store.kind || 'memory', time: Date.now() }, baseHeaders);
    }

    /* ---------- 开放鉴权接口 ---------- */

    if (req.method === 'POST' && pathname === '/v1/auth/device') {
      return readBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
        var result = store.authDevice(body.deviceId, body.name);
        var member = store.ensureMember(result.user);
        return sendJson(res, 200, { protocol: protocol.PROTOCOL_VERSION, token: result.token, user: result.user, member: member }, baseHeaders);
      });
    }

    if (req.method === 'POST' && pathname === '/v1/auth/sms/code') {
      return readBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
        var phone = String(body.phone || '').trim();
        if (!PHONE_RE.test(phone)) return sendJson(res, 400, { error: '请输入正确的 11 位手机号' }, baseHeaders);
        var now = Date.now();
        var prev = store.getSmsCode(phone);
        if (prev && now - prev.sentAt < SMS_RESEND_MS) {
          return sendJson(res, 429, { error: '发送过于频繁，请稍后再试', retryAfter: Math.ceil((SMS_RESEND_MS - (now - prev.sentAt)) / 1000) }, baseHeaders);
        }
        var code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        store.saveSmsCode(phone, smsLib.hashCode(phone, code), now + SMS_TTL_MS, now);
        sender.send(phone, code).then(function () {
          var out = { ok: true, ttl: Math.floor(SMS_TTL_MS / 1000) };
          if (exposeDev) out.devCode = code;
          sendJson(res, 200, out, baseHeaders);
        }, function () {
          store.clearSmsCode(phone);
          sendJson(res, 502, { error: '短信发送失败，请稍后再试' }, baseHeaders);
        });
      });
    }

    if (req.method === 'POST' && pathname === '/v1/auth/sms/login') {
      return readBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
        var phone = String(body.phone || '').trim();
        var code = String(body.code || '').trim();
        if (!PHONE_RE.test(phone)) return sendJson(res, 400, { error: '请输入正确的 11 位手机号' }, baseHeaders);
        if (!/^\d{6}$/.test(code)) return sendJson(res, 400, { error: '请输入 6 位验证码' }, baseHeaders);
        var rec = store.getSmsCode(phone);
        var now = Date.now();
        if (!rec || rec.expiresAt < now) return sendJson(res, 400, { error: '验证码已过期，请重新获取' }, baseHeaders);
        if (rec.attempts >= SMS_MAX_ATTEMPTS) {
          store.clearSmsCode(phone);
          return sendJson(res, 429, { error: '尝试次数过多，请重新获取验证码' }, baseHeaders);
        }
        if (rec.codeHash !== smsLib.hashCode(phone, code)) {
          store.bumpSmsAttempt(phone);
          return sendJson(res, 400, { error: '验证码不正确' }, baseHeaders);
        }
        store.clearSmsCode(phone);
        var result = store.authPhone(phone, typeof body.name === 'string' ? body.name.trim() : '');
        var member = store.ensureMember(result.user);
        return sendJson(res, 200, { protocol: protocol.PROTOCOL_VERSION, token: result.token, user: result.user, member: member }, baseHeaders);
      });
    }

    /* ---------- SSE 实时流 ---------- */

    if (pathname === '/v1/chat/stream' && req.method === 'GET') {
      var a0 = authOf(store, req, parsed);
      if (!a0) return sendJson(res, 401, { error: 'unauthorized' }, baseHeaders);
      res.writeHead(200, Object.assign({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      }, baseHeaders));
      res.write('event: ready\ndata: ' + JSON.stringify({ seq: store.seq }) + '\n\n');
      var chatFilter = parsed.query.chatId || null;
      var uid = a0.user.userId;
      var unsub = store.subscribe(function (ev) {
        if (chatFilter && ev.chatId !== chatFilter) return;
        if (ev.event === 'chat_update') {
          if (ev.members && ev.members.indexOf(uid) < 0) return;
        } else if (!store.isMember(ev.chatId, uid)) {
          return;
        }
        res.write('event: ' + (ev.event === 'message' ? 'message' : ev.event) + '\ndata: ' + JSON.stringify(ev) + '\n\n');
      });
      var beat = setInterval(function () { res.write(': ping\n\n'); }, 15000);
      if (beat.unref) beat.unref();
      req.on('close', function () { clearInterval(beat); unsub(); });
      return;
    }

    /* ---------- 支付回调（持牌支付网关 → 服务端；仅 webhook 通道启用） ---------- */

    if (req.method === 'POST' && pathname === '/v1/payments/notify') {
      return readBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
        if (payProvider.name !== 'webhook') return sendJson(res, 404, { error: '未配置支付回调通道' }, baseHeaders);
        var v = payProvider.verifyNotify(body, req.headers['x-pay-sign'] || body.sign || '');
        if (!v.ok) return sendJson(res, 401, { error: v.error || '签名校验失败' }, baseHeaders);
        var payment = store.getPayment(str(body.paymentId, 64));
        if (!payment) return sendJson(res, 404, { error: 'payment not found' }, baseHeaders);
        var order = store.getOrder(payment.orderId);
        if (!order) return sendJson(res, 404, { error: 'order not found' }, baseHeaders);
        if (Number(body.amountCents) !== order.totalCents) return sendJson(res, 400, { error: '金额不一致' }, baseHeaders);
        store.markPaymentPaid(payment.paymentId, v.transactionId);
        var paid = store.markOrderPaid(order.orderId, { paymentId: payment.paymentId, provider: payment.provider, transactionId: v.transactionId });
        return sendJson(res, 200, { ok: true, order: paid.order || store.getOrder(order.orderId) }, baseHeaders);
      });
    }

    /* ---------- 审核后台（人工查看与处置；请求头 X-Admin-Token） ---------- */

    if (pathname.indexOf('/v1/admin/') === 0) {
      var ipKey = (req.socket && req.socket.remoteAddress) || 'unknown';
      var nowAdm = Date.now();
      var failRec = adminFails.get(ipKey);
      if (failRec && nowAdm - failRec.firstAt > ADMIN_LOCK_WINDOW_MS) { adminFails.delete(ipKey); failRec = null; }
      if (failRec && failRec.count >= ADMIN_MAX_FAILS) {
        return sendJson(res, 429, { error: '口令尝试次数过多，请稍后再试', retryAfter: Math.ceil((ADMIN_LOCK_WINDOW_MS - (nowAdm - failRec.firstAt)) / 1000) }, baseHeaders);
      }
      var givenToken = req.headers['x-admin-token'] || ((req.headers.authorization || '').indexOf('Bearer ') === 0 ? req.headers.authorization.slice(7).trim() : '');
      if (!givenToken || givenToken !== adminToken) {
        if (!failRec) failRec = { count: 0, firstAt: nowAdm };
        failRec.count += 1;
        adminFails.set(ipKey, failRec);
        try { store.addAudit({ action: 'admin.login_fail', targetId: ipKey, detail: '第 ' + failRec.count + ' 次口令错误' }); } catch (e) { /* 忽略 */ }
        return sendJson(res, 401, { error: '需要管理员口令（X-Admin-Token）' }, baseHeaders);
      }
      adminFails.delete(ipKey);

      if (req.method === 'POST' && pathname === '/v1/admin/login') {
        var loginRec = store.addAudit({ action: 'admin.login', targetId: ipKey, detail: str(req.headers['user-agent'] || '', 80) });
        return sendJson(res, 200, { ok: true, at: loginRec.at }, baseHeaders);
      }

      if (req.method === 'GET' && pathname === '/v1/admin/overview') {
        return sendJson(res, 200, Object.assign({ sensitiveWords: safety.words(), payProvider: payProvider.name }, store.adminOverview()), baseHeaders);
      }
      if (req.method === 'GET' && pathname === '/v1/admin/reports') {
        return sendJson(res, 200, { reports: store.listReports(parsed.query.status || '') }, baseHeaders);
      }
      if (req.method === 'POST' && pathname === '/v1/admin/reports/resolve') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var rep = store.getReport(str(body.reportId, 64));
          if (!rep) return sendJson(res, 404, { error: 'report not found' }, baseHeaders);
          var removed = false;
          if (body.removeMessage && rep.targetType === 'message' && rep.snapshot && rep.snapshot.chatId) {
            removed = !!store.adminRemoveMessage(rep.snapshot.chatId, rep.snapshot.clientMsgId);
          }
          var r = store.resolveReport(rep.reportId, body.status === 'dismissed' ? 'dismissed' : 'resolved', body.note, 'admin');
          store.addAudit({ action: 'report.resolve', targetId: rep.reportId, detail: r.report.status + (removed ? ' · 已下架消息' : '') + (body.note ? ' · ' + str(body.note, 80) : '') });
          return sendJson(res, 200, { report: r.report, messageRemoved: removed }, baseHeaders);
        });
      }
      if (req.method === 'GET' && pathname === '/v1/admin/merchants') {
        return sendJson(res, 200, { merchants: store.listMerchants(parsed.query.status || '') }, baseHeaders);
      }
      if (req.method === 'POST' && pathname === '/v1/admin/merchants/review') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          if (body.status !== 'approved' && body.status !== 'rejected') return sendJson(res, 400, { error: 'status 只能为 approved 或 rejected' }, baseHeaders);
          var r = store.reviewMerchant(str(body.merchantId, 64), body.status, body.reason);
          if (r.error) return sendJson(res, 404, { error: r.error }, baseHeaders);
          store.addAudit({ action: 'merchant.' + body.status, targetId: r.merchant.merchantId, detail: r.merchant.name + (body.reason ? ' · ' + str(body.reason, 80) : '') });
          return sendJson(res, 200, { merchant: r.merchant }, baseHeaders);
        });
      }
      if (req.method === 'GET' && pathname === '/v1/admin/orders') {
        return sendJson(res, 200, { orders: store.listOrders({ status: parsed.query.status || '' }) }, baseHeaders);
      }
      if (req.method === 'POST' && pathname === '/v1/admin/users/ban') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var uid = str(body.userId, 64);
          if (!store.getUser(uid)) return sendJson(res, 404, { error: 'user not found' }, baseHeaders);
          store.setUserBanned(uid, !!body.banned, body.reason);
          store.addAudit({ action: body.banned ? 'user.ban' : 'user.unban', targetId: uid, detail: str(body.reason, 100) });
          return sendJson(res, 200, { ok: true, banned: !!body.banned }, baseHeaders);
        });
      }
      if (req.method === 'GET' && pathname === '/v1/admin/audit') {
        return sendJson(res, 200, { audit: store.listAudit(parsed.query.limit) }, baseHeaders);
      }


      return sendJson(res, 404, { error: 'not found' }, baseHeaders);
    }

    /* ---------- 需要登录的接口 ---------- */

    if (pathname.indexOf('/v1/') === 0) {
      var a = authOf(store, req, parsed);
      if (!a) return sendJson(res, 401, { error: 'unauthorized' }, baseHeaders);
      var me = a.user;
      if (store.isUserBanned(me.userId)) return sendJson(res, 403, { error: '账号已被限制使用，如有异议请联系管理员', code: 'banned' }, baseHeaders);

      if (req.method === 'GET' && pathname === '/v1/me') {
        return sendJson(res, 200, {
          user: { userId: me.userId, name: me.name, phoneMasked: me.phoneMasked || null },
          member: store.ensureMember(store.getUser(me.userId) || me)
        }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/me') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var name = String(body.name || '').trim();
          if (name.length < 1 || name.length > 24) return sendJson(res, 400, { error: '昵称长度 1-24 个字' }, baseHeaders);
          var user = store.updateName(me.userId, name);
          return sendJson(res, 200, { user: user }, baseHeaders);
        });
      }

      if (req.method === 'GET' && pathname === '/v1/friends') {
        return sendJson(res, 200, { friends: store.listFriends(me.userId) }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/friends') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var fid = String(body.userId || '').trim();
          if (!fid) return sendJson(res, 400, { error: 'userId required' }, baseHeaders);
          var r = store.addFriend(me.userId, fid);
          if (r.error) return sendJson(res, r.error === 'user not found' ? 404 : 400, { error: r.error }, baseHeaders);
          return sendJson(res, 200, { friend: r.friend }, baseHeaders);
        });
      }

      if (req.method === 'GET' && pathname === '/v1/users/search') {
        return sendJson(res, 200, { users: store.searchUsers(parsed.query.q || '', me.userId) }, baseHeaders);
      }

      if (req.method === 'GET' && pathname === '/v1/chats') {
        return sendJson(res, 200, { chats: store.listChats(me.userId).map(function (c) { return presentChat(store, c, me.userId); }) }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/chats') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var type = body.type === 'direct' ? 'direct' : (body.type === 'group' ? 'group' : null);
          if (!type) return sendJson(res, 400, { error: 'type must be direct or group' }, baseHeaders);
          if (type === 'direct') {
            var peerId = String(body.peerId || '').trim();
            if (!peerId || !store.getUser(peerId)) return sendJson(res, 404, { error: '对方不存在' }, baseHeaders);
            if (!store.areFriends(me.userId, peerId)) return sendJson(res, 403, { error: '对方还不是你的好友' }, baseHeaders);
            if (store.blockBetween(me.userId, peerId)) return sendJson(res, 403, { error: '你与对方存在拉黑关系，无法发起会话', code: 'blocked' }, baseHeaders);
            var existing = store.findDirectChat(me.userId, peerId);
            if (existing) return sendJson(res, 200, { chat: presentChat(store, existing, me.userId) }, baseHeaders);
            var direct = store.createChat({ type: 'direct', peerId: peerId, memberIds: [me.userId, peerId] });
            return sendJson(res, 200, { chat: presentChat(store, direct, me.userId) }, baseHeaders);
          }
          var name = String(body.name || '').trim();
          if (name.length < 1 || name.length > 40) return sendJson(res, 400, { error: '群名称长度 1-40 个字' }, baseHeaders);
          var members = [me.userId];
          (Array.isArray(body.memberIds) ? body.memberIds : []).forEach(function (id) {
            if (typeof id === 'string' && id !== me.userId && store.getUser(id) && members.indexOf(id) < 0) members.push(id);
          });
          var group = store.createChat({ type: 'group', name: name, memberIds: members });
          return sendJson(res, 200, { chat: presentChat(store, group, me.userId) }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/chats/notice') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var chatId = String(body.chatId || '');
          var chat = store.getChat(chatId);
          if (!chat) return sendJson(res, 404, { error: 'chat not found' }, baseHeaders);
          if (!store.isMember(chatId, me.userId)) return sendJson(res, 403, { error: 'not a member' }, baseHeaders);
          var text = String(body.notice || '').trim();
          if (text.length < 1 || text.length > 200) return sendJson(res, 400, { error: '群公告长度 1-200 个字' }, baseHeaders);
          var noticeSens = safety.checkText(text);
          if (!noticeSens.ok) return sendJson(res, 400, { error: noticeSens.error, code: 'sensitive' }, baseHeaders);
          var updated = store.setNotice(chatId, text);
          var view = presentChat(store, updated, me.userId);
          store.emit({ event: 'chat_update', chatId: chatId, members: Array.from(updated.members || []), chat: view });
          return sendJson(res, 200, { chat: view }, baseHeaders);
        });
      }

      if (req.method === 'GET' && pathname === '/v1/chat/sync') {
        var chatIdQ = parsed.query.chatId || null;
        if (chatIdQ && !store.isMember(chatIdQ, me.userId)) return sendJson(res, 403, { error: 'not a member' }, baseHeaders);
        var result = store.syncSince(me.userId, chatIdQ, parsed.query.since);
        return sendJson(res, 200, result, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/chat/messages') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var v = protocol.validateSend(body);
          if (!v.ok) return sendJson(res, 400, { error: v.error }, baseHeaders);
          if (!store.isMember(v.value.chatId, me.userId)) return sendJson(res, 403, { error: 'not a member' }, baseHeaders);
          var sens = safety.checkText([v.value.text, v.value.title, v.value.note, v.value.question].concat((v.value.options || []).map(function (o) { return o.text; })));
          if (!sens.ok) return sendJson(res, 400, { error: sens.error, code: 'sensitive' }, baseHeaders);
          var targetChat = store.getChat(v.value.chatId);
          if (targetChat && targetChat.type === 'direct') {
            var otherMember = Array.from(targetChat.members || []).filter(function (m) { return m !== me.userId; })[0];
            if (otherMember && store.blockBetween(me.userId, otherMember)) {
              return sendJson(res, 403, { error: '你与对方存在拉黑关系，无法发送消息', code: 'blocked' }, baseHeaders);
            }
          }
          var saved = store.appendMessage(me, v.value);
          return sendJson(res, 200, {
            seq: saved.message.seq,
            message: saved.message,
            duplicate: saved.duplicate
          }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/chat/update') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var chatId = String(body.chatId || '');
          var clientMsgId = String(body.clientMsgId || '');
          if (!chatId || !clientMsgId) return sendJson(res, 400, { error: 'chatId and clientMsgId required' }, baseHeaders);
          if (!store.isMember(chatId, me.userId)) return sendJson(res, 403, { error: 'not a member' }, baseHeaders);
          var r = store.updateMessage(me, { chatId: chatId, clientMsgId: clientMsgId, action: String(body.action || ''), optId: body.optId ? String(body.optId) : null });
          if (r.error) return sendJson(res, r.error === 'message not found' ? 404 : 409, { error: r.error }, baseHeaders);
          return sendJson(res, 200, { message: r.message }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/chat/recall') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var chatId = String(body.chatId || '');
          var clientMsgId = String(body.clientMsgId || '');
          if (!chatId || !clientMsgId) return sendJson(res, 400, { error: 'chatId and clientMsgId required' }, baseHeaders);
          var r = store.recallMessage(me, { chatId: chatId, clientMsgId: clientMsgId });
          if (r.error) return sendJson(res, r.error === 'message not found' ? 404 : 409, { error: r.error }, baseHeaders);
          return sendJson(res, 200, { message: r.message }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/chat/read') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          if (!body.chatId) return sendJson(res, 400, { error: 'chatId required' }, baseHeaders);
          if (!store.isMember(String(body.chatId), me.userId)) return sendJson(res, 403, { error: 'not a member' }, baseHeaders);
          return sendJson(res, 200, store.markRead(me.userId, String(body.chatId), body.upToSeq), baseHeaders);
        });
      }

      /* ---------- 议事（服务端：提案 / 讨论 / 一人一票） ---------- */

      if (req.method === 'GET' && pathname === '/v1/council/proposals') {
        return sendJson(res, 200, { proposals: store.listProposals(me.userId), activeParticipants: store.countMembers() }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/council/proposals') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var title = String(body.title || '').trim();
          if (title.length < 2 || title.length > 60) return sendJson(res, 400, { error: '标题长度 2-60 个字' }, baseHeaders);
          var category = ['product', 'rule', 'tech', 'params'].indexOf(body.category) >= 0 ? body.category : 'product';
          var problem = String(body.problem || '').trim(), solution = String(body.solution || '').trim();
          var risk = String(body.risk || '').trim(), review = String(body.review || '').trim();
          if (problem.length < 2 || solution.length < 2 || risk.length < 2 || review.length < 2) {
            return sendJson(res, 400, { error: '请把问题、方案、风险、复盘四栏都填写完整' }, baseHeaders);
          }
          var sens = safety.checkText([title, problem, solution, risk, review, body.metric, body.scope, body.rollback]);
          if (!sens.ok) return sendJson(res, 400, { error: sens.error, code: 'sensitive' }, baseHeaders);
          var trialDays = body.trialDays != null && body.trialDays !== '' ? parseInt(body.trialDays, 10) : null;
          if (trialDays != null && (isNaN(trialDays) || trialDays < 1 || trialDays > 365)) return sendJson(res, 400, { error: '试点天数需为 1-365 的整数' }, baseHeaders);
          var r = store.createProposal(me, {
            title: title, category: category, problem: str(problem, 400), solution: str(solution, 400), risk: str(risk, 300), review: str(review, 300),
            metric: str(body.metric, 300), scope: str(body.scope, 300), rollback: str(body.rollback, 200), trialDays: trialDays
          });
          return sendJson(res, 200, { proposal: r.proposal }, baseHeaders);
        });
      }

      if (req.method === 'GET' && pathname === '/v1/council/proposal') {
        var pid = str(parsed.query.proposalId, 64);
        var prop = store.getProposal(pid, me.userId);
        if (!prop) return sendJson(res, 404, { error: 'proposal not found' }, baseHeaders);
        return sendJson(res, 200, { proposal: prop, comments: store.listProposalComments(pid), activeParticipants: store.countMembers() }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/council/vote') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var r = store.voteProposal(me.userId, str(body.proposalId, 64), String(body.choice || ''));
          if (r.error) return sendJson(res, r.error === 'proposal not found' ? 404 : 409, { error: r.error }, baseHeaders);
          return sendJson(res, 200, { proposal: r.proposal, duplicate: !!r.duplicate, changed: !!r.changed }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/council/comment') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var text = String(body.text || '').trim();
          if (text.length < 2 || text.length > 240) return sendJson(res, 400, { error: '讨论内容长度 2-240 个字' }, baseHeaders);
          var sens = safety.checkText(text);
          if (!sens.ok) return sendJson(res, 400, { error: sens.error, code: 'sensitive' }, baseHeaders);
          var r = store.commentProposal(me, str(body.proposalId, 64), text);
          if (r.error) return sendJson(res, 404, { error: r.error }, baseHeaders);
          return sendJson(res, 200, { comment: r.comment }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/council/advance') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var r = store.advanceProposal(me.userId, str(body.proposalId, 64), String(body.action || ''), { activeParticipants: store.countMembers() });
          if (r.error) return sendJson(res, r.error === 'proposal not found' ? 404 : (r.error === 'unsupported action' ? 400 : 409), { error: r.error }, baseHeaders);
          return sendJson(res, 200, { proposal: r.proposal }, baseHeaders);
        });
      }

      /* ---------- 内容安全：拉黑 / 举报 ---------- */

      if (req.method === 'GET' && pathname === '/v1/blocks') {
        return sendJson(res, 200, { blocks: store.listBlocks(me.userId) }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/blocks') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var r = store.blockUser(me.userId, str(body.userId, 64));
          if (r.error) return sendJson(res, r.error === 'user not found' ? 404 : 400, { error: r.error === 'user not found' ? '对方不存在' : '不能拉黑自己' }, baseHeaders);
          return sendJson(res, 200, { ok: true, blocks: store.listBlocks(me.userId) }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/blocks/remove') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          store.unblockUser(me.userId, str(body.userId, 64));
          return sendJson(res, 200, { ok: true, blocks: store.listBlocks(me.userId) }, baseHeaders);
        });
      }

      if (req.method === 'GET' && pathname === '/v1/reports') {
        return sendJson(res, 200, { reports: store.listReports('').filter(function (r) { return r.reporterId === me.userId; }) }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/reports') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var targetType = str(body.targetType, 20);
          if (REPORT_TYPES.indexOf(targetType) < 0) return sendJson(res, 400, { error: 'targetType 只能为 message / user / product / experience' }, baseHeaders);
          var reason = str(body.reason, 40);
          if (!reason) return sendJson(res, 400, { error: '请填写举报原因' }, baseHeaders);
          var detail = str(body.detail, 500);
          var pending = store.listReports('pending').filter(function (r) { return r.reporterId === me.userId; }).length;
          if (pending >= 20) return sendJson(res, 429, { error: '待处理举报过多，请等待管理员处理后再提交' }, baseHeaders);
          var snapshot = null;
          var targetId = '';
          var targetOwnerId = null;
          if (targetType === 'message') {
            var chatId = str(body.chatId, 64);
            var clientMsgId = str(body.clientMsgId, 64);
            if (!chatId || !clientMsgId) return sendJson(res, 400, { error: '举报消息需提供 chatId 与 clientMsgId' }, baseHeaders);
            if (!store.isMember(chatId, me.userId)) return sendJson(res, 403, { error: 'not a member' }, baseHeaders);
            var msg = store.findMessageInChat(chatId, clientMsgId);
            if (!msg) return sendJson(res, 404, { error: '消息不存在' }, baseHeaders);
            if (msg.from === me.userId) return sendJson(res, 400, { error: '不能举报自己的消息' }, baseHeaders);
            targetId = chatId + ':' + clientMsgId;
            targetOwnerId = msg.from;
            snapshot = { chatId: chatId, clientMsgId: clientMsgId, seq: msg.seq, from: msg.from, fromName: msg.fromName, type: msg.type, text: msg.text || '', title: msg.title || '', question: msg.question || '', at: msg.at };
          } else if (targetType === 'user') {
            var uid = str(body.targetId, 64);
            if (!uid || !store.getUser(uid)) return sendJson(res, 404, { error: '用户不存在' }, baseHeaders);
            if (uid === me.userId) return sendJson(res, 400, { error: '不能举报自己' }, baseHeaders);
            targetId = uid; targetOwnerId = uid;
            var tu = store.getUser(uid);
            snapshot = { userId: uid, name: tu.name };
          } else if (targetType === 'product') {
            var pid = str(body.targetId, 64);
            var prod = store.getProduct(pid);
            if (!prod) return sendJson(res, 404, { error: '商品不存在' }, baseHeaders);
            targetId = pid; targetOwnerId = prod.ownerId;
            snapshot = { productId: pid, name: prod.name, description: prod.description, priceCents: prod.priceCents, merchantId: prod.merchantId, merchantName: prod.merchantName };
          } else {
            targetId = str(body.targetId, 80);
            if (!targetId) return sendJson(res, 400, { error: '缺少 targetId' }, baseHeaders);
            snapshot = { targetId: targetId, text: str(body.snapshotText, 500) };
          }
          var report = store.addReport({ reporterId: me.userId, reporterName: me.name, targetType: targetType, targetId: targetId, targetOwnerId: targetOwnerId, reason: reason, detail: detail, snapshot: snapshot });
          return sendJson(res, 200, { report: report }, baseHeaders);
        });
      }

      /* ---------- 集市：商家入驻 / 商品 / 订单 / 支付 ---------- */

      if (req.method === 'GET' && pathname === '/v1/merchants') {
        return sendJson(res, 200, {
          merchants: store.listMerchants('approved').map(publicMerchant),
          payment: { provider: payProvider.name, label: payProvider.label, mock: payProvider.name === 'mock' }
        }, baseHeaders);
      }

      if (req.method === 'GET' && pathname === '/v1/merchants/mine') {
        return sendJson(res, 200, { merchant: store.getMerchantByOwner(me.userId) }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/merchants/apply') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var name = str(body.name, 30);
          var category = str(body.category, 10) || '其他';
          var contact = str(body.contact, 40);
          var description = str(body.description, 300);
          var license = str(body.license, 60);
          if (name.length < 2) return sendJson(res, 400, { error: '商家名称至少 2 个字' }, baseHeaders);
          if (contact.length < 5) return sendJson(res, 400, { error: '请填写有效的联系方式（5-40 字）' }, baseHeaders);
          if (MERCHANT_CATEGORIES.indexOf(category) < 0) category = '其他';
          var ms = safety.checkText([name, description, contact]);
          if (!ms.ok) return sendJson(res, 400, { error: ms.error, code: 'sensitive' }, baseHeaders);
          var r = store.applyMerchant(me.userId, { name: name, category: category, contact: contact, description: description, license: license });
          if (r.error === 'already applied') return sendJson(res, 409, { error: '你已有入驻申请在审核中或已通过', merchant: r.merchant }, baseHeaders);
          return sendJson(res, 200, { merchant: r.merchant }, baseHeaders);
        });
      }

      if (req.method === 'GET' && pathname === '/v1/products') {
        var mq = parsed.query.merchantId ? str(parsed.query.merchantId, 64) : undefined;
        return sendJson(res, 200, { products: store.listProducts({ status: 'on', merchantId: mq }).map(publicProduct) }, baseHeaders);
      }

      if (req.method === 'GET' && pathname === '/v1/products/mine') {
        return sendJson(res, 200, { products: store.listProducts({ ownerId: me.userId }) }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/products') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var merchant = store.getMerchantByOwner(me.userId);
          if (!merchant) return sendJson(res, 403, { error: '需要先申请商家入驻', code: 'merchant' }, baseHeaders);
          if (merchant.status !== 'approved') return sendJson(res, 403, { error: '商家入驻尚未通过审核', code: 'merchant' }, baseHeaders);
          var name = str(body.name, 40);
          var description = str(body.description, 500);
          var priceCents = intIn(body.priceCents, 1, 9999999);
          var stock = intIn(body.stock, 0, 99999);
          var unit = str(body.unit, 4) || '件';
          if (!name) return sendJson(res, 400, { error: '请填写商品名称（1-40 字）' }, baseHeaders);
          if (priceCents === null) return sendJson(res, 400, { error: '价格需为 0.01-99999.99 元（以分为单位传整数）' }, baseHeaders);
          if (stock === null) return sendJson(res, 400, { error: '库存需为 0-99999 的整数' }, baseHeaders);
          var ps = safety.checkText([name, description]);
          if (!ps.ok) return sendJson(res, 400, { error: ps.error, code: 'sensitive' }, baseHeaders);
          var product = store.createProduct(merchant, { name: name, description: description, priceCents: priceCents, stock: stock, unit: unit, category: str(body.category, 10) || merchant.category });
          return sendJson(res, 200, { product: product }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/products/update') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var productId = str(body.productId, 64);
          var patch = {};
          if (body.name !== undefined) { patch.name = str(body.name, 40); if (!patch.name) return sendJson(res, 400, { error: '商品名称不能为空' }, baseHeaders); }
          if (body.description !== undefined) patch.description = str(body.description, 500);
          if (body.priceCents !== undefined) {
            patch.priceCents = intIn(body.priceCents, 1, 9999999);
            if (patch.priceCents === null) return sendJson(res, 400, { error: '价格需为 0.01-99999.99 元' }, baseHeaders);
          }
          if (body.stock !== undefined) {
            patch.stock = intIn(body.stock, 0, 99999);
            if (patch.stock === null) return sendJson(res, 400, { error: '库存需为 0-99999 的整数' }, baseHeaders);
          }
          if (body.status !== undefined) {
            if (body.status !== 'on' && body.status !== 'off') return sendJson(res, 400, { error: 'status 只能为 on 或 off' }, baseHeaders);
            patch.status = body.status;
          }
          var us = safety.checkText([patch.name, patch.description]);
          if (!us.ok) return sendJson(res, 400, { error: us.error, code: 'sensitive' }, baseHeaders);
          var r = store.updateProduct(productId, me.userId, patch);
          if (r.error) return sendJson(res, r.error === 'product not found' ? 404 : 403, { error: r.error === 'product not found' ? '商品不存在' : '只能修改自己的商品' }, baseHeaders);
          return sendJson(res, 200, { product: r.product }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/orders') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var items = Array.isArray(body.items) ? body.items.slice(0, 20) : [];
          if (!items.length) return sendJson(res, 400, { error: '请选择要购买的商品' }, baseHeaders);
          var cleanItems = [];
          for (var i = 0; i < items.length; i++) {
            var it = items[i] || {};
            var qty = intIn(it.qty == null ? 1 : it.qty, 1, 99);
            if (qty === null) return sendJson(res, 400, { error: '购买数量需为 1-99 的整数' }, baseHeaders);
            cleanItems.push({ productId: str(it.productId, 64), qty: qty });
          }
          var c = body.contact || {};
          var contact = { name: str(c.name, 20), phone: str(c.phone, 11), address: str(c.address, 120) };
          var note = str(body.note, 100);
          if (!contact.name) return sendJson(res, 400, { error: '请填写收货人姓名' }, baseHeaders);
          if (!PHONE_RE.test(contact.phone)) return sendJson(res, 400, { error: '请填写正确的 11 位手机号' }, baseHeaders);
          if (contact.address.length < 5) return sendJson(res, 400, { error: '请填写完整的收货地址（不少于 5 个字）' }, baseHeaders);
          var osens = safety.checkText([note, contact.address, contact.name]);
          if (!osens.ok) return sendJson(res, 400, { error: osens.error, code: 'sensitive' }, baseHeaders);
          var r = store.createOrder(me, { items: cleanItems, contact: contact, note: note });
          if (r.error) return sendJson(res, 409, { error: r.error }, baseHeaders);
          return sendJson(res, 200, { order: r.order }, baseHeaders);
        });
      }

      if (req.method === 'GET' && pathname === '/v1/orders') {
        return sendJson(res, 200, { orders: store.listOrders({ buyerId: me.userId }) }, baseHeaders);
      }

      if (req.method === 'GET' && pathname === '/v1/orders/sold') {
        return sendJson(res, 200, { orders: store.listOrders({ merchantOwnerId: me.userId }) }, baseHeaders);
      }

      if (req.method === 'GET' && pathname === '/v1/orders/detail') {
        var oq = store.getOrder(str(parsed.query.orderId, 64));
        if (!oq) return sendJson(res, 404, { error: 'order not found' }, baseHeaders);
        if (oq.buyerId !== me.userId && oq.merchantOwnerId !== me.userId) return sendJson(res, 403, { error: 'forbidden' }, baseHeaders);
        return sendJson(res, 200, { order: oq }, baseHeaders);
      }

      if (req.method === 'POST' && pathname === '/v1/orders/cancel') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var r = store.cancelOrder(str(body.orderId, 64), me.userId);
          if (r.error) return orderError(res, r, baseHeaders);
          return sendJson(res, 200, { order: r.order }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/orders/confirm') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var r = store.completeOrder(str(body.orderId, 64), me.userId);
          if (r.error) return orderError(res, r, baseHeaders);
          return sendJson(res, 200, { order: r.order }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/orders/ship') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var r = store.shipOrder(str(body.orderId, 64), me.userId, body.tracking);
          if (r.error) return orderError(res, r, baseHeaders);
          return sendJson(res, 200, { order: r.order }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/orders/refund') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var r = store.refundOrder(str(body.orderId, 64), me.userId);
          if (r.error) return orderError(res, r, baseHeaders);
          return sendJson(res, 200, { order: r.order }, baseHeaders);
        });
      }

      if (req.method === 'POST' && pathname === '/v1/orders/pay') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          var order = store.getOrder(str(body.orderId, 64));
          if (!order) return sendJson(res, 404, { error: 'order not found' }, baseHeaders);
          if (order.buyerId !== me.userId) return sendJson(res, 403, { error: '只能支付自己的订单' }, baseHeaders);
          if (order.status !== 'pending_payment') return sendJson(res, 409, { error: '订单当前状态不可支付' }, baseHeaders);
          var paymentId = 'pay-' + crypto.randomBytes(6).toString('hex');
          var mode = payProvider.name === 'mock' ? 'mock' : 'redirect';
          store.createPayment({ paymentId: paymentId, orderId: order.orderId, userId: me.userId, amountCents: order.totalCents, provider: payProvider.name, mode: mode });
          payProvider.createPayment({ paymentId: paymentId, orderId: order.orderId, amountCents: order.totalCents, subject: '共盈集市订单 ' + order.orderId }).then(function (created) {
            store.attachPayment(order.orderId, { paymentId: paymentId, provider: created.provider, mode: created.mode || mode });
            return sendJson(res, 200, {
              payment: { paymentId: paymentId, orderId: order.orderId, amountCents: order.totalCents, provider: created.provider, mode: created.mode || mode, payUrl: created.payUrl || null, label: payProvider.label },
              order: store.getOrder(order.orderId)
            }, baseHeaders);
          }, function (e) {
            return sendJson(res, 502, { error: '创建支付失败：' + (e && e.message ? e.message : '未知错误') }, baseHeaders);
          });
        });
      }

      if (req.method === 'POST' && pathname === '/v1/payments/mock/confirm') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error }, baseHeaders);
          if (payProvider.name !== 'mock') return sendJson(res, 404, { error: '模拟支付通道未启用' }, baseHeaders);
          var payment = store.getPayment(str(body.paymentId, 64));
          if (!payment) return sendJson(res, 404, { error: 'payment not found' }, baseHeaders);
          if (payment.userId !== me.userId) return sendJson(res, 403, { error: 'forbidden' }, baseHeaders);
          if (payment.status !== 'paid') {
            var mOrder = store.getOrder(payment.orderId);
            if (!mOrder || mOrder.status !== 'pending_payment') return sendJson(res, 409, { error: '订单已取消、超时或已支付，无法再确认' }, baseHeaders);
            store.markPaymentPaid(payment.paymentId, 'mock-' + payment.paymentId);
            store.markOrderPaid(payment.orderId, { paymentId: payment.paymentId, provider: 'mock', transactionId: 'mock-' + payment.paymentId });
          }
          return sendJson(res, 200, { ok: true, order: store.getOrder(payment.orderId) }, baseHeaders);
        });
      }

      return sendJson(res, 404, { error: 'not found' }, baseHeaders);
    }

    /* ---------- 静态托管（可选） ---------- */

    if (options.webRoot && req.method === 'GET') {
      return serveStatic(req, res, pathname, options.webRoot, baseHeaders);
    }

    return sendJson(res, 404, { error: 'not found' }, baseHeaders);
  });

  server.store = store;
  server.adminToken = adminToken;
  server.payProvider = payProvider;
  return server;
}

function openDefaultStore(dbPath) {
  try {
    var SqliteStore = require('./sqlite-store').SqliteStore;
    return new SqliteStore(dbPath);
  } catch (e) {
    console.warn('[im-gateway] SQLite 不可用（' + e.message + '），回退到内存存储：重启即清空');
    return new MemoryStore();
  }
}

function argValue(name, fallback) {
  var idx = process.argv.indexOf(name);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

if (require.main === module) {
  var port = Number(argValue('--port', process.env.PORT || 8787)) || 8787;
  var host = argValue('--host', process.env.HOST || '127.0.0.1');
  var dbPath = argValue('--db', process.env.CG_DB_PATH || path.join(__dirname, 'data', 'gateway.db'));
  var webRoot = argValue('--web', process.env.CG_WEB_ROOT || '');
  var store = openDefaultStore(dbPath);
  var srv = createServer(store, { webRoot: webRoot || undefined });
  srv.listen(port, host, function () {
    var mode = store.kind === 'sqlite' ? 'SQLite 持久化：' + dbPath : '内存存储（重启即清空）';
    console.log('im-gateway listening on http://' + host + ':' + port + '（' + mode + '）');
    console.log('[pay] 支付通道：' + srv.payProvider.name + '（' + srv.payProvider.label + '）');
    if (!process.env.CG_ADMIN_TOKEN) console.log('[admin] 审核后台口令（本次启动随机生成，可用环境变量 CG_ADMIN_TOKEN 固定）：' + srv.adminToken);
    else console.log('[admin] 审核后台已启用，口令来自 CG_ADMIN_TOKEN；后台页面：/admin.html');
    if (webRoot) console.log('同源托管统一 APP：http://' + host + ':' + port + '/  ← ' + path.resolve(webRoot));
  });
  var shutdown = function () { try { store.close && store.close(); } catch (e) { /* 忽略 */ } process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createServer: createServer, MemoryStore: MemoryStore, openDefaultStore: openDefaultStore, safety: safety, payments: payments };