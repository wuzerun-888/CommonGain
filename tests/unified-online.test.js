#!/usr/bin/env node
/* 统一 APP 在线模式集成测试：真实 im-gateway（内存存储）+ DOM 桩
 * 覆盖：自动连上在线服务、好友/会话拉取入缓存、在线发送、SSE 实时接收、演示身份锁定、退出回离线
 * 用法：node tests/unified-online.test.js
 */
'use strict';

var fs = require('fs');
var http = require('http');
var path = require('path');
var vm = require('vm');
var gw = require(path.join(__dirname, '..', 'services/im-gateway/index.js'));
var CGCloud = require(path.join(__dirname, '..', 'apps/commongain/cloud.js'));

var ROOT = path.join(__dirname, '..');
var APP_DIR = path.join(ROOT, 'apps/commongain');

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
      if (Date.now() - start > (timeout || 2500)) return reject(new Error('waitFor timeout'));
      setTimeout(tick, 30);
    })();
  });
}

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

function createStub(seedStore) {
  var store = Object.assign({}, seedStore || {});
  var appEl = { innerHTML: '', listeners: {}, addEventListener: function (type, fn) { this.listeners[type] = fn; } };
  var toastEl = { classList: { add: function () {}, remove: function () {} }, setAttribute: function () {}, textContent: '' };
  var document = {
    getElementById: function (id) {
      if (id === 'app') return appEl;
      if (id === 'toast') return toastEl;
      return null;
    },
    addEventListener: function () {},
    querySelectorAll: function () { return []; },
    createElement: function () { return { classList: { add: function () {}, remove: function () {} }, setAttribute: function () {}, style: {}, textContent: '' }; },
    body: { appendChild: function () {}, removeChild: function () {} }
  };
  var session = {};
  var sessionStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(session, k) ? session[k] : null; },
    setItem: function (k, v) { session[k] = String(v); }
  };
  var localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); },
    removeItem: function (k) { delete store[k]; }
  };
  function FakeBroadcastChannel(name) { this.name = name; this.onmessage = null; this.sent = []; }
  FakeBroadcastChannel.prototype.postMessage = function (msg) { this.sent.push(msg); };
  function FakeFileReader() {}
  FakeFileReader.prototype.readAsDataURL = function () { this.result = 'data:image/png;base64,BBBB'; if (this.onload) this.onload(); };

  var ctx = {
    console: console, Date: Date, Math: Math, JSON: JSON, Promise: Promise,
    setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
    localStorage: localStorage, sessionStorage: sessionStorage, document: document,
    BroadcastChannel: FakeBroadcastChannel, FileReader: FakeFileReader, EventSource: NodeEventSource,
    fetch: function (url, opts) { return fetch(url, opts); },
    location: { protocol: 'http:', hostname: '127.0.0.1' },
    confirm: function () { return true; }, scrollTo: function () {}, prompt: function () { return '测试者'; },
    addEventListener: function () {}
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  return {
    ctx: ctx, appEl: appEl, store: store, session: session,
    html: function () { return appEl.innerHTML; },
    load: function (files) {
      files.forEach(function (f) {
        var abs = path.resolve(ROOT, f);
        vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: f });
      });
    },
    click: function (attrs) {
      var el = { getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; } };
      appEl.listeners.click({ target: { closest: function () { return el; } } });
    },
    withValues: function (vals, fn) {
      var orig = ctx.document.getElementById;
      ctx.document.getElementById = function (id) {
        if (id === 'app') return appEl;
        if (id === 'toast') return toastEl;
        if (Object.prototype.hasOwnProperty.call(vals, id)) return { value: vals[id] };
        return orig(id);
      };
      try { fn(); } finally { ctx.document.getElementById = orig; }
    }
  };
}

