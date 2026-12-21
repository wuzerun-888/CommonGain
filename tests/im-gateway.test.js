#!/usr/bin/env node
/* im-gateway 最小后端骨架自测（零依赖，Node 18+ 内置 fetch）
 * 用法：node tests/im-gateway.test.js
 */
'use strict';

var http = require('http');
var path = require('path');
var gw = require(path.join(__dirname, '..', 'services/im-gateway/index.js'));
var protocol = require(path.join(__dirname, '..', 'services/im-gateway/protocol.js'));

var passed = 0;
var failed = 0;
function check(name, cond) {
  if (cond) { passed += 1; console.log('  PASS  ' + name); }
  else { failed += 1; console.log('  FAIL  ' + name); }
}

function request(port, method, p, body, token) {
  var headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch('http://127.0.0.1:' + port + p, {
    method: method,
    headers: headers,
    body: body ? JSON.stringify(body) : undefined
  }).then(function (r) {
    return r.json().then(function (j) { return { status: r.status, body: j }; });
  });
}

function sseTest(port, token, chatId, onMessage) {
  return new Promise(function (resolve, reject) {
    var req = http.get('http://127.0.0.1:' + port + '/v1/chat/stream?chatId=' + encodeURIComponent(chatId) + '&token=' + token, function (res) {
      var buf = '';
      res.setEncoding('utf8');
      res.on('data', function (chunk) {
        buf += chunk;
        if (buf.indexOf('event: ready') >= 0 && !req._ready) {
          req._ready = true;
          onMessage();
        }
        if (buf.indexOf('event: message') >= 0) {
          var line = buf.split('\n').filter(function (l) { return l.indexOf('data: ') === 0; }).pop();
          var data = JSON.parse(line.slice(6));
          req.destroy();
          resolve(data);
        }
      });
      res.on('error', function () { /* 主动销毁 */ });
    });
    req.on('error', function (e) { if (e.code !== 'ECONNRESET') reject(e); });
    setTimeout(function () { req.destroy(); reject(new Error('sse timeout')); }, 3000);
  });
}

var server = gw.createServer();
server.listen(0, '127.0.0.1', function () {
  var port = server.address().port;
  var tokenA, tokenB, userA, userB;

  request(port, 'GET', '/healthz').then(function (r) {
    check('健康检查', r.status === 200 && r.body.ok === true && r.body.protocol === 1);

    return request(port, 'POST', '/v1/auth/device', { deviceId: 'dev-a', name: '阿禾' });
  }).then(function (r) {
    check('设备匿名登录返回令牌与用户', r.status === 200 && typeof r.body.token === 'string' && r.body.user.name === '阿禾');
    tokenA = r.body.token; userA = r.body.user;
    return request(port, 'POST', '/v1/auth/device', { deviceId: 'dev-b', name: '林间' });
  }).then(function (r) {
    tokenB = r.body.token; userB = r.body.user;
    check('第二个设备登录得到不同用户', userB.userId !== userA.userId && tokenB !== tokenA);

    return request(port, 'POST', '/v1/chat/messages', { chatId: 'demo', clientMsgId: 'm-1', type: 'text', text: '大家好，周末几点集合？' });
  }).then(function (r) {
    check('未带令牌被拒绝', r.status === 401);

    return request(port, 'POST', '/v1/chat/messages', { chatId: 'demo', clientMsgId: 'm-1', type: 'text', text: '大家好，周末几点集合？' }, tokenA);
  }).then(function (r) {
    check('发送消息成功并分配序号', r.status === 200 && r.body.seq === 1 && r.body.duplicate === false && r.body.message.from === userA.userId);

    return request(port, 'POST', '/v1/chat/messages', { chatId: 'demo', clientMsgId: 'm-1', type: 'text', text: '大家好，周末几点集合？' }, tokenA);
  }).then(function (r) {
    check('同一 clientMsgId 幂等去重', r.status === 200 && r.body.duplicate === true && r.body.seq === 1);

    return request(port, 'POST', '/v1/chat/messages', { chatId: 'demo', clientMsgId: 'bad', type: 'text', text: '' }, tokenA);
  }).then(function (r) {
    check('空文本被校验拒绝', r.status === 400 && typeof r.body.error === 'string');

    return request(port, 'POST', '/v1/chat/messages', { chatId: 'demo', clientMsgId: 'bad2', type: 'image', image: 'not-a-data-url' }, tokenA);
  }).then(function (r) {
    check('非法图片被校验拒绝', r.status === 400);

    return request(port, 'GET', '/v1/chat/sync?chatId=demo&since=0', null, tokenB);
  }).then(function (r) {
    check('另一用户增量同步可见消息', r.status === 200 && r.body.seq === 1 && r.body.messages.length === 1 && r.body.messages[0].text.indexOf('周末几点') >= 0);

    return request(port, 'POST', '/v1/chat/read', { chatId: 'demo', upToSeq: 1 }, tokenB);
  }).then(function (r) {
    check('已读游标可更新', r.status === 200 && r.body.readSeq === 1);

    return request(port, 'POST', '/v1/chat/messages', { chatId: 'demo', clientMsgId: 'poll-1', type: 'poll', question: '几点集合？', options: ['上午', '下午'] }, tokenB);
  }).then(function (r) {
    check('群投票消息可落库', r.status === 200 && r.body.message.type === 'poll' && r.body.message.options.length === 2);

    return request(port, 'POST', '/v1/chat/messages', { chatId: 'demo', clientMsgId: 'chain-1', type: 'chain', title: '周末核对价目表', note: '我带相机' }, tokenA);
  }).then(function (r) {
    check('群接龙消息可落库', r.status === 200 && r.body.message.type === 'chain' && r.body.message.title === '周末核对价目表');

    return request(port, 'GET', '/v1/chats', null, tokenA);
  }).then(function (r) {
    check('会话列表返回 demo', r.status === 200 && r.body.chats.some(function (c) { return c.chatId === 'demo'; }));

    return sseTest(port, tokenA, 'demo', function () {
      request(port, 'POST', '/v1/chat/messages', { chatId: 'demo', clientMsgId: 'sse-1', type: 'text', text: '通过实时流送达' }, tokenB);
    });
  }).then(function (ev) {
    check('SSE 实时流收到新消息事件', ev.event === 'message' && ev.chatId === 'demo' && ev.message.text === '通过实时流送达');

    var v1 = protocol.validateSend({ chatId: 'x', clientMsgId: 'y', type: 'poll', question: 'q', options: ['only-one'] });
    var v2 = protocol.validateSend({ chatId: 'x', clientMsgId: 'z', type: 'text', text: 'hi', replyTo: 'm-1' });
    check('协议层：单选项投票拒绝 / 引用字段接受', v1.ok === false && v2.ok === true && v2.value.replyTo === 'm-1');
  }).catch(function (e) {
    check('测试过程异常：' + e.message, false);
  }).then(function () {
    server.close();
    console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
    process.exit(failed === 0 ? 0 : 1);
  });
});
