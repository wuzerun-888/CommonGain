#!/usr/bin/env node
/* 在线客户端（apps/commongain/cloud.js）对接真实 im-gateway 的端到端自测（零依赖）
 * 覆盖：健康检查、设备/手机验证码登录、好友、单聊/群聊、发送、SSE 实时、已读、投票改票、撤回、错误码
 * 用法：node tests/online-client.test.js
 */
'use strict';

var http = require('http');
var path = require('path');
var gw = require(path.join(__dirname, '..', 'services/im-gateway/index.js'));
var CGCloud = require(path.join(__dirname, '..', 'apps/commongain/cloud.js'));

var passed = 0;
var failed = 0;
function check(name, cond) {
  if (cond) { passed += 1; console.log('  PASS  ' + name); }
  else { failed += 1; console.log('  FAIL  ' + name); }
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function waitFor(fn, timeout) {
  var start = Date.now();
  return new Promise(function (resolve, reject) {
    (function tick() {
      if (fn()) return resolve(true);
      if (Date.now() - start > (timeout || 2000)) return reject(new Error('waitFor timeout'));
      setTimeout(tick, 30);
    })();
  });
}

/* 极简 EventSource 垫片：浏览器里用原生 EventSource，Node 测试里用 http.get 解析 SSE */
function NodeEventSource(url) {
  var self = this;
  this.handlers = {};
  this.req = http.get(url, function (res) {
    self.res = res;
    var buf = '';
    res.setEncoding('utf8');
    res.on('data', function (chunk) {
      buf += chunk;
      var idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        var block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        var name = 'message';
        var data = '';
        block.split('\n').forEach(function (line) {
          if (line.indexOf('event: ') === 0) name = line.slice(7).trim();
          else if (line.indexOf('data: ') === 0) data += line.slice(6);
        });
        if (!data) continue;
        (self.handlers[name] || []).forEach(function (fn) { fn({ data: data }); });
      }
    });
    res.on('error', function () { /* 主动关闭 */ });
  });
  this.req.on('error', function () { /* 主动关闭 */ });
}
NodeEventSource.prototype.addEventListener = function (name, fn) {
  (this.handlers[name] = this.handlers[name] || []).push(fn);
};
NodeEventSource.prototype.close = function () {
  try { if (this.res) this.res.destroy(); } catch (e) { /* 忽略 */ }
  try { this.req.destroy(); } catch (e) { /* 忽略 */ }
};

