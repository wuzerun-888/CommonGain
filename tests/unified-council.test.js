#!/usr/bin/env node
/* 统一 APP 阶段 3 集成测试：在线成员资格编号 + 在线议事（服务端提案 / 讨论 / 一人一票，可改票）
 * 真实 im-gateway（内存存储）+ DOM 桩
 * 用法：node tests/unified-council.test.js
 */
'use strict';

var fs = require('fs');
var http = require('http');
var path = require('path');
var vm = require('vm');
var gw = require(path.join(__dirname, '..', 'services/im-gateway/index.js'));
var CGCloud = require(path.join(__dirname, '..', 'apps/commongain/cloud.js'));

var ROOT = path.join(__dirname, '..');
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
NodeEventSource.prototype.addEventListener = function (name, fn) { (this.handlers[name] = this.handlers[name] || []).push(fn); };
NodeEventSource.prototype.close = function () {
  try { if (this.res) this.res.destroy(); } catch (e) { /* 忽略 */ }
  try { this.req.destroy(); } catch (e) { /* 忽略 */ }
};
function createStub(seedStore) {
  var store = Object.assign({}, seedStore || {});
  var appEl = { innerHTML: '', listeners: {}, addEventListener: function (type, fn) { this.listeners[type] = fn; } };
  var toastEl = { classList: { add: function () {}, remove: function () {} }, setAttribute: function () {}, textContent: '' };
  var document = {
    getElementById: function (id) { return id === 'app' ? appEl : (id === 'toast' ? toastEl : null); },
    addEventListener: function () {}, querySelectorAll: function () { return []; },
    createElement: function () { return { classList: { add: function () {}, remove: function () {} }, setAttribute: function () {}, style: {}, textContent: '' }; },
    body: { appendChild: function () {}, removeChild: function () {} }
  };
  var session = {};
  var sessionStorage = { getItem: function (k) { return Object.prototype.hasOwnProperty.call(session, k) ? session[k] : null; }, setItem: function (k, v) { session[k] = String(v); } };
  var localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); }, removeItem: function (k) { delete store[k]; }
  };
  function FakeBroadcastChannel(name) { this.name = name; this.onmessage = null; this.sent = []; }
  FakeBroadcastChannel.prototype.postMessage = function () {};
  function FakeFileReader() {}
  FakeFileReader.prototype.readAsDataURL = function () { this.result = 'data:image/png;base64,BBBB'; if (this.onload) this.onload(); };
  var ctx = {
    console: console, Date: Date, Math: Math, JSON: JSON, Promise: Promise,
    setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
    localStorage: localStorage, sessionStorage: sessionStorage, document: document,
    BroadcastChannel: FakeBroadcastChannel, FileReader: FakeFileReader, EventSource: NodeEventSource,
    fetch: function (url, opts) { return fetch(url, opts); },
    location: { protocol: 'http:', hostname: '127.0.0.1' },
    confirm: function () { return true; }, scrollTo: function () {}, prompt: function () { return '测试原因'; },
    addEventListener: function () {}
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  return {
    ctx: ctx, appEl: appEl, store: store, toastEl: toastEl, html: function () { return appEl.innerHTML; },
    load: function (files) { files.forEach(function (f) { vm.runInContext(fs.readFileSync(path.resolve(ROOT, f), 'utf8'), ctx, { filename: f }); }); },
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
  console.log('\n统一 APP 阶段 3：在线成员资格 + 在线议事（真实 im-gateway + DOM 桩）');
  var server = gw.createServer(undefined, { smsQuiet: true, adminToken: 'adm-uc' });
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });
  var baseUrl = 'http://127.0.0.1:' + server.address().port;
  var ca = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });
  var cb = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });
  var A = await ca.authDevice({ deviceId: 'uc-a', name: '阿禾' });
  await cb.authDevice({ deviceId: 'uc-b', name: '林间' });
  /* B 先提出一个社区规则提案并推入表决 */
  var pB = (await cb.createProposal({ title: '社区规则：集市先试运行 30 天', category: 'rule', problem: '集市刚上线', solution: '先试点 30 天', risk: '可能出现纠纷', review: '30 天后复盘', scope: '所有集市商家与买家' })).proposal;
  await cb.advanceProposal(pB.proposalId, 'start-vote');

  var s = createStub({ 'cg_app_cloud': JSON.stringify({ baseUrl: baseUrl, token: A.token, user: A.user, member: A.member }) });
  s.load(['apps/commongain/app.config.js', 'apps/commongain/app-kit.js', 'apps/commongain/common-gain.js', 'apps/commongain/seed.js', 'apps/commongain/media-store.js', 'apps/commongain/cloud.js', 'apps/commongain/app.js']);
  await waitFor(function () { return s.html().indexOf('在线 · P1') >= 0; });

  check('首页显示服务端发放的成员编号（CG-000001）与「使用者即所有者」', s.html().indexOf('CG-000001') >= 0 && s.html().indexOf('在线登录即得一份等额成员资格') >= 0);
  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  check('我的页显示在线成员编号与实名认证待接入说明（不再是“规划中”）', s.html().indexOf('在线成员 · 编号 CG-000001') >= 0 && s.html().indexOf('实名认证待接入') >= 0 && s.html().indexOf('使用者即所有者') >= 0);

  s.click({ 'data-action': 'nav', 'data-page': 'council' });
  await waitFor(function () { return s.html().indexOf('社区规则：集市先试运行 30 天') >= 0; });
  check('在线议事列表来自服务端，并标注一人一票由服务端唯一计票', s.html().indexOf('社区规则：集市先试运行 30 天') >= 0 && s.html().indexOf('由服务端统一记录') >= 0 && s.html().indexOf('当前参与成员 2 人') >= 0);
  s.click({ 'data-action': 'open-proposal', 'data-id': pB.proposalId });
  await waitFor(function () { return s.html().indexOf('data-action="vote"') >= 0 && s.html().indexOf('表决中') >= 0; });
  check('打开在线提案详情：从服务端加载并显示投票按钮', s.html().indexOf('data-action="vote"') >= 0 && s.html().indexOf('data-vote="for"') >= 0);

  s.click({ 'data-action': 'vote', 'data-id': pB.proposalId, 'data-vote': 'for' });
  await waitFor(function () { return s.html().indexOf('赞成 1') >= 0 && s.html().indexOf('赞成 ✓') >= 0; });
  check('A 在界面投赞成：服务端记录 1 票，界面高亮“赞成 ✓”', s.html().indexOf('赞成 1') >= 0 && s.html().indexOf('赞成 ✓') >= 0);
  var srv1 = await cb.proposal(pB.proposalId);
  check('服务端投票记录为 A 的账号（一人一票）', srv1.proposal.votes['for'] === 1 && srv1.proposal.votes.against === 0);

  s.click({ 'data-action': 'vote', 'data-id': pB.proposalId, 'data-vote': 'against' });
  await waitFor(function () { return s.html().indexOf('反对 1') >= 0 && s.html().indexOf('反对 ✓') >= 0; });
  var srv2 = await cb.proposal(pB.proposalId);
  check('A 改票为反对：服务端赞成 0、反对 1（改票不重复计数）', srv2.proposal.votes['for'] === 0 && srv2.proposal.votes.against === 1 && srv2.proposal.votes.abstain === 0);
  await cb.voteProposal(pB.proposalId, 'for');
  s.click({ 'data-action': 'cloud-sync' });
  await waitFor(function () { return s.html().indexOf('赞成 1') >= 0 && s.html().indexOf('反对 1') >= 0; });
  check('B 的独立一票与 A 的票同时计入（赞成 1 · 反对 1）', s.html().indexOf('赞成 1') >= 0 && s.html().indexOf('反对 1') >= 0);

  s.withValues({ 'comment-input': '我支持先试点，但要公开准入标准' }, function () { s.click({ 'data-action': 'comment-proposal', 'data-id': pB.proposalId }); });
  await waitFor(function () { return s.html().indexOf('我支持先试点，但要公开准入标准') >= 0; });
  var srv3 = await cb.proposal(pB.proposalId);
  check('界面发表讨论写入服务端并在详情显示', srv3.comments.length === 1 && srv3.comments[0].author === '阿禾' && s.html().indexOf('我支持先试点，但要公开准入标准') >= 0);

  s.click({ 'data-action': 'nav', 'data-page': 'proposal-new' });
  s.withValues({
    'f-title': '社区规则：夜间集市试行 14 天', 'f-cat': 'rule', 'f-problem': '晚上也有人逛集市', 'f-solution': '先试行夜间时段',
    'f-risk': '扰民风险需评估', 'f-review': '14 天后看投诉与成交量', 'f-scope': '周边居民与集市商家', 'f-metric': '', 'f-rollback': '', 'f-trial': '14'
  }, function () { s.click({ 'data-action': 'submit-proposal' }); });
  await waitFor(function () { return s.html().indexOf('社区规则：夜间集市试行 14 天') >= 0 && s.html().indexOf('讨论中') >= 0; });
  var srvAll = await ca.proposals();
  check('界面发起提案写入服务端并进入讨论阶段', srvAll.proposals.length === 2 && srvAll.proposals.some(function (p) { return p.title === '社区规则：夜间集市试行 14 天' && p.phase === 'discuss' && p.authorId === A.user.userId; }));

  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  s.click({ 'data-action': 'cloud-logout' });
  s.click({ 'data-action': 'nav', 'data-page': 'council' });
  check('退出在线账号后恢复本机离线演示提案（不串入服务端数据）', s.html().indexOf('社区规则：集市先试运行 30 天') < 0 && s.html().indexOf('原型 · 离线演示') >= 0);

  await new Promise(function (r) { server.close(r); });
  console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
  process.exit(failed > 0 ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });