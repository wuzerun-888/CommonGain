#!/usr/bin/env node
/* im-gateway 阶段 2 自测：内容安全（敏感词 / 拉黑 / 举报 / 审核后台 / 封禁）与交易闭环（商家入驻 / 商品 / 订单 / 支付 mock + webhook）
 * 用法：node tests/safety-commerce.test.js
 */
'use strict';

var path = require('path');
var gw = require(path.join(__dirname, '..', 'services/im-gateway/index.js'));
var payments = require(path.join(__dirname, '..', 'services/im-gateway/payments.js'));

var passed = 0;
var failed = 0;
function check(name, cond) {
  if (cond) { passed += 1; console.log('  PASS  ' + name); }
  else { failed += 1; console.log('  FAIL  ' + name); }
}

function req(port, method, p, body, token, extraHeaders) {
  var headers = Object.assign({ 'Content-Type': 'application/json' }, extraHeaders || {});
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch('http://127.0.0.1:' + port + p, {
    method: method, headers: headers, body: body ? JSON.stringify(body) : undefined
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; });
  });
}
function listen(server) { return new Promise(function (resolve) { server.listen(0, '127.0.0.1', function () { resolve(server.address().port); }); }); }
function close(server) { return new Promise(function (resolve) { server.close(function () { resolve(); }); }); }

var ADMIN = 'admin-test-token-123456';

