#!/usr/bin/env node
/* 共盈沟通 · 最小后端骨架 im-gateway（P1 起点，零第三方依赖）
 * 只实现协议联调所需的最小闭环：设备匿名登录、发消息（幂等）、增量同步、已读游标、SSE 实时流。
 * 仅内存存储，重启即清空；不含实名、审核、推送、多端与持久化，生产化前必须补齐合规与安全能力。
 * 用法：node services/im-gateway/index.js [--port 8787]
 */
'use strict';

var http = require('http');
var url = require('url');
var protocol = require('./protocol');
var MemoryStore = require('./store').MemoryStore;

var MAX_BODY = 2 * 1024 * 1024;

function sendJson(res, status, obj) {
  var body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req, cb) {
  var chunks = [];
  var size = 0;
  var aborted = false;
  req.on('data', function (c) {
    size += c.length;
    if (size > MAX_BODY) { aborted = true; sendJson(req.res || {}, 413, { error: 'body too large' }); req.destroy(); return; }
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
  return { token: token, user: store.userByToken(token) };
}

function createServer(store, options) {
  store = store || new MemoryStore();
  options = options || {};

  var server = http.createServer(function (req, res) {
    req.res = res;
    var parsed = url.parse(req.url, true);
    var pathname = parsed.pathname;

    if (req.method === 'GET' && pathname === '/healthz') {
      return sendJson(res, 200, { ok: true, protocol: protocol.PROTOCOL_VERSION, storage: 'memory-demo' });
    }

    if (req.method === 'POST' && pathname === '/v1/auth/device') {
      return readBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { error: err.error });
        var result = store.authDevice(body.deviceId, body.name);
        return sendJson(res, 200, { protocol: protocol.PROTOCOL_VERSION, token: result.token, user: result.user });
      });
    }

    if (pathname === '/v1/chat/stream' && req.method === 'GET') {
      var a0 = authOf(store, req, parsed);
      if (!a0) return sendJson(res, 401, { error: 'unauthorized' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
      });
      res.write('event: ready\ndata: ' + JSON.stringify({ seq: store.seq }) + '\n\n');
      var chatFilter = parsed.query.chatId || null;
      var unsub = store.subscribe(function (ev) {
        if (chatFilter && ev.chatId !== chatFilter) return;
        res.write('event: message\ndata: ' + JSON.stringify(ev) + '\n\n');
      });
      var beat = setInterval(function () { res.write(': ping\n\n'); }, 15000);
      if (beat.unref) beat.unref();
      req.on('close', function () { clearInterval(beat); unsub(); });
      return;
    }

    if (pathname.indexOf('/v1/') === 0) {
      var a = authOf(store, req, parsed);
      if (!a) return sendJson(res, 401, { error: 'unauthorized' });

      if (req.method === 'GET' && pathname === '/v1/chats') {
        return sendJson(res, 200, { chats: store.listChats(a.user.userId) });
      }

      if (req.method === 'GET' && pathname === '/v1/chat/sync') {
        var result = store.syncSince(a.user.userId, parsed.query.chatId || null, parsed.query.since);
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && pathname === '/v1/chat/messages') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error });
          var v = protocol.validateSend(body);
          if (!v.ok) return sendJson(res, 400, { error: v.error });
          var saved = store.appendMessage(a.user, v.value);
          return sendJson(res, 200, {
            seq: saved.message.seq,
            message: saved.message,
            duplicate: saved.duplicate
          });
        });
      }

      if (req.method === 'POST' && pathname === '/v1/chat/read') {
        return readBody(req, function (err, body) {
          if (err) return sendJson(res, 400, { error: err.error });
          if (!body.chatId) return sendJson(res, 400, { error: 'chatId required' });
          return sendJson(res, 200, store.markRead(a.user.userId, String(body.chatId), body.upToSeq));
        });
      }
    }

    return sendJson(res, 404, { error: 'not found' });
  });

  server.store = store;
  return server;
}

if (require.main === module) {
  var port = 8787;
  var portIdx = process.argv.indexOf('--port');
  if (portIdx >= 0 && process.argv[portIdx + 1]) port = Number(process.argv[portIdx + 1]) || 8787;
  var srv = createServer();
  srv.listen(port, '127.0.0.1', function () {
    console.log('im-gateway listening on http://127.0.0.1:' + port + '（内存演示存储，重启即清空）');
  });
}

module.exports = { createServer: createServer, MemoryStore: MemoryStore };
