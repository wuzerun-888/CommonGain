#!/usr/bin/env node
/* 阶段 3 后端测试：成员资格（登录即建档、成员编号唯一）、议事服务端化（提案 / 讨论 / 一人一票，可改票 / 阶段推进 / 计票）、
 * 待支付订单超时自动取消并回补库存、审核后台登录限流与登录审计。
 * 用法：node tests/p3-membership-council.test.js
 */
'use strict';

var path = require('path');
var gw = require(path.join(__dirname, '..', 'services/im-gateway/index.js'));
var CGCloud = require(path.join(__dirname, '..', 'apps/commongain/cloud.js'));

var passed = 0;
var failed = 0;
function check(name, cond) {
  if (cond) { passed += 1; console.log('  PASS  ' + name); }
  else { failed += 1; console.log('  FAIL  ' + name); }
}
function start(store, options) {
  return new Promise(function (resolve) {
    var server = gw.createServer(store, options);
    server.listen(0, '127.0.0.1', function () { resolve(server); });
  });
}
function raw(baseUrl, method, p, body, headers) {
  return fetch(baseUrl + p, { method: method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: body ? JSON.stringify(body) : undefined })
    .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); });
}

(async function main() {
  console.log('\n阶段 3：成员资格 + 在线议事（一人一票）+ 订单超时 + 审核后台限流');

  /* ---------- 成员资格 + 议事 ---------- */
  var server = await start(undefined, { smsQuiet: true, adminToken: 'adm-p3' });
  var baseUrl = 'http://127.0.0.1:' + server.address().port;
  var ca = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });
  var cb = CGCloud.createClient({ baseUrl: baseUrl, fetchImpl: fetch });
  var ra = await ca.authDevice({ deviceId: 'p3-a', name: '提案人阿禾' });
  var rb = await cb.authDevice({ deviceId: 'p3-b', name: '成员林间' });
  check('登录即发放成员档案与唯一成员编号（CG-000001 / CG-000002）', !!ra.member && ra.member.memberNo === 'CG-000001' && rb.member && rb.member.memberNo === 'CG-000002' && ra.member.userId === ra.user.userId);
  var meA = await ca.me();
  check('GET /v1/me 返回同一份成员档案', meA.member && meA.member.memberNo === ra.member.memberNo && meA.member.joinedAt > 0);

  /* 提案校验 */
  var bad = await raw(baseUrl, 'POST', '/v1/council/proposals', { title: '测试', category: 'product', problem: '加微信', solution: '有办法', risk: '有风险', review: '可复盘' }, { Authorization: 'Bearer ' + ca.getToken() });
  check('提案文本经过敏感词拦截（400 sensitive）', bad.status === 400 && bad.body.code === 'sensitive');
  var bad2 = await raw(baseUrl, 'POST', '/v1/council/proposals', { title: '缺字段', category: 'rule' }, { Authorization: 'Bearer ' + ca.getToken() });
  check('提案四栏不完整被拒（400）', bad2.status === 400);

  var created = await ca.createProposal({ title: '社区规则：集市先试运行 30 天', category: 'rule', problem: '还没有规则', solution: '先试点再复核', risk: '可能出纠纷', review: '30 天后看数据' });
  var pid = created.proposal.proposalId;
  check('发起提案进入讨论阶段（phase=discuss，作者=账号名）', created.proposal.phase === 'discuss' && created.proposal.author === '提案人阿禾' && created.proposal.authorId === ra.user.userId);

  var early = await raw(baseUrl, 'POST', '/v1/council/vote', { proposalId: pid, choice: 'for' }, { Authorization: 'Bearer ' + cb.getToken() });
  check('讨论阶段投票被服务端拒绝（409）', early.status === 409);

  var startByB = await raw(baseUrl, 'POST', '/v1/council/advance', { proposalId: pid, action: 'start-vote' }, { Authorization: 'Bearer ' + cb.getToken() });
  check('非提案人不能推进提案阶段（409）', startByB.status === 409);
  var started = await ca.advanceProposal(pid, 'start-vote');
  check('提案人可把提案推入表决（phase=vote）', started.proposal.phase === 'vote');

  var v1 = await ca.voteProposal(pid, 'for');
  check('成员 A 投赞成：赞成 1、myVote=for', v1.proposal.votes['for'] === 1 && v1.proposal.myVote === 'for');
  var v1dup = await ca.voteProposal(pid, 'for');
  check('同一账号重复投同一票不重复计数（幂等 duplicate）', v1dup.duplicate === true && v1dup.proposal.votes['for'] === 1);
  var v1chg = await ca.voteProposal(pid, 'against');
  check('同一账号改票：只更新自己的选择（赞成 0、反对 1）', v1chg.proposal.votes['for'] === 0 && v1chg.proposal.votes.against === 1 && v1chg.proposal.myVote === 'against');
  await ca.voteProposal(pid, 'for');
  var v2 = await cb.voteProposal(pid, 'for');
  check('成员 B 独立一票：赞成 2，两人各一票', v2.proposal.votes['for'] === 2 && v2.proposal.myVote === 'for');
  var listB = await cb.proposals();
  check('提案列表返回本人投票状态与成员数（activeParticipants）', listB.proposals.length === 1 && listB.proposals[0].myVote === 'for' && listB.activeParticipants === 2);

  var cmt = await cb.commentProposal(pid, '我支持先试点，但希望先公开商家准入标准');
  check('提案讨论写入服务端', !!cmt.comment && cmt.comment.author === '成员林间');
  var detail = await ca.proposal(pid);
  check('提案详情包含讨论与评论数', detail.comments.length === 1 && detail.proposal.commentCount === 1);
  var badCmt = await raw(baseUrl, 'POST', '/v1/council/comment', { proposalId: pid, text: '刷单兼职日结' }, { Authorization: 'Bearer ' + ca.getToken() });
  check('讨论内容同样经过敏感词拦截', badCmt.status === 400 && badCmt.body.code === 'sensitive');

  var closed = await ca.advanceProposal(pid, 'close');
  check('截止计票：赞成 2 未达社区规则 7 票门槛 → not_passed；已截止不能再投', closed.proposal.phase === 'closed' && closed.proposal.outcome === 'not_passed');
  var afterClose = await raw(baseUrl, 'POST', '/v1/council/vote', { proposalId: pid, choice: 'for' }, { Authorization: 'Bearer ' + cb.getToken() });
  check('已截止提案不能再投票（409）', afterClose.status === 409);

  var pParams = await ca.createProposal({ title: '分配参数意见：30% 按人头是否调整', category: 'params', problem: '讨论口径不一', solution: '先征集意见', risk: '误读为决议', review: '汇总后交章程流程' });
  var pv = await ca.voteProposal(pParams.proposal.proposalId, 'for');
  check('分配参数提案仅意见征集：讨论阶段即可表态，但不产生决议', pv.proposal.votes['for'] === 1 && pv.proposal.phase === 'discuss');

  var pTech = await ca.createProposal({ title: '技术实现：换用新索引', category: 'tech', problem: '查询慢', solution: '加索引', risk: '迁移成本', review: '压测数据', metric: 'P95 < 200ms' });
  var tv = await raw(baseUrl, 'POST', '/v1/council/vote', { proposalId: pTech.proposal.proposalId, choice: 'for' }, { Authorization: 'Bearer ' + ca.getToken() });
  check('技术实现提案不进入表决（409）', tv.status === 409);

  /* 成员数进入审核后台概览 */
  var ov = await raw(baseUrl, 'GET', '/v1/admin/overview', null, { 'X-Admin-Token': 'adm-p3' });
  check('审核后台概览含成员数与提案数', ov.body.members === 2 && ov.body.proposals === 3);

  /* ---------- 订单超时自动取消 ---------- */
  var ma = await ca.applyMerchant({ name: '阿禾杂货', category: '小店零售', contact: '13800001111' });
  await raw(baseUrl, 'POST', '/v1/admin/merchants/review', { merchantId: ma.merchant.merchantId, status: 'approved' }, { 'X-Admin-Token': 'adm-p3' });
  var prod = (await ca.createProduct({ name: '超时测试商品', priceCents: 999, stock: 2, unit: '件' })).product;
  var order = (await cb.createOrder({ items: [{ productId: prod.productId, qty: 1 }], contact: { name: '林间', phone: '13900002222', address: '九江市八里湖路 1 号' } })).order;
  check('下单后库存 2 → 1，订单待支付', (await cb.products()).products.filter(function (p) { return p.productId === prod.productId; })[0].stock === 1 && order.status === 'pending_payment');
  /* 把订单创建时间回拨 31 分钟模拟超时 */
  var rawOrder = server.store._docGet('order', order.orderId);
  rawOrder.createdAt = Date.now() - 31 * 60 * 1000;
  server.store._docPut('order', order.orderId, rawOrder);
  var afterExpire = await cb.orders();
  var expired = afterExpire.orders.filter(function (o) { return o.orderId === order.orderId; })[0];
  check('超过 30 分钟未支付：查询订单时自动取消（cancelReason=timeout）并回补库存 1 → 2', expired.status === 'cancelled' && expired.cancelReason === 'timeout' && (await cb.products()).products.filter(function (p) { return p.productId === prod.productId; })[0].stock === 2);
  var payExpired = await raw(baseUrl, 'POST', '/v1/orders/pay', { orderId: order.orderId }, { Authorization: 'Bearer ' + cb.getToken() });
  check('超时取消的订单不能再发起支付（409）', payExpired.status === 409);

  await new Promise(function (r) { server.close(r); });

  /* ---------- 审核后台登录审计与限流（独立实例） ---------- */
  var s2 = await start(undefined, { smsQuiet: true, adminToken: 'adm-p3b' });
  var u2 = 'http://127.0.0.1:' + s2.address().port;
  var loginOk = await raw(u2, 'POST', '/v1/admin/login', {}, { 'X-Admin-Token': 'adm-p3b' });
  check('管理员口令正确：登录成功并写入审计 admin.login', loginOk.status === 200 && loginOk.body.ok === true);
  var audit1 = await raw(u2, 'GET', '/v1/admin/audit?limit=10', null, { 'X-Admin-Token': 'adm-p3b' });
  check('审计日志可见 admin.login 记录', audit1.body.audit.some(function (a) { return a.action === 'admin.login'; }));

  var statuses = [];
  for (var i = 0; i < 6; i++) {
    var r = await raw(u2, 'GET', '/v1/admin/overview', null, { 'X-Admin-Token': 'wrong-token' });
    statuses.push(r.status);
  }
  check('同一 IP 连续 5 次口令错误：前 5 次 401，第 6 次起 429 锁定', statuses.slice(0, 5).every(function (s) { return s === 401; }) && statuses[5] === 429);
  var lockedRight = await raw(u2, 'GET', '/v1/admin/overview', null, { 'X-Admin-Token': 'adm-p3b' });
  check('锁定期内即使口令正确也返回 429（防暴力枚举）', lockedRight.status === 429 && lockedRight.body.retryAfter > 0);
  await new Promise(function (r) { s2.close(r); });

  console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
  process.exit(failed > 0 ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });