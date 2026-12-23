#!/usr/bin/env node
/* 统一 APP 阶段 2 集成测试：内容安全（举报 / 拉黑 / 敏感词）与交易闭环（商家入驻 → 商品 → 下单 → 支付 → 发货 → 收货）
 * 真实 im-gateway（内存存储）+ DOM 桩
 * 用法：node tests/unified-market.test.js
 */
'use strict';

var fs = require('fs');
var http = require('http');
var path = require('path');
var vm = require('vm');
var gw = require(path.join(__dirname, '..', 'services/im-gateway/index.js'));
var CGCloud = require(path.join(__dirname, '..', 'apps/commongain/cloud.js'));

var ROOT = path.join(__dirname, '..');
var ADMIN = 'admin-market-test';

var passed = 0;
var failed = 0;
function check(name, cond) {
  if (cond) { passed += 1; console.log('  PASS  ' + name); }
  else { failed += 1; console.log('  FAIL  ' + name); }
}
function waitFor(fn, timeout) {
  var start = Date.now();
  return new Promise(function (resolve, reject) {
    (function tick() {
      if (fn()) return resolve(true);
      if (Date.now() - start > (timeout || 3000)) return reject(new Error('waitFor timeout'));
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
    confirm: function () { return true; }, scrollTo: function () {}, prompt: function () { return '广告引流'; },
    addEventListener: function () {}
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  return {
    ctx: ctx, appEl: appEl, store: store, session: session, toastEl: toastEl,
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
  console.log('\n统一 APP 阶段 2：内容安全 + 交易闭环（真实 im-gateway + DOM 桩）');
  var server = gw.createServer(undefined, { smsQuiet: true, adminToken: ADMIN });
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });
  var baseUrl = 'http://127.0.0.1:' + server.address().port;
  function admin(method, p, body) {
    return fetch(baseUrl + p, { method: method, headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); });
  }

  var ca = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });
  var cb = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });
  var A = await ca.authDevice({ deviceId: 'mk-a', name: '买家阿禾' });
  var B = await cb.authDevice({ deviceId: 'mk-b', name: '商家林间' });
  await ca.addFriend(B.user.userId);
  var chatId = (await ca.createChat({ type: 'direct', peerId: B.user.userId })).chat.chatId;

  /* B 先完成商家入驻（提交 → 管理员人工审核通过）并上架两个商品 */
  var applied = await cb.applyMerchant({ name: '林间手作', category: '手作文创', contact: '13800002222', description: '本地手作，每周发货一次' });
  await admin('POST', '/v1/admin/merchants/review', { merchantId: applied.merchant.merchantId, status: 'approved' });
  var egg = (await cb.createProduct({ name: '土鸡蛋 30 枚装', description: '农家散养', priceCents: 1500, stock: 5, unit: '盒' })).product;
  await cb.createProduct({ name: '手作香皂', description: '冷制皂', priceCents: 2500, stock: 3 });

  var s = createStub({ 'cg_app_cloud': JSON.stringify({ baseUrl: baseUrl, token: A.token, user: A.user }) });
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

  console.log('\n集市与交易闭环');
  s.click({ 'data-action': 'nav', 'data-page': 'market' });
  await waitFor(function () { return s.html().indexOf('土鸡蛋 30 枚装') >= 0; });
  check('在线集市显示已审核商家的在售商品与价格', s.html().indexOf('土鸡蛋 30 枚装') >= 0 && s.html().indexOf('林间手作') >= 0 && s.html().indexOf('¥15.00') >= 0);
  check('mock 支付通道在集市页明确标注“模拟支付测试通道、不产生真实扣款”', s.html().indexOf('模拟支付测试通道') >= 0 && s.html().indexOf('不产生任何真实扣款') >= 0);
  s.click({ 'data-action': 'open-product', 'data-id': egg.productId });
  check('商品详情页有下单表单与举报入口', s.html().indexOf('提交订单') >= 0 && s.html().indexOf('data-action="report-product"') >= 0);
  s.withValues({ 'order-qty': '2', 'order-name': '阿禾', 'order-phone': '13800001111', 'order-address': '九江市浔阳路 88 号', 'order-note': '周末送货' }, function () {
    s.click({ 'data-action': 'place-order', 'data-id': egg.productId });
  });
  await waitFor(function () { return s.html().indexOf('待支付') >= 0 && s.html().indexOf('我的订单') >= 0; });
  var myOrders = (await ca.orders()).orders;
  var orderId = myOrders[0].orderId;
  check('提交订单：进入我的订单，金额 = 单价 × 数量，库存扣减（5 → 3）', myOrders.length === 1 && myOrders[0].totalCents === 3000 && myOrders[0].status === 'pending_payment' && (await ca.products()).products.filter(function (p) { return p.productId === egg.productId; })[0].stock === 3);
  check('订单卡片显示收货信息与待支付操作按钮', s.html().indexOf('九江市浔阳路 88 号') >= 0 && s.html().indexOf('data-action="pay-order"') >= 0 && s.html().indexOf('data-action="cancel-order"') >= 0);

  s.click({ 'data-action': 'pay-order', 'data-id': orderId });
  await waitFor(function () { return s.html().indexOf('确认模拟支付（测试通道）') >= 0; });
  check('发起支付后出现“确认模拟支付（测试通道）”按钮', s.html().indexOf('确认模拟支付（测试通道）') >= 0);
  s.click({ 'data-action': 'mock-confirm', 'data-id': orderId });
  await waitFor(function () { return s.html().indexOf('已支付 · 待发货') >= 0; });
  check('确认模拟支付后订单变为已支付并显示测试通道交易号', s.html().indexOf('已支付 · 待发货') >= 0 && s.html().indexOf('模拟支付（测试通道）') >= 0 && s.html().indexOf('mock-pay-') >= 0);

  await cb.shipOrder(orderId, 'SF123456');
  s.click({ 'data-action': 'cloud-sync' });
  await waitFor(function () { return s.html().indexOf('已发货 · 待收货') >= 0; });
  check('商家发货后买家订单显示已发货与物流单号', s.html().indexOf('已发货 · 待收货') >= 0 && s.html().indexOf('SF123456') >= 0 && s.html().indexOf('data-action="confirm-order"') >= 0);
  s.click({ 'data-action': 'confirm-order', 'data-id': orderId });
  await waitFor(function () { return s.html().indexOf('已完成') >= 0; });
  check('买家确认收货后订单完成', s.html().indexOf('已完成') >= 0 && (await ca.orders()).orders[0].status === 'completed');

  /* 商家中心：B 的视角在服务端；用 A 的 stub 验证非商家看到入驻表单 */
  s.click({ 'data-action': 'nav', 'data-page': 'merchant' });
  check('未入驻用户打开商家中心看到入驻申请表单', s.html().indexOf('申请成为商家') >= 0 && s.html().indexOf('data-action="apply-merchant"') >= 0);
  s.click({ 'data-action': 'nav', 'data-page': 'life' });
  check('生活页有进入共盈集市的入口', s.html().indexOf('进入共盈集市') >= 0);

  console.log('\n内容安全（举报 / 拉黑 / 敏感词）');
  await cb.send({ chatId: chatId, clientMsgId: 'ad-1', type: 'text', text: '这是一条私聊广告，快来买' });
  s.click({ 'data-action': 'nav', 'data-page': 'chat' });
  s.click({ 'data-action': 'open-chat', 'data-id': chatId });
  await waitFor(function () { return s.html().indexOf('这是一条私聊广告') >= 0; });
  check('对方消息旁有“举报”按钮，私聊头部有“拉黑”按钮', s.html().indexOf('data-action="report-msg"') >= 0 && s.html().indexOf('data-action="block-peer"') >= 0);
  s.click({ 'data-action': 'report-msg', 'data-id': B.user.userId + ':ad-1' });
  await waitFor(function () { return s.toastEl.textContent.indexOf('已提交举报') >= 0; });
  check('举报消息成功并提示将人工审核', s.toastEl.textContent.indexOf('已提交举报') >= 0);
  var admReports = await admin('GET', '/v1/admin/reports?status=pending');
  check('审核后台出现该举报（含消息快照与举报人）', admReports.body.reports.length === 1 && admReports.body.reports[0].targetType === 'message' && admReports.body.reports[0].snapshot.text.indexOf('私聊广告') >= 0 && admReports.body.reports[0].reporterId === A.user.userId);

  s.withValues({ 'msg-input': '有需要加微信详聊' }, function () { s.click({ 'data-action': 'send', 'data-id': chatId }); });
  await waitFor(function () { return s.toastEl.textContent.indexOf('敏感词') >= 0; });
  check('界面发送含敏感词的消息被服务端拦截并提示', s.toastEl.textContent.indexOf('敏感词') >= 0);

  s.click({ 'data-action': 'block-peer', 'data-id': B.user.userId });
  await waitFor(function () { return s.html().indexOf('已拉黑 · 解除') >= 0; });
  check('拉黑后按钮变为“已拉黑 · 解除”', s.html().indexOf('已拉黑 · 解除') >= 0);
  var blockedErr = null;
  try { await cb.send({ chatId: chatId, clientMsgId: 'after-block', type: 'text', text: '还能发吗' }); } catch (e) { blockedErr = e; }
  check('被拉黑方继续发消息被服务端拒绝（403 blocked）', !!blockedErr && blockedErr.status === 403 && blockedErr.data && blockedErr.data.code === 'blocked');

  s.click({ 'data-action': 'nav', 'data-page': 'safety' });
  check('安全中心显示拉黑名单与我的举报', s.html().indexOf('安全中心') >= 0 && s.html().indexOf('商家林间') >= 0 && s.html().indexOf('我的举报（1）') >= 0);
  s.click({ 'data-action': 'unblock', 'data-id': B.user.userId });
  await waitFor(function () { return s.html().indexOf('没有拉黑的用户') >= 0; });
  check('安全中心可解除拉黑', s.html().indexOf('没有拉黑的用户') >= 0);

  /* 先退出在线账号关闭 SSE 长连接，再关服务器，避免 close 一直等待 */
  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  s.click({ 'data-action': 'cloud-logout' });
  s.click({ 'data-action': 'nav', 'data-page': 'market' });
  check('离线演示模式下打开集市显示诚实的“需连接在线服务”提示', s.html().indexOf('共盈集市') >= 0 && s.html().indexOf('需要连接在线服务') >= 0);
  s.click({ 'data-action': 'nav', 'data-page': 'safety' });
  check('离线演示模式下打开安全中心显示需在线提示', s.html().indexOf('安全中心') >= 0 && s.html().indexOf('连接在线服务并登录后可用') >= 0);
  await new Promise(function (r) { server.close(r); });
  console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
  process.exit(failed > 0 ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });