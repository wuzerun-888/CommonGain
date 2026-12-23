#!/usr/bin/env node
/* im-gateway P1 自测：短信验证码登录、好友、单聊/群聊、接龙/投票/撤回/公告、SSE、
 * SQLite 重启持久化、静态托管、CORS（零依赖，Node 18+）
 * 用法：node tests/im-gateway-p1.test.js
 */
'use strict';

var http = require('http');
var fs = require('fs');
var os = require('os');
var path = require('path');
var gw = require(path.join(__dirname, '..', 'services/im-gateway/index.js'));
var sqlite = require(path.join(__dirname, '..', 'services/im-gateway/sqlite-store.js'));

var passed = 0;
var failed = 0;
function check(name, cond) {
  if (cond) { passed += 1; console.log('  PASS  ' + name); }
  else { failed += 1; console.log('  FAIL  ' + name); }
}

function req(port, method, p, body, token) {
  var headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch('http://127.0.0.1:' + port + p, {
    method: method, headers: headers, body: body ? JSON.stringify(body) : undefined
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j, headers: r.headers }; });
  });
}

function rawGet(port, p) {
  return new Promise(function (resolve, reject) {
    http.get('http://127.0.0.1:' + port + p, function (res) {
      var buf = '';
      res.setEncoding('utf8');
      res.on('data', function (c) { buf += c; });
      res.on('end', function () { resolve({ status: res.statusCode, headers: res.headers, body: buf }); });
    }).on('error', reject);
  });
}

function listen(server) {
  return new Promise(function (resolve) { server.listen(0, '127.0.0.1', function () { resolve(server.address().port); }); });
}
function close(server) {
  return new Promise(function (resolve) { server.close(function () { resolve(); }); });
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function sseCollect(port, token, chatId, wantEvent, count) {
  return new Promise(function (resolve, reject) {
    var events = [];
    var req0 = http.get('http://127.0.0.1:' + port + '/v1/chat/stream?chatId=' + encodeURIComponent(chatId) + '&token=' + token, function (res) {
      var buf = '';
      res.setEncoding('utf8');
      res.on('data', function (chunk) {
        buf += chunk;
        var idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          var block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          var name = '';
          var data = '';
          block.split('\n').forEach(function (l) {
            if (l.indexOf('event: ') === 0) name = l.slice(7).trim();
            else if (l.indexOf('data: ') === 0) data += l.slice(6);
          });
          if (name === wantEvent && data) events.push(JSON.parse(data));
          if (events.length >= count) { req0.destroy(); resolve(events); }
        }
      });
      res.on('error', function () { /* 主动销毁 */ });
    });
    req0.on('error', function (e) { if (e.code !== 'ECONNRESET') reject(e); });
    setTimeout(function () { req0.destroy(); reject(new Error('sse timeout')); }, 3000);
  });
}