(async function main() {
  var server = gw.createServer(undefined, { smsQuiet: true, devExposeCode: true });
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });
  var baseUrl = 'http://127.0.0.1:' + server.address().port;

  console.log('\n在线客户端 CGCloud × im-gateway');
  var A = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch, EventSource: NodeEventSource });
  var B = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });

  var health = await A.health();
  check('health() 返回 ok 与协议版本', health.ok === true && health.protocol === 1 && health.storage === 'memory');

  var ra = await A.authDevice({ deviceId: 'oc-a', name: '阿禾' });
  var rb = await B.authDevice({ deviceId: 'oc-b', name: '林间' });
  check('设备登录自动写入 token', A.hasToken() && B.hasToken() && ra.user.userId !== rb.user.userId && A.getToken() === ra.token);
  check('me() 返回当前用户', (await A.me()).user.userId === ra.user.userId);

  var addRes = await A.addFriend(rb.user.userId);
  check('addFriend() 添加好友', addRes.friend && addRes.friend.userId === rb.user.userId);
  var bFriends = await B.friends();
  check('好友关系双向可见', bFriends.friends.some(function (f) { return f.userId === ra.user.userId; }));
  var found = await A.searchUsers('林间');
  check('searchUsers() 按昵称找到 B', found.users.some(function (u) { return u.userId === rb.user.userId; }));

  var direct = await A.createChat({ type: 'direct', peerId: rb.user.userId });
  var chatId = direct.chat.chatId;
  check('createChat() 建私聊', direct.chat.type === 'direct' && direct.chat.memberNames[rb.user.userId] === '林间');

  var events = [];
  var readyResolve;
  var ready = new Promise(function (res) { readyResolve = res; });
  var es = A.subscribe({
    chatId: chatId,
    onEvent: function (name, data) {
      events.push({ name: name, data: data });
      if (name === 'ready') readyResolve();
    }
  });
  check('subscribe() 返回可关闭的 SSE 连接', !!es && typeof es.close === 'function');
  await ready;
  check('SSE ready 事件到达', events.some(function (e) { return e.name === 'ready'; }));

  var sent = await A.send({ chatId: chatId, clientMsgId: 'oc-1', type: 'text', text: '你好，在线吗' });
  check('send() 返回带 seq 的消息', sent.seq === 1 && sent.message.text === '你好，在线吗');
  await waitFor(function () { return events.some(function (e) { return e.name === 'message' && e.data.message.clientMsgId === 'oc-1'; }); });
  check('SSE 实时收到新消息事件', true);

  var dup = await A.send({ chatId: chatId, clientMsgId: 'oc-1', type: 'text', text: '你好，在线吗' });
  check('同 clientMsgId 重发幂等', dup.duplicate === true && dup.seq === 1);

  var bSync = await B.sync(chatId, 0);
  check('B.sync() 增量拉取到消息', bSync.messages.length === 1 && bSync.messages[0].text === '你好，在线吗' && bSync.messages[0].fromName === '阿禾');
  var bRead = await B.markRead(chatId, sent.seq);
  check('B.markRead() 更新已读游标', bRead.readSeq === 1);
  var bChats = await B.chats();
  var bView = bChats.chats.filter(function (c) { return c.chatId === chatId; })[0];
  check('chats() 返回 reads 与 memberNames', bView && bView.reads[rb.user.userId] === 1 && bView.memberNames[ra.user.userId] === '阿禾');

  var poll = await A.send({ chatId: chatId, clientMsgId: 'oc-2', type: 'poll', question: '周末几点集合？', options: ['上午', '下午'] });
  check('发送投票消息', poll.message.type === 'poll' && poll.message.options.length === 2);
  var voted = await B.update({ chatId: chatId, clientMsgId: 'oc-2', action: 'poll-vote', optId: 'o2' });
  check('update() 投票成功', voted.message.options[1].votes.indexOf(rb.user.userId) >= 0);
  var voteErr = null;
  try { await B.update({ chatId: chatId, clientMsgId: 'oc-2', action: 'poll-vote', optId: 'o2' }); } catch (e) { voteErr = e; }
  check('重复投票抛出 409 错误（带 status）', !!voteErr && voteErr.status === 409);

  var chain = await A.send({ chatId: chatId, clientMsgId: 'oc-3', type: 'chain', title: '核对价目表', note: '我带本子' });
  var joined = await B.update({ chatId: chatId, clientMsgId: 'oc-3', action: 'chain-join' });
  check('update() 接龙成功', chain.message.items.length === 1 && joined.message.items.length === 2);

  var recalled = await A.recall(chatId, 'oc-1');
  check('recall() 撤回自己的消息', recalled.message.recalled === true && recalled.message.text === '');
  var recallErr = null;
  try { await B.recall(chatId, 'oc-1'); } catch (e) { recallErr = e; }
  check('recall() 撤回他人消息报错', !!recallErr && recallErr.status === 404);

  var group = await A.createChat({ type: 'group', name: '在线测试群', memberIds: [rb.user.userId] });
  check('createChat() 建群聊', group.chat.type === 'group' && group.chat.members.length === 2);
  var notice = await A.setNotice(group.chat.chatId, '群公告：请文明发言');
  check('setNotice() 更新群公告', notice.chat.notice === '群公告：请文明发言');
  var renamed = await A.rename('阿禾改名');
  check('rename() 修改昵称', renamed.user.name === '阿禾改名');

  var codeRes = await A.smsCode('13800138000');
  check('smsCode() 返回 devCode（开发模式）', /^\d{6}$/.test(codeRes.devCode || ''));
  var smsLogin = await A.smsLogin({ phone: '13800138000', code: codeRes.devCode, name: '手机阿禾' });
  check('smsLogin() 登录成功并写入 token', smsLogin.user.phoneMasked === '138****8000' && A.getToken() === smsLogin.token);

  var Z = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });
  Z.setToken('invalid-token-0123456789abcdef');
  var unauthErr = null;
  try { await Z.me(); } catch (e) { unauthErr = e; }
  check('无效 token 抛出 401', !!unauthErr && unauthErr.status === 401);

  var wrongFriendErr = null;
  try { await B.createChat({ type: 'direct', peerId: 'u-nobody' }); } catch (e) { wrongFriendErr = e; }
  check('给不存在用户发私聊抛出 404', !!wrongFriendErr && wrongFriendErr.status === 404);

  es.close();
  await new Promise(function (r) { server.close(r); });

  console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
  if (failed > 0) process.exit(1);
})().catch(function (e) { console.error(e); process.exit(1); });