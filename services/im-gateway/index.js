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
 * 仍不含：实名认证、内容审核、推送、多端登录管理、HTTPS 终止（由反向代理负责）。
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

var MAX_BODY = 2 * 1024 * 1024;
var SMS_TTL_MS = 5 * 60 * 1000;
var SMS_RESEND_MS = 60 * 1000;
var SMS_MAX_ATTEMPTS = 5;
var PHONE_RE = /^1[3-9]\d{9}$/;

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
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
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
        return sendJson(res, 200, { protocol: protocol.PROTOCOL_VERSION, token: result.token, user: result.user }, baseHeaders);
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
        return sendJson(res, 200, { protocol: protocol.PROTOCOL_VERSION, token: result.token, user: result.user }, baseHeaders);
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

    /* ---------- 需要登录的接口 ---------- */

    if (pathname.indexOf('/v1/') === 0) {
      var a = authOf(store, req, parsed);
      if (!a) return sendJson(res, 401, { error: 'unauthorized' }, baseHeaders);
      var me = a.user;

      if (req.method === 'GET' && pathname === '/v1/me') {
        return sendJson(res, 200, { user: { userId: me.userId, name: me.name, phoneMasked: me.phoneMasked || null } }, baseHeaders);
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

      return sendJson(res, 404, { error: 'not found' }, baseHeaders);
    }

    /* ---------- 静态托管（可选） ---------- */

    if (options.webRoot && req.method === 'GET') {
      return serveStatic(req, res, pathname, options.webRoot, baseHeaders);
    }

    return sendJson(res, 404, { error: 'not found' }, baseHeaders);
  });

  server.store = store;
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
    if (webRoot) console.log('同源托管统一 APP：http://' + host + ':' + port + '/  ← ' + path.resolve(webRoot));
  });
  var shutdown = function () { try { store.close && store.close(); } catch (e) { /* 忽略 */ } process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createServer: createServer, MemoryStore: MemoryStore, openDefaultStore: openDefaultStore };