(async function main() {
  console.log('\n统一 APP 在线模式（真实 im-gateway + DOM 桩）');
  var server = gw.createServer(undefined, { smsQuiet: true, devExposeCode: true });
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });
  var baseUrl = 'http://127.0.0.1:' + server.address().port;

  var ca = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });
  var cb = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });
  var A = await ca.authDevice({ deviceId: 'uo-a', name: '在线阿禾' });
  var B = await cb.authDevice({ deviceId: 'uo-b', name: '在线林间' });
  await ca.addFriend(B.user.userId);
  var direct = await ca.createChat({ type: 'direct', peerId: B.user.userId });
  var chatId = direct.chat.chatId;
  await cb.send({ chatId: chatId, clientMsgId: 'pre-1', type: 'text', text: '来自林间的问候' });

  var s = createStub({
    'cg_app_cloud': JSON.stringify({ baseUrl: baseUrl, token: A.token, user: A.user })
  });
  s.load([
    'apps/commongain/app.config.js',
    'apps/commongain/app-kit.js',
    'apps/commongain/common-gain.js',
    'apps/commongain/seed.js',
    'apps/commongain/media-store.js',
    'apps/commongain/cloud.js',
    'apps/commongain/app.js'
  ]);

  await waitFor(function () { return s.html().indexOf('在线 · P1') >= 0; });
  check('启动后自动连上在线服务并进入在线态', s.html().indexOf('在线 · P1') >= 0 && s.html().indexOf('当前身份：在线阿禾') >= 0);
  check('拉取好友与服务端会话进入本机缓存', s.store.cg_app_state.indexOf('来自林间的问候') >= 0 && s.store.cg_app_state.indexOf('"cloud":true') >= 0 && s.store.cg_app_state.indexOf('在线林间') >= 0);

  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  check('我的页显示在线账号与退出入口', s.html().indexOf('退出在线账号') >= 0 && s.html().indexOf('在线账号') >= 0 && s.html().indexOf(A.user.userId) >= 0);
  check('在线时锁定演示身份切换', s.html().indexOf('data-action="switch-actor"') < 0 && s.html().indexOf('不支持切换演示身份') >= 0);
  s.click({ 'data-action': 'switch-actor', 'data-id': 'ahe' });
  check('点击演示身份无效（仍是在线账号）', s.html().indexOf('当前身份：在线阿禾') >= 0 && !s.session['cg_app_actor']);

  s.click({ 'data-action': 'nav', 'data-page': 'chat' });
  check('会话列表显示在线私聊且隐藏本机演示会话', s.html().indexOf('在线林间') >= 0 && s.html().indexOf('共盈生活·共建群') < 0);
  s.click({ 'data-action': 'open-chat', 'data-id': chatId });
  check('打开在线会话可见缓存消息', s.html().indexOf('来自林间的问候') >= 0 && s.html().indexOf('（在线）') >= 0);

  s.withValues({ 'msg-input': '在线发送测试消息' }, function () {
    s.click({ 'data-action': 'send', 'data-id': chatId });
  });
  await waitFor(function () { return s.html().indexOf('在线发送测试消息') >= 0; });
  check('在线发送：界面出现消息', s.html().indexOf('在线发送测试消息') >= 0);
  var synced = await cb.sync(chatId, 0);
  check('在线发送：服务端收到且署名正确', synced.messages.some(function (m) { return m.text === '在线发送测试消息' && m.from === A.user.userId; }));

  await cb.send({ chatId: chatId, clientMsgId: 'sse-live-1', type: 'text', text: 'SSE 实时推送来的消息' });
  await waitFor(function () { return s.html().indexOf('SSE 实时推送来的消息') >= 0; });
  check('SSE 实时接收对方消息并刷新界面', s.html().indexOf('SSE 实时推送来的消息') >= 0 && s.html().indexOf('msg-other') >= 0);

  await cb.send({ chatId: chatId, clientMsgId: 'sse-poll-1', type: 'poll', question: '周末几点集合？', options: ['上午', '下午'] });
  await waitFor(function () { return s.html().indexOf('周末几点集合？') >= 0; });
  s.click({ 'data-action': 'vote-poll', 'data-id': (B.user.userId + ':sse-poll-1'), 'data-opt': 'o1' });
  await waitFor(function () { return s.html().indexOf('上午 ✓') >= 0; });
  var afterVote = await cb.sync(chatId, 0);
  var pollMsg = afterVote.messages.filter(function (m) { return m.clientMsgId === 'sse-poll-1'; })[0];
  check('在线投票：服务端记录 A 的一票', pollMsg && pollMsg.options[0].votes.indexOf(A.user.userId) >= 0);

  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  s.click({ 'data-action': 'cloud-logout' });
  check('退出在线账号回到离线演示', s.html().indexOf('当前为离线演示') >= 0 && s.html().indexOf('原型 · 离线演示') >= 0);
  s.click({ 'data-action': 'nav', 'data-page': 'chat' });
  check('退出后本机演示会话恢复可见', s.html().indexOf('共盈生活·共建群') >= 0);

  await new Promise(function (r) { server.close(r); });

  console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
  if (failed > 0) process.exit(1);
})().catch(function (e) { console.error(e); process.exit(1); });