(async function main() {
  console.log('\nim-gateway P1 · 账号 / 好友 / 会话 / 消息');
  var server = gw.createServer(undefined, { smsQuiet: true, devExposeCode: true });
  var port = await listen(server);

  /* ---------- 短信验证码登录 ---------- */
  console.log('\n手机号验证码登录');
  var phone = '13800138000';
  var badPhone = await req(port, 'POST', '/v1/auth/sms/code', { phone: '12345' });
  check('非法手机号被拒绝', badPhone.status === 400);

  var codeRes = await req(port, 'POST', '/v1/auth/sms/code', { phone: phone });
  check('开发模式发送验证码并返回 devCode', codeRes.status === 200 && /^\d{6}$/.test(codeRes.body.devCode || '') && codeRes.body.ttl === 300);

  var resend = await req(port, 'POST', '/v1/auth/sms/code', { phone: phone });
  check('60 秒内重发被限流（429 + retryAfter）', resend.status === 429 && resend.body.retryAfter > 0);

  var wrongCode = codeRes.body.devCode === '000000' ? '111111' : '000000';
  var wrongRes = await req(port, 'POST', '/v1/auth/sms/login', { phone: phone, code: wrongCode });
  check('错误验证码被拒绝', wrongRes.status === 400);

  var smsLogin = await req(port, 'POST', '/v1/auth/sms/login', { phone: phone, code: codeRes.body.devCode, name: '手机用户' });
  check('正确验证码登录成功并返回脱敏手机号', smsLogin.status === 200 && typeof smsLogin.body.token === 'string' && smsLogin.body.user.phoneMasked === '138****8000' && smsLogin.body.user.name === '手机用户');
  var phoneToken = smsLogin.body.token;
  var phoneUser = smsLogin.body.user;

  var reused = await req(port, 'POST', '/v1/auth/sms/login', { phone: phone, code: codeRes.body.devCode });
  check('验证码一次性（用过即失效）', reused.status === 400);

  var me = await req(port, 'GET', '/v1/me', null, phoneToken);
  check('GET /v1/me 返回当前账号', me.status === 200 && me.body.user.userId === phoneUser.userId && me.body.user.phoneMasked === '138****8000');

  var rename = await req(port, 'POST', '/v1/me', { name: '改了昵称' }, phoneToken);
  check('可修改昵称', rename.status === 200 && rename.body.user.name === '改了昵称');
  var badRename = await req(port, 'POST', '/v1/me', { name: '' }, phoneToken);
  check('空昵称被拒绝', badRename.status === 400);

  /* ---------- 设备账号 + 好友 ---------- */
  console.log('\n设备账号与好友');
  var A = (await req(port, 'POST', '/v1/auth/device', { deviceId: 'p1-a', name: '阿禾' })).body;
  var B = (await req(port, 'POST', '/v1/auth/device', { deviceId: 'p1-b', name: '林间' })).body;
  var C = (await req(port, 'POST', '/v1/auth/device', { deviceId: 'p1-c', name: '小满' })).body;

  var addSelf = await req(port, 'POST', '/v1/friends', { userId: A.user.userId }, A.token);
  check('不能加自己为好友', addSelf.status === 400);
  var addGhost = await req(port, 'POST', '/v1/friends', { userId: 'u-nope' }, A.token);
  check('不存在的用户不能加好友', addGhost.status === 404);

  var addAB = await req(port, 'POST', '/v1/friends', { userId: B.user.userId }, A.token);
  check('A 添加 B 为好友成功', addAB.status === 200 && addAB.body.friend.userId === B.user.userId);
  var bFriends = await req(port, 'GET', '/v1/friends', null, B.token);
  check('好友关系双向生效', bFriends.status === 200 && bFriends.body.friends.some(function (f) { return f.userId === A.user.userId; }));

  var search = await req(port, 'GET', '/v1/users/search?q=' + encodeURIComponent('林间'), null, A.token);
  check('按昵称搜索用户（不含自己）', search.status === 200 && search.body.users.some(function (u) { return u.userId === B.user.userId; }) && !search.body.users.some(function (u) { return u.userId === A.user.userId; }));

  /* ---------- 会话 ---------- */
  console.log('\n单聊 / 群聊 / 权限');
  var directNotFriend = await req(port, 'POST', '/v1/chats', { type: 'direct', peerId: C.user.userId }, A.token);
  check('非好友不能发起私聊（403）', directNotFriend.status === 403);

  var direct = await req(port, 'POST', '/v1/chats', { type: 'direct', peerId: B.user.userId }, A.token);
  var dChat = direct.body.chat;
  check('好友之间创建私聊', direct.status === 200 && dChat.type === 'direct' && dChat.members.length === 2 && dChat.memberNames[B.user.userId] === '林间');
  var directAgain = await req(port, 'POST', '/v1/chats', { type: 'direct', peerId: B.user.userId }, A.token);
  check('重复发起私聊返回同一会话', directAgain.status === 200 && directAgain.body.chat.chatId === dChat.chatId);

  var bChats = await req(port, 'GET', '/v1/chats', null, B.token);
  check('B 的会话列表包含该私聊', bChats.status === 200 && bChats.body.chats.some(function (c) { return c.chatId === dChat.chatId; }));
  var cChats = await req(port, 'GET', '/v1/chats', null, C.token);
  check('非成员 C 看不到该私聊', cChats.status === 200 && !cChats.body.chats.some(function (c) { return c.chatId === dChat.chatId; }));

  var noName = await req(port, 'POST', '/v1/chats', { type: 'group', name: '' }, A.token);
  check('群名称为空被拒绝', noName.status === 400);
  var group = await req(port, 'POST', '/v1/chats', { type: 'group', name: '周末核对价目表', memberIds: [B.user.userId, C.user.userId, 'u-ghost'] }, A.token);
  var gChat = group.body.chat;
  check('创建群聊（过滤不存在成员）', group.status === 200 && gChat.type === 'group' && gChat.members.length === 3);

  /* ---------- 消息 ---------- */
  console.log('\n消息 / 同步 / 权限 / 已读');
  var outsiderSend = await req(port, 'POST', '/v1/chat/messages', { chatId: dChat.chatId, clientMsgId: 'x-1', type: 'text', text: '我不在会话里' }, C.token);
  check('非成员不能发消息（403）', outsiderSend.status === 403);
  var outsiderSync = await req(port, 'GET', '/v1/chat/sync?chatId=' + dChat.chatId + '&since=0', null, C.token);
  check('非成员不能拉取会话消息（403）', outsiderSync.status === 403);

  var m1 = await req(port, 'POST', '/v1/chat/messages', { chatId: dChat.chatId, clientMsgId: 'a-1', type: 'text', text: '周末有空一起去看看吗' }, A.token);
  check('A 在私聊发消息', m1.status === 200 && m1.body.message.from === A.user.userId && m1.body.message.fromName === '阿禾' && m1.body.message.seq === 1);

  var bSync = await req(port, 'GET', '/v1/chat/sync?chatId=' + dChat.chatId + '&since=0', null, B.token);
  check('B 增量同步拿到消息', bSync.status === 200 && bSync.body.messages.length === 1 && bSync.body.messages[0].text.indexOf('周末有空') >= 0);
  var bSync2 = await req(port, 'GET', '/v1/chat/sync?chatId=' + dChat.chatId + '&since=1', null, B.token);
  check('since 游标增量（无新消息）', bSync2.status === 200 && bSync2.body.messages.length === 0);

  var bRead = await req(port, 'POST', '/v1/chat/read', { chatId: dChat.chatId, upToSeq: 1 }, B.token);
  check('B 更新已读游标', bRead.status === 200 && bRead.body.readSeq === 1);
  var aChats = await req(port, 'GET', '/v1/chats', null, A.token);
  var dView = aChats.body.chats.filter(function (c) { return c.chatId === dChat.chatId; })[0];
  check('会话列表返回成员已读游标与 memberNames', dView && dView.reads[B.user.userId] === 1 && dView.memberNames[A.user.userId] === '阿禾');

  /* ---------- 接龙 / 投票 / 撤回 / 公告 ---------- */
  console.log('\n接龙 / 投票 / 撤回 / 群公告');
  var chain = await req(port, 'POST', '/v1/chat/messages', { chatId: gChat.chatId, clientMsgId: 'ch-1', type: 'chain', title: '周末一起去核对价目表', note: '我带相机' }, A.token);
  check('发起群接龙自动带发起人条目', chain.status === 200 && chain.body.message.items.length === 1 && chain.body.message.items[0].userId === A.user.userId && chain.body.message.items[0].note === '我带相机');
  var joinB = await req(port, 'POST', '/v1/chat/update', { chatId: gChat.chatId, clientMsgId: 'ch-1', action: 'chain-join' }, B.token);
  check('B 接龙成功', joinB.status === 200 && joinB.body.message.items.length === 2);
  var joinB2 = await req(port, 'POST', '/v1/chat/update', { chatId: gChat.chatId, clientMsgId: 'ch-1', action: 'chain-join' }, B.token);
  check('同一人重复接龙被拒绝（409）', joinB2.status === 409);

  var poll = await req(port, 'POST', '/v1/chat/messages', { chatId: gChat.chatId, clientMsgId: 'pl-1', type: 'poll', question: '周末几点集合？', options: ['上午 9 点', '下午 3 点'] }, A.token);
  check('发起群投票', poll.status === 200 && poll.body.message.options.length === 2);
  var voteB = await req(port, 'POST', '/v1/chat/update', { chatId: gChat.chatId, clientMsgId: 'pl-1', action: 'poll-vote', optId: 'o1' }, B.token);
  check('B 投 o1', voteB.status === 200 && voteB.body.message.options[0].votes.indexOf(B.user.userId) >= 0);
  var voteB2 = await req(port, 'POST', '/v1/chat/update', { chatId: gChat.chatId, clientMsgId: 'pl-1', action: 'poll-vote', optId: 'o1' }, B.token);
  check('重复投同一选项被拒绝（409）', voteB2.status === 409);
  var voteB3 = await req(port, 'POST', '/v1/chat/update', { chatId: gChat.chatId, clientMsgId: 'pl-1', action: 'poll-vote', optId: 'o2' }, B.token);
  check('B 改票到 o2（一人一票）', voteB3.status === 200 && voteB3.body.message.options[0].votes.length === 0 && voteB3.body.message.options[1].votes.indexOf(B.user.userId) >= 0);
  var voteBad = await req(port, 'POST', '/v1/chat/update', { chatId: gChat.chatId, clientMsgId: 'pl-1', action: 'poll-vote', optId: 'o9' }, B.token);
  check('投不存在的选项被拒绝（409）', voteBad.status === 409);

  var recallOther = await req(port, 'POST', '/v1/chat/recall', { chatId: dChat.chatId, clientMsgId: 'a-1' }, B.token);
  check('不能撤回别人的消息（404）', recallOther.status === 404);
  var recallOwn = await req(port, 'POST', '/v1/chat/recall', { chatId: dChat.chatId, clientMsgId: 'a-1' }, A.token);
  check('A 撤回自己的消息', recallOwn.status === 200 && recallOwn.body.message.recalled === true && recallOwn.body.message.text === '');

  var notice = await req(port, 'POST', '/v1/chats/notice', { chatId: gChat.chatId, notice: '新公告：周末核对价目表，不发广告' }, B.token);
  check('B 更新群公告', notice.status === 200 && notice.body.chat.notice.indexOf('周末核对价目表') >= 0);
  var cChats2 = await req(port, 'GET', '/v1/chats', null, C.token);
  check('群成员 C 看到新公告', cChats2.body.chats.some(function (c) { return c.chatId === gChat.chatId && c.notice.indexOf('新公告') >= 0; }));
  var outsiderNotice = await req(port, 'POST', '/v1/chats/notice', { chatId: gChat.chatId, notice: '外人改公告' }, (await req(port, 'POST', '/v1/auth/device', { deviceId: 'p1-d', name: '路人' })).body.token);
  check('非成员不能改群公告（403）', outsiderNotice.status === 403);

  /* ---------- SSE ---------- */
  console.log('\nSSE 实时推送');
  var ssePromise = sseCollect(port, B.token, gChat.chatId, 'message', 1);
  await sleep(150);
  await req(port, 'POST', '/v1/chat/messages', { chatId: gChat.chatId, clientMsgId: 'sse-1', type: 'text', text: '通过实时流送达' }, A.token);
  var evs = await ssePromise;
  check('群成员 SSE 收到新消息事件', evs.length === 1 && evs[0].message.text === '通过实时流送达' && evs[0].chatId === gChat.chatId);

  var updPromise = sseCollect(port, A.token, gChat.chatId, 'message_update', 1);
  await sleep(150);
  await req(port, 'POST', '/v1/chat/update', { chatId: gChat.chatId, clientMsgId: 'pl-1', action: 'poll-vote', optId: 'o1' }, C.token);
  var upd = await updPromise;
  check('SSE 收到 message_update（投票变化）', upd.length === 1 && upd[0].message.options[0].votes.indexOf(C.user.userId) >= 0);

  var noticePromise = sseCollect(port, C.token, gChat.chatId, 'chat_update', 1);
  await sleep(150);
  await req(port, 'POST', '/v1/chats/notice', { chatId: gChat.chatId, notice: '第二次公告' }, A.token);
  var cu = await noticePromise;
  check('SSE 收到 chat_update（群公告）', cu.length === 1 && cu[0].chat.notice === '第二次公告');

  /* ---------- 通用响应头 ---------- */
  console.log('\nCORS 与健康检查');
  var health = await rawGet(port, '/healthz');
  check('healthz 返回存储类型与 CORS 头', health.status === 200 && JSON.parse(health.body).ok === true && health.headers['access-control-allow-origin'] === '*');

  await close(server);

  /* ---------- SQLite 持久化 ---------- */
  console.log('\nSQLite 持久化（重启不丢数据）');
  if (!sqlite.sqliteAvailable()) {
    console.log('  SKIP  当前 Node 版本不支持 node:sqlite（需要 ≥ 22.5）');
  } else {
    var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-gw-'));
    var dbPath = path.join(tmpDir, 'gateway.db');
    var store1 = new sqlite.SqliteStore(dbPath);
    var s1 = gw.createServer(store1, { smsQuiet: true, devExposeCode: true });
    var p1 = await listen(s1);

    var PA = (await req(p1, 'POST', '/v1/auth/device', { deviceId: 'sql-a', name: '持久阿禾' })).body;
    var PB = (await req(p1, 'POST', '/v1/auth/device', { deviceId: 'sql-b', name: '持久林间' })).body;
    await req(p1, 'POST', '/v1/friends', { userId: PB.user.userId }, PA.token);
    var sqlDirect = (await req(p1, 'POST', '/v1/chats', { type: 'direct', peerId: PB.user.userId }, PA.token)).body.chat;
    var sqlMsg = await req(p1, 'POST', '/v1/chat/messages', { chatId: sqlDirect.chatId, clientMsgId: 'persist-1', type: 'text', text: '重启后还在吗' }, PA.token);
    await req(p1, 'POST', '/v1/chat/read', { chatId: sqlDirect.chatId, upToSeq: sqlMsg.body.seq }, PB.token);
    var sqlPoll = await req(p1, 'POST', '/v1/chat/messages', { chatId: sqlDirect.chatId, clientMsgId: 'persist-2', type: 'poll', question: '留得住？', options: ['能', '不能'] }, PA.token);
    await req(p1, 'POST', '/v1/chat/update', { chatId: sqlDirect.chatId, clientMsgId: 'persist-2', action: 'poll-vote', optId: 'o1' }, PB.token);
    await req(p1, 'POST', '/v1/chats/notice', { chatId: sqlDirect.chatId, notice: '重启前的公告' }, PA.token);
    var sqlPhoneCode = await req(p1, 'POST', '/v1/auth/sms/code', { phone: '13900139000' });
    var sqlPhoneLogin = await req(p1, 'POST', '/v1/auth/sms/login', { phone: '13900139000', code: sqlPhoneCode.body.devCode, name: '手机持久' });

    var h1 = await req(p1, 'GET', '/healthz');
    check('默认持久化存储报告 sqlite', h1.body.storage === 'sqlite');
    var seqBefore = sqlPoll.body.seq;

    await close(s1);
    store1.close();

    var store2 = new sqlite.SqliteStore(dbPath);
    var s2 = gw.createServer(store2);
    var p2 = await listen(s2);

    var meAfter = await req(p2, 'GET', '/v1/me', null, PA.token);
    check('重启后旧令牌仍有效', meAfter.status === 200 && meAfter.body.user.name === '持久阿禾');
    var friendsAfter = await req(p2, 'GET', '/v1/friends', null, PA.token);
    check('重启后好友关系还在', friendsAfter.body.friends.some(function (f) { return f.userId === PB.user.userId; }));
    var chatsAfter = await req(p2, 'GET', '/v1/chats', null, PA.token);
    var dAfter = chatsAfter.body.chats.filter(function (c) { return c.chatId === sqlDirect.chatId; })[0];
    check('重启后会话、公告、已读游标还在', !!dAfter && dAfter.notice === '重启前的公告' && dAfter.reads[PB.user.userId] >= sqlMsg.body.seq);
    var syncAfter = await req(p2, 'GET', '/v1/chat/sync?chatId=' + sqlDirect.chatId + '&since=0', null, PB.token);
    check('重启后历史消息完整（文本 + 投票改票结果）', syncAfter.body.messages.length === 2 && syncAfter.body.messages[0].text === '重启后还在吗' && syncAfter.body.messages[1].options[0].votes.indexOf(PB.user.userId) >= 0);
    var phoneMe = await req(p2, 'GET', '/v1/me', null, sqlPhoneLogin.body.token);
    check('重启后手机号账号仍有效', phoneMe.status === 200 && phoneMe.body.user.phoneMasked === '139****9000');
    var nextMsg = await req(p2, 'POST', '/v1/chat/messages', { chatId: sqlDirect.chatId, clientMsgId: 'persist-3', type: 'text', text: '新消息' }, PA.token);
    check('重启后消息序号继续递增（不复用）', nextMsg.status === 200 && nextMsg.body.seq > seqBefore);
    var dupAfter = await req(p2, 'POST', '/v1/chat/messages', { chatId: sqlDirect.chatId, clientMsgId: 'persist-1', type: 'text', text: '重启后还在吗' }, PA.token);
    check('重启后幂等去重仍然生效', dupAfter.status === 200 && dupAfter.body.duplicate === true && dupAfter.body.seq === sqlMsg.body.seq);

    await close(s2);
    store2.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  /* ---------- 静态托管 ---------- */
  console.log('\n同源静态托管（webRoot）');
  var webDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-web-'));
  fs.writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><h1>共盈</h1>');
  fs.writeFileSync(path.join(webDir, 'app.js'), 'console.log(1);');
  var s3 = gw.createServer(undefined, { webRoot: webDir, smsQuiet: true });
  var p3 = await listen(s3);
  var idx = await rawGet(p3, '/');
  check('GET / 返回 index.html', idx.status === 200 && idx.body.indexOf('共盈') >= 0 && /text\/html/.test(idx.headers['content-type']));
  var js = await rawGet(p3, '/app.js');
  check('GET /app.js 返回 JS 与正确类型', js.status === 200 && /javascript/.test(js.headers['content-type']));
  var trav = await rawGet(p3, '/..%2f..%2fetc%2fpasswd');
  check('路径穿越被拒绝（403/404）', trav.status === 403 || trav.status === 404);
  var missing = await rawGet(p3, '/nope.html');
  check('不存在的静态文件返回 404', missing.status === 404);
  var api = await rawGet(p3, '/v1/me');
  check('/v1 接口优先于静态托管（未带令牌 401）', api.status === 401);
  await close(s3);
  fs.rmSync(webDir, { recursive: true, force: true });

  console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
  if (failed > 0) process.exit(1);
})().catch(function (e) {
  console.error(e);
  process.exit(1);
});