(async function main() {
  var server = gw.createServer(undefined, { adminToken: ADMIN, smsQuiet: true });
  var port = await listen(server);
  function api(method, p, body, token) { return req(port, method, p, body, token); }
  function admin(method, p, body) { return req(port, method, p, body, null, { 'X-Admin-Token': ADMIN }); }

  var A = (await api('POST', '/v1/auth/device', { deviceId: 'sc-a', name: '甲' })).body;
  var B = (await api('POST', '/v1/auth/device', { deviceId: 'sc-b', name: '乙' })).body;
  var C = (await api('POST', '/v1/auth/device', { deviceId: 'sc-c', name: '丙' })).body;
  await api('POST', '/v1/friends', { userId: B.user.userId }, A.token);
  var chat = (await api('POST', '/v1/chats', { type: 'direct', peerId: B.user.userId }, A.token)).body.chat;
  var chatId = chat.chatId;

  console.log('\n敏感词过滤');
  var bad = await api('POST', '/v1/chat/messages', { chatId: chatId, clientMsgId: 's1', type: 'text', text: '有需要加微信详聊' }, A.token);
  check('含敏感词的消息被拦截（400 + code=sensitive）', bad.status === 400 && bad.body.code === 'sensitive' && bad.body.error.indexOf('敏感词') >= 0);
  var poll = await api('POST', '/v1/chat/messages', { chatId: chatId, clientMsgId: 's2', type: 'poll', question: '去哪', options: ['正常', '刷单'] }, A.token);
  check('投票选项里的敏感词也被拦截', poll.status === 400 && poll.body.code === 'sensitive');
  var good = await api('POST', '/v1/chat/messages', { chatId: chatId, clientMsgId: 's3', type: 'text', text: '周末一起去逛集市吗' }, A.token);
  check('正常消息可发送', good.status === 200);
  var group = (await api('POST', '/v1/chats', { type: 'group', name: '集市讨论', memberIds: [B.user.userId, C.user.userId] }, A.token)).body.chat;
  var badNotice = await api('POST', '/v1/chats/notice', { chatId: group.chatId, notice: '兼职日结，私聊' }, A.token);
  check('群公告里的敏感词被拦截', badNotice.status === 400 && badNotice.body.code === 'sensitive');

  console.log('\n拉黑');
  var blk = await api('POST', '/v1/blocks', { userId: B.user.userId }, A.token);
  check('A 拉黑 B 成功并返回拉黑列表', blk.status === 200 && blk.body.blocks.length === 1 && blk.body.blocks[0].userId === B.user.userId);
  var selfBlock = await api('POST', '/v1/blocks', { userId: A.user.userId }, A.token);
  check('不能拉黑自己', selfBlock.status === 400);
  var bSend = await api('POST', '/v1/chat/messages', { chatId: chatId, clientMsgId: 's4', type: 'text', text: '在吗' }, B.token);
  check('被拉黑的一方无法给 A 发消息（403 + code=blocked）', bSend.status === 403 && bSend.body.code === 'blocked');
  var aSend = await api('POST', '/v1/chat/messages', { chatId: chatId, clientMsgId: 's5', type: 'text', text: '在吗' }, A.token);
  check('拉黑方也无法给 B 发消息', aSend.status === 403 && aSend.body.code === 'blocked');
  var newDirect = await api('POST', '/v1/chats', { type: 'direct', peerId: A.user.userId }, B.token);
  check('拉黑关系下不能发起新私聊', newDirect.status === 403 && newDirect.body.code === 'blocked');
  var unb = await api('POST', '/v1/blocks/remove', { userId: B.user.userId }, A.token);
  check('解除拉黑后列表为空', unb.status === 200 && unb.body.blocks.length === 0);
  var bSend2 = await api('POST', '/v1/chat/messages', { chatId: chatId, clientMsgId: 's6', type: 'text', text: '现在可以聊了' }, B.token);
  check('解除拉黑后恢复发送', bSend2.status === 200);

  console.log('\n举报与审核后台（人工）');
  var bMsg = await api('POST', '/v1/chat/messages', { chatId: chatId, clientMsgId: 'bad-1', type: 'text', text: '这是一条引战广告内容，快来买' }, B.token);
  check('B 发送待举报消息', bMsg.status === 200);
  var rep = await api('POST', '/v1/reports', { targetType: 'message', chatId: chatId, clientMsgId: 'bad-1', reason: '广告引流', detail: '在私聊里发广告' }, A.token);
  check('A 举报 B 的消息成功，快照包含原文', rep.status === 200 && rep.body.report.status === 'pending' && rep.body.report.snapshot.text.indexOf('引战广告') >= 0 && rep.body.report.snapshot.from === B.user.userId);
  var selfRep = await api('POST', '/v1/reports', { targetType: 'message', chatId: chatId, clientMsgId: 's3', reason: '垃圾' }, A.token);
  check('不能举报自己的消息', selfRep.status === 400);
  var repEmpty = await api('POST', '/v1/reports', { targetType: 'message', chatId: chatId, clientMsgId: 's3' }, A.token);
  check('举报必须填写原因', repEmpty.status === 400);
  var myReps = await api('GET', '/v1/reports', null, A.token);
  check('用户只能看到自己提交的举报', myReps.status === 200 && myReps.body.reports.length === 1);
  var noAdmin = await api('GET', '/v1/admin/reports');
  check('审核后台无口令 401', noAdmin.status === 401);
  var wrongAdmin = await req(port, 'GET', '/v1/admin/reports', null, null, { 'X-Admin-Token': 'wrong' });
  check('审核后台错误口令 401', wrongAdmin.status === 401);
  var admList = await admin('GET', '/v1/admin/reports');
  check('管理员可按口令查看举报列表（含快照）', admList.status === 200 && admList.body.reports.length === 1 && admList.body.reports[0].reporterName === '甲');
  var resolved = await admin('POST', '/v1/admin/reports/resolve', { reportId: rep.body.report.reportId, status: 'resolved', note: '确认广告，下架', removeMessage: true });
  check('管理员处理举报并下架消息', resolved.status === 200 && resolved.body.messageRemoved === true && resolved.body.report.status === 'resolved');
  var sync = await api('GET', '/v1/chat/sync?chatId=' + chatId + '&since=0', null, A.token);
  var removedMsg = sync.body.messages.filter(function (m) { return m.clientMsgId === 'bad-1'; })[0];
  check('被下架的消息在同步里变为已撤回且正文清空', !!removedMsg && removedMsg.recalled === true && removedMsg.text === '');
  var overview = await admin('GET', '/v1/admin/overview');
  check('后台概览包含举报待处理数与敏感词库', overview.status === 200 && overview.body.reportsPending === 0 && overview.body.sensitiveWords.length > 5 && overview.body.payProvider === 'mock');
  var ban = await admin('POST', '/v1/admin/users/ban', { userId: C.user.userId, banned: true, reason: '测试封禁' });
  check('管理员封禁用户成功', ban.status === 200 && ban.body.banned === true);
  var cMe = await api('GET', '/v1/me', null, C.token);
  check('被封禁用户访问接口返回 403 banned', cMe.status === 403 && cMe.body.code === 'banned');
  var unban = await admin('POST', '/v1/admin/users/ban', { userId: C.user.userId, banned: false });
  var cMe2 = await api('GET', '/v1/me', null, C.token);
  check('解封后恢复正常', unban.status === 200 && cMe2.status === 200);
  var audit = await admin('GET', '/v1/admin/audit');
  check('审计日志记录举报处置与封禁操作', audit.status === 200 && audit.body.audit.some(function (a) { return a.action === 'report.resolve'; }) && audit.body.audit.some(function (a) { return a.action === 'user.ban'; }));

  console.log('\n商家入驻与商品');
  var applyBad = await api('POST', '/v1/merchants/apply', { name: 'A', contact: '13800001234' }, A.token);
  check('商家名称过短被拒', applyBad.status === 400);
  var applySens = await api('POST', '/v1/merchants/apply', { name: '加微信小店', contact: '13800001234' }, A.token);
  check('商家名称含敏感词被拒', applySens.status === 400 && applySens.body.code === 'sensitive');
  var apply = await api('POST', '/v1/merchants/apply', { name: '禾木杂货铺', category: '小店零售', contact: '13800001234', description: '社区小店，卖日杂和本地干货', license: 'TEST-LIC-001' }, A.token);
  check('A 提交商家入驻申请（待审核）', apply.status === 200 && apply.body.merchant.status === 'pending');
  var dupApply = await api('POST', '/v1/merchants/apply', { name: '再申请一次', contact: '13800001234' }, A.token);
  check('审核中重复申请返回 409', dupApply.status === 409);
  var prodEarly = await api('POST', '/v1/products', { name: '土鸡蛋', priceCents: 1500, stock: 20 }, A.token);
  check('未通过审核前不能发布商品（403）', prodEarly.status === 403 && prodEarly.body.code === 'merchant');
  var pubMerchants0 = await api('GET', '/v1/merchants', null, B.token);
  check('公开商家列表不含待审核商家，并返回支付通道信息', pubMerchants0.status === 200 && pubMerchants0.body.merchants.length === 0 && pubMerchants0.body.payment.mock === true);
  var admM = await admin('GET', '/v1/admin/merchants?status=pending');
  check('后台可查看待审核商家', admM.status === 200 && admM.body.merchants.length === 1 && admM.body.merchants[0].contact === '13800001234');
  var rev = await admin('POST', '/v1/admin/merchants/review', { merchantId: apply.body.merchant.merchantId, status: 'approved', note: '' });
  check('管理员审核通过商家', rev.status === 200 && rev.body.merchant.status === 'approved');
  var prodBadPrice = await api('POST', '/v1/products', { name: '土鸡蛋', priceCents: 0, stock: 20 }, A.token);
  check('价格必须为正整数分', prodBadPrice.status === 400);
  var prod = await api('POST', '/v1/products', { name: '土鸡蛋', description: '农家散养，30 枚装', priceCents: 1500, stock: 10, unit: '盒' }, A.token);
  check('已通过商家发布商品成功（下架前状态 on）', prod.status === 200 && prod.body.product.productId && prod.body.product.priceCents === 1500 && prod.body.product.stock === 10);
  var prodId = prod.body.product.productId;
  var prodSens = await api('POST', '/v1/products', { name: '茶叶 加微信便宜', priceCents: 100, stock: 1 }, A.token);
  check('商品名称含敏感词被拒', prodSens.status === 400 && prodSens.body.code === 'sensitive');
  var updOther = await api('POST', '/v1/products/update', { productId: prodId, priceCents: 1 }, B.token);
  check('非本商家不能修改商品（403）', updOther.status === 403);
  var pubProducts = await api('GET', '/v1/products', null, B.token);
  check('公开商品列表可见在售商品', pubProducts.status === 200 && pubProducts.body.products.length === 1 && pubProducts.body.products[0].name === '土鸡蛋');
  var reportProd = await api('POST', '/v1/reports', { targetType: 'product', targetId: prodId, reason: '疑似违规' }, B.token);
  check('买家可举报商品，快照含商品信息', reportProd.status === 200 && reportProd.body.report.snapshot.name === '土鸡蛋');

  console.log('\n订单与支付（mock 测试通道）');
  var orderBadPhone = await api('POST', '/v1/orders', { items: [{ productId: prodId, qty: 1 }], contact: { name: '乙', phone: '123', address: '某某路 1 号' } }, B.token);
  check('下单手机号格式错误被拒', orderBadPhone.status === 400);
  var orderOver = await api('POST', '/v1/orders', { items: [{ productId: prodId, qty: 99 }], contact: { name: '乙', phone: '13800005678', address: '某某路 1 号' } }, B.token);
  check('库存不足下单失败（409）', orderOver.status === 409 && orderOver.body.error.indexOf('库存不足') >= 0);
  var order = await api('POST', '/v1/orders', { items: [{ productId: prodId, qty: 2 }], contact: { name: '乙', phone: '13800005678', address: '九江市某某路 1 号' }, note: '周末送货' }, B.token);
  check('B 下单成功：金额 = 单价 × 数量，状态待支付', order.status === 200 && order.body.order.totalCents === 3000 && order.body.order.status === 'pending_payment');
  var orderId = order.body.order.orderId;
  var afterOrder = await api('GET', '/v1/products', null, B.token);
  check('下单后库存扣减（10 → 8）', afterOrder.body.products[0].stock === 8);
  var detail = await api('GET', '/v1/orders/detail?orderId=' + orderId, null, C.token);
  check('无关用户不能查看订单详情（403）', detail.status === 403);
  var payOther = await api('POST', '/v1/orders/pay', { orderId: orderId }, A.token);
  check('商家不能替买家支付（403）', payOther.status === 403);
  var pay = await api('POST', '/v1/orders/pay', { orderId: orderId }, B.token);
  check('发起支付：mock 测试通道返回 paymentId 与 mode=mock', pay.status === 200 && pay.body.payment.mode === 'mock' && pay.body.payment.paymentId && pay.body.payment.payUrl === null);
  var paymentId = pay.body.payment.paymentId;
  var mockOther = await api('POST', '/v1/payments/mock/confirm', { paymentId: paymentId }, A.token);
  check('他人不能确认别人的支付单（403）', mockOther.status === 403);
  var confirm = await api('POST', '/v1/payments/mock/confirm', { paymentId: paymentId }, B.token);
  check('模拟支付确认后订单变为已支付，记录交易号', confirm.status === 200 && confirm.body.order.status === 'paid' && confirm.body.order.payment.transactionId === 'mock-' + paymentId);
  var confirmAgain = await api('POST', '/v1/payments/mock/confirm', { paymentId: paymentId }, B.token);
  check('重复确认支付幂等', confirmAgain.status === 200 && confirmAgain.body.order.status === 'paid');
  var payAgain = await api('POST', '/v1/orders/pay', { orderId: orderId }, B.token);
  check('已支付订单不能再次发起支付（409）', payAgain.status === 409);
  var shipOther = await api('POST', '/v1/orders/ship', { orderId: orderId, tracking: 'SF0001' }, B.token);
  check('买家不能发货（403）', shipOther.status === 403);
  var ship = await api('POST', '/v1/orders/ship', { orderId: orderId, tracking: 'SF0001' }, A.token);
  check('商家发货成功', ship.status === 200 && ship.body.order.status === 'shipped' && ship.body.order.tracking === 'SF0001');
  var completeOther = await api('POST', '/v1/orders/confirm', { orderId: orderId }, A.token);
  check('商家不能替买家确认收货（403）', completeOther.status === 403);
  var complete = await api('POST', '/v1/orders/confirm', { orderId: orderId }, B.token);
  check('买家确认收货，订单完成', complete.status === 200 && complete.body.order.status === 'completed');
  var sold = await api('GET', '/v1/orders/sold', null, A.token);
  check('商家可看到自己的售出订单', sold.status === 200 && sold.body.orders.length === 1 && sold.body.orders[0].orderId === orderId);
  var admOrders = await admin('GET', '/v1/admin/orders');
  check('后台订单列表与概览成交额（含测试通道）', admOrders.status === 200 && admOrders.body.orders.length === 1 && (await admin('GET', '/v1/admin/overview')).body.gmvCents === 3000);

  var order2 = await api('POST', '/v1/orders', { items: [{ productId: prodId, qty: 3 }], contact: { name: '乙', phone: '13800005678', address: '九江市某某路 1 号' } }, B.token);
  var cancel = await api('POST', '/v1/orders/cancel', { orderId: order2.body.order.orderId }, B.token);
  check('待支付订单可取消并回补库存（8 → 8）', cancel.status === 200 && cancel.body.order.status === 'cancelled' && (await api('GET', '/v1/products', null, B.token)).body.products[0].stock === 8);
  var order3 = await api('POST', '/v1/orders', { items: [{ productId: prodId, qty: 1 }], contact: { name: '乙', phone: '13800005678', address: '九江市某某路 1 号' } }, B.token);
  var pay3 = await api('POST', '/v1/orders/pay', { orderId: order3.body.order.orderId }, B.token);
  await api('POST', '/v1/payments/mock/confirm', { paymentId: pay3.body.payment.paymentId }, B.token);
  var refund = await api('POST', '/v1/orders/refund', { orderId: order3.body.order.orderId }, A.token);
  check('商家对已支付订单退款，状态 refunded 且回补库存（8 → 8）', refund.status === 200 && refund.body.order.status === 'refunded' && (await api('GET', '/v1/products', null, B.token)).body.products[0].stock === 8);
  var off = await api('POST', '/v1/products/update', { productId: prodId, status: 'off' }, A.token);
  var orderOff = await api('POST', '/v1/orders', { items: [{ productId: prodId, qty: 1 }], contact: { name: '乙', phone: '13800005678', address: '九江市某某路 1 号' } }, B.token);
  check('下架商品不可下单', off.status === 200 && orderOff.status === 409);
  await close(server);

  console.log('\n支付通道：webhook（对接持牌支付网关）');
  var origFetch = global.fetch;
  var captured = null;
  global.fetch = function (u, o) {
    if (String(u).indexOf('https://pay.example.test') === 0) {
      captured = JSON.parse(o.body);
      return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve({ payUrl: 'https://pay.example.test/cashier/1', provider: 'wechat', transactionId: null }); } });
    }
    return origFetch(u, o);
  };
  var wserver = gw.createServer(undefined, { adminToken: ADMIN, smsQuiet: true, payProvider: 'webhook', payWebhookUrl: 'https://pay.example.test/create', payWebhookToken: 'pay-secret', payPublicUrl: 'https://app.example.test' });
  var wport = await listen(wserver);
  var D = (await req(wport, 'POST', '/v1/auth/device', { deviceId: 'sc-d', name: '丁' })).body;
  var applyD = await req(wport, 'POST', '/v1/merchants/apply', { name: '测试商家', contact: '13800009999' }, D.token);
  await req(wport, 'POST', '/v1/admin/merchants/review', { merchantId: applyD.body.merchant.merchantId, status: 'approved' }, null, { 'X-Admin-Token': ADMIN });
  var prodD = (await req(wport, 'POST', '/v1/products', { name: '手作皂', priceCents: 2000, stock: 5 }, D.token)).body.product;
  var E = (await req(wport, 'POST', '/v1/auth/device', { deviceId: 'sc-e', name: '戊' })).body;
  var ordD = (await req(wport, 'POST', '/v1/orders', { items: [{ productId: prodD.productId, qty: 1 }], contact: { name: '戊', phone: '13800001111', address: '测试路 9 号' } }, E.token)).body.order;
  var payD = await req(wport, 'POST', '/v1/orders/pay', { orderId: ordD.orderId }, E.token);
  check('webhook 通道：向支付网关下单，返回跳转收银台 payUrl 与 notifyUrl', payD.status === 200 && payD.body.payment.mode === 'redirect' && payD.body.payment.payUrl === 'https://pay.example.test/cashier/1' && captured.notifyUrl === 'https://app.example.test/v1/payments/notify' && captured.amountCents === 2000);
  var notifyBody = { paymentId: payD.body.payment.paymentId, orderId: ordD.orderId, amountCents: 2000, status: 'paid', transactionId: 'WX123456' };
  var badSign = payments.sign(notifyBody, 'wrong-secret');
  var notifyBad = await req(wport, 'POST', '/v1/payments/notify', notifyBody, null, { 'X-Pay-Sign': badSign });
  check('回调验签失败返回 401', notifyBad.status === 401);
  var goodSign = payments.sign(notifyBody, 'pay-secret');
  var notifyOk = await req(wport, 'POST', '/v1/payments/notify', notifyBody, null, { 'X-Pay-Sign': goodSign });
  check('回调验签通过后订单变为已支付并记录网关交易号', notifyOk.status === 200 && notifyOk.body.order.status === 'paid' && notifyOk.body.order.payment.transactionId === 'WX123456');
  var notifyDup = await req(wport, 'POST', '/v1/payments/notify', notifyBody, null, { 'X-Pay-Sign': goodSign });
  check('重复回调幂等', notifyDup.status === 200 && notifyDup.body.order.status === 'paid');
  var notifyAmt = { paymentId: 'pay-x', orderId: ordD.orderId, amountCents: 1, status: 'paid' };
  var notifyBadAmt = await req(wport, 'POST', '/v1/payments/notify', notifyAmt, null, { 'X-Pay-Sign': payments.sign(notifyAmt, 'pay-secret') });
  check('未知支付单回调返回 404', notifyBadAmt.status === 404);
  var mockOff = await req(wport, 'POST', '/v1/payments/mock/confirm', { paymentId: payD.body.payment.paymentId }, E.token);
  check('webhook 模式下模拟支付确认被关闭（404）', mockOff.status === 404);
  await close(wserver);
  global.fetch = origFetch;

  console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
  if (failed > 0) process.exit(1);
})().catch(function (e) { console.error(e); process.exit(1); });