/* 共盈 · 内容安全 + 交易闭环 的存储域逻辑（MemoryStore / SqliteStore 共用）
 * 所有新数据都通过 _docGet / _docPut / _docDelete / _docAll 落到各存储的文档表（SQLite 表 docs），
 * 这样内存存储与 SQLite 存储行为完全一致。install(proto) 负责把方法挂到存储原型上。
 */
'use strict';

var crypto = require('crypto');

function newId(prefix, bytes) { return prefix + '-' + crypto.randomBytes(bytes || 5).toString('hex'); }
function now() { return Date.now(); }
function copy(o) { return JSON.parse(JSON.stringify(o)); }

function install(proto) {
  /* ---------- 拉黑 ---------- */

  proto.blockUser = function (userId, targetId) {
    if (!this.getUser(targetId)) return { error: 'user not found' };
    if (userId === targetId) return { error: 'cannot block self' };
    this._docPut('block', userId + '|' + targetId, { userId: userId, targetId: targetId, createdAt: now() });
    return { ok: true };
  };

  proto.unblockUser = function (userId, targetId) {
    this._docDelete('block', userId + '|' + targetId);
    return { ok: true };
  };

  proto.hasBlocked = function (userId, targetId) {
    return !!this._docGet('block', userId + '|' + targetId);
  };

  proto.blockBetween = function (a, b) {
    return this.hasBlocked(a, b) || this.hasBlocked(b, a);
  };

  proto.listBlocks = function (userId) {
    var self = this;
    return this._docAll('block')
      .filter(function (d) { return d.userId === userId; })
      .sort(function (a, b) { return b.createdAt - a.createdAt; })
      .map(function (d) {
        var u = self.getUser(d.targetId);
        return { userId: d.targetId, name: u ? u.name : d.targetId, phoneMasked: u ? (u.phoneMasked || null) : null, blockedAt: d.createdAt };
      });
  };

  /* ---------- 账号封禁（审核后台人工处置） ---------- */

  proto.setUserBanned = function (userId, banned, reason) {
    this._docPut('ban', userId, { userId: userId, banned: !!banned, reason: String(reason || '').slice(0, 200), at: now() });
    return { ok: true };
  };

  proto.isUserBanned = function (userId) {
    var d = this._docGet('ban', userId);
    return !!(d && d.banned);
  };

  /* ---------- 举报 ---------- */

  proto.addReport = function (r) {
    var rec = {
      reportId: newId('r', 5),
      reporterId: r.reporterId, reporterName: r.reporterName || '',
      targetType: r.targetType, targetId: r.targetId, targetOwnerId: r.targetOwnerId || null,
      reason: r.reason, detail: r.detail || '', snapshot: r.snapshot || null,
      status: 'pending', note: '', handledBy: null, createdAt: now(), handledAt: null
    };
    this._docPut('report', rec.reportId, rec);
    return copy(rec);
  };

  proto.getReport = function (reportId) {
    var d = this._docGet('report', reportId);
    return d ? copy(d) : null;
  };

  proto.listReports = function (status) {
    return this._docAll('report')
      .filter(function (r) { return !status || r.status === status; })
      .sort(function (a, b) { return b.createdAt - a.createdAt; })
      .map(copy);
  };

  proto.resolveReport = function (reportId, status, note, by) {
    var r = this._docGet('report', reportId);
    if (!r) return { error: 'report not found' };
    r.status = status === 'dismissed' ? 'dismissed' : 'resolved';
    r.note = String(note || '').slice(0, 300);
    r.handledBy = by || 'admin';
    r.handledAt = now();
    this._docPut('report', reportId, r);
    return { ok: true, report: copy(r) };
  };

  /* ---------- 审计日志 ---------- */

  proto.addAudit = function (entry) {
    var rec = { auditId: newId('a', 5), at: now(), by: entry.by || 'admin', action: entry.action || '', targetId: entry.targetId || '', detail: entry.detail || '' };
    this._docPut('audit', rec.auditId, rec);
    return rec;
  };

  proto.listAudit = function (limit) {
    return this._docAll('audit')
      .sort(function (a, b) { return b.at - a.at; })
      .slice(0, Math.min(Number(limit) || 50, 200));
  };

  /* ---------- 商家入驻 ---------- */

  proto.applyMerchant = function (userId, input) {
    var existing = this.getMerchantByOwner(userId);
    if (existing && (existing.status === 'pending' || existing.status === 'approved')) {
      return { error: 'already applied', merchant: copy(existing) };
    }
    var rec = {
      merchantId: existing ? existing.merchantId : newId('m', 5),
      ownerId: userId,
      name: input.name,
      category: input.category || '其他',
      contact: input.contact || '',
      description: input.description || '',
      license: input.license || '',
      status: 'pending',
      reason: '',
      createdAt: existing ? existing.createdAt : now(),
      updatedAt: now(),
      reviewedAt: null
    };
    this._docPut('merchant', rec.merchantId, rec);
    return { ok: true, merchant: copy(rec) };
  };

  proto.getMerchant = function (merchantId) {
    var d = this._docGet('merchant', merchantId);
    return d ? copy(d) : null;
  };

  proto.getMerchantByOwner = function (userId) {
    var found = this._docAll('merchant').filter(function (m) { return m.ownerId === userId; });
    return found.length ? copy(found[found.length - 1]) : null;
  };

  proto.listMerchants = function (status) {
    return this._docAll('merchant')
      .filter(function (m) { return !status || m.status === status; })
      .sort(function (a, b) { return b.createdAt - a.createdAt; })
      .map(copy);
  };

  proto.reviewMerchant = function (merchantId, status, reason) {
    var m = this._docGet('merchant', merchantId);
    if (!m) return { error: 'merchant not found' };
    m.status = status === 'approved' ? 'approved' : 'rejected';
    m.reason = String(reason || '').slice(0, 200);
    m.reviewedAt = now();
    m.updatedAt = now();
    this._docPut('merchant', merchantId, m);
    return { ok: true, merchant: copy(m) };
  };

  proto.setMerchantStatus = function (merchantId, status) {
    var m = this._docGet('merchant', merchantId);
    if (!m) return { error: 'merchant not found' };
    m.status = status;
    m.updatedAt = now();
    this._docPut('merchant', merchantId, m);
    return { ok: true, merchant: copy(m) };
  };

  /* ---------- 商品 ---------- */

  proto.createProduct = function (merchant, input) {
    var rec = {
      productId: newId('p', 5),
      merchantId: merchant.merchantId,
      merchantName: merchant.name,
      ownerId: merchant.ownerId,
      name: input.name,
      description: input.description || '',
      category: input.category || merchant.category || '其他',
      priceCents: input.priceCents,
      stock: input.stock,
      unit: input.unit || '件',
      status: 'on',
      createdAt: now(),
      updatedAt: now()
    };
    this._docPut('product', rec.productId, rec);
    return copy(rec);
  };

  proto.getProduct = function (productId) {
    var d = this._docGet('product', productId);
    return d ? copy(d) : null;
  };

  proto.listProducts = function (filter) {
    filter = filter || {};
    return this._docAll('product')
      .filter(function (p) {
        if (filter.merchantId && p.merchantId !== filter.merchantId) return false;
        if (filter.ownerId && p.ownerId !== filter.ownerId) return false;
        if (filter.status && p.status !== filter.status) return false;
        return true;
      })
      .sort(function (a, b) { return b.createdAt - a.createdAt; })
      .map(copy);
  };

  proto.updateProduct = function (productId, ownerId, patch) {
    var p = this._docGet('product', productId);
    if (!p) return { error: 'product not found' };
    if (p.ownerId !== ownerId) return { error: 'forbidden' };
    ['name', 'description', 'category', 'priceCents', 'stock', 'unit', 'status'].forEach(function (k) {
      if (patch[k] !== undefined) p[k] = patch[k];
    });
    p.updatedAt = now();
    this._docPut('product', productId, p);
    return { ok: true, product: copy(p) };
  };

  /* ---------- 订单 ---------- */

  proto.createOrder = function (buyer, input) {
    var self = this;
    var items = [];
    var total = 0;
    var merchantId = null;
    for (var i = 0; i < input.items.length; i++) {
      var it = input.items[i];
      var p = this._docGet('product', it.productId);
      if (!p) return { error: '商品不存在：' + it.productId };
      if (p.status !== 'on') return { error: '商品已下架：' + p.name };
      var merchant = this._docGet('merchant', p.merchantId);
      if (!merchant || merchant.status !== 'approved') return { error: '商家暂不可下单：' + p.name };
      if (merchantId && merchantId !== p.merchantId) return { error: '一个订单只能购买同一商家的商品' };
      merchantId = p.merchantId;
      var qty = Number(it.qty);
      if (!(qty >= 1 && qty <= 99 && Math.floor(qty) === qty)) return { error: '购买数量需为 1-99 的整数' };
      if (p.stock < qty) return { error: '库存不足：' + p.name + '（剩 ' + p.stock + '）' };
      items.push({ productId: p.productId, name: p.name, priceCents: p.priceCents, qty: qty, subtotalCents: p.priceCents * qty });
      total += p.priceCents * qty;
    }
    /* 扣减库存（下单即占库存） */
    items.forEach(function (it) {
      var p = self._docGet('product', it.productId);
      p.stock = p.stock - it.qty;
      p.updatedAt = now();
      self._docPut('product', p.productId, p);
    });
    var merchant2 = this._docGet('merchant', merchantId);
    var order = {
      orderId: newId('o', 5),
      buyerId: buyer.userId, buyerName: buyer.name,
      merchantId: merchantId, merchantName: merchant2 ? merchant2.name : '',
      merchantOwnerId: merchant2 ? merchant2.ownerId : null,
      items: items,
      totalCents: total,
      status: 'pending_payment',
      contact: { name: input.contact.name, phone: input.contact.phone, address: input.contact.address },
      note: input.note || '',
      payment: null,
      tracking: '',
      createdAt: now(), updatedAt: now(), paidAt: null, shippedAt: null, completedAt: null, cancelledAt: null, refundedAt: null
    };
    this._docPut('order', order.orderId, order);
    return { ok: true, order: copy(order) };
  };

  proto.getOrder = function (orderId) {
    var d = this._docGet('order', orderId);
    return d ? copy(d) : null;
  };

  proto.listOrders = function (filter) {
    filter = filter || {};
    return this._docAll('order')
      .filter(function (o) {
        if (filter.buyerId && o.buyerId !== filter.buyerId) return false;
        if (filter.merchantOwnerId && o.merchantOwnerId !== filter.merchantOwnerId) return false;
        if (filter.status && o.status !== filter.status) return false;
        return true;
      })
      .sort(function (a, b) { return b.createdAt - a.createdAt; })
      .map(copy);
  };

  proto._restockOrder = function (o) {
    var self = this;
    (o.items || []).forEach(function (it) {
      var p = self._docGet('product', it.productId);
      if (p) { p.stock = p.stock + it.qty; p.updatedAt = now(); self._docPut('product', p.productId, p); }
    });
  };

  proto.cancelOrder = function (orderId, userId) {
    var o = this._docGet('order', orderId);
    if (!o) return { error: 'order not found' };
    if (o.buyerId !== userId) return { error: 'forbidden' };
    if (o.status !== 'pending_payment') return { error: '只有待支付的订单可以取消' };
    o.status = 'cancelled'; o.cancelledAt = now(); o.updatedAt = now();
    this._restockOrder(o);
    this._docPut('order', orderId, o);
    return { ok: true, order: copy(o) };
  };

  proto.attachPayment = function (orderId, payment) {
    var o = this._docGet('order', orderId);
    if (!o) return { error: 'order not found' };
    o.payment = { paymentId: payment.paymentId, provider: payment.provider, mode: payment.mode || 'mock', status: 'pending' };
    o.updatedAt = now();
    this._docPut('order', orderId, o);
    return { ok: true, order: copy(o) };
  };

  proto.markOrderPaid = function (orderId, info) {
    var o = this._docGet('order', orderId);
    if (!o) return { error: 'order not found' };
    if (o.status === 'paid' || o.status === 'shipped' || o.status === 'completed') return { ok: true, duplicate: true, order: copy(o) };
    if (o.status !== 'pending_payment') return { error: '订单状态不允许支付：' + o.status };
    o.status = 'paid';
    o.paidAt = now(); o.updatedAt = now();
    o.payment = { paymentId: info.paymentId, provider: info.provider || 'mock', status: 'paid', transactionId: info.transactionId || null };
    this._docPut('order', orderId, o);
    return { ok: true, order: copy(o) };
  };

  proto.shipOrder = function (orderId, userId, tracking) {
    var o = this._docGet('order', orderId);
    if (!o) return { error: 'order not found' };
    if (o.merchantOwnerId !== userId) return { error: 'forbidden' };
    if (o.status !== 'paid') return { error: '只有已支付的订单可以发货' };
    o.status = 'shipped'; o.shippedAt = now(); o.updatedAt = now();
    o.tracking = String(tracking || '').slice(0, 60);
    this._docPut('order', orderId, o);
    return { ok: true, order: copy(o) };
  };

  proto.completeOrder = function (orderId, userId) {
    var o = this._docGet('order', orderId);
    if (!o) return { error: 'order not found' };
    if (o.buyerId !== userId) return { error: 'forbidden' };
    if (o.status !== 'shipped') return { error: '只有已发货的订单可以确认收货' };
    o.status = 'completed'; o.completedAt = now(); o.updatedAt = now();
    this._docPut('order', orderId, o);
    return { ok: true, order: copy(o) };
  };

  proto.refundOrder = function (orderId, userId) {
    var o = this._docGet('order', orderId);
    if (!o) return { error: 'order not found' };
    if (o.merchantOwnerId !== userId) return { error: 'forbidden' };
    if (o.status !== 'paid' && o.status !== 'shipped') return { error: '当前订单状态不可退款' };
    o.status = 'refunded'; o.refundedAt = now(); o.updatedAt = now();
    this._restockOrder(o);
    this._docPut('order', orderId, o);
    return { ok: true, order: copy(o) };
  };

  /* ---------- 支付单 ---------- */

  proto.createPayment = function (p) {
    var rec = {
      paymentId: p.paymentId, orderId: p.orderId, userId: p.userId,
      amountCents: p.amountCents, provider: p.provider || 'mock', mode: p.mode || 'mock',
      status: 'pending', transactionId: null, createdAt: now(), paidAt: null
    };
    this._docPut('payment', rec.paymentId, rec);
    return copy(rec);
  };

  proto.getPayment = function (paymentId) {
    var d = this._docGet('payment', paymentId);
    return d ? copy(d) : null;
  };

  proto.markPaymentPaid = function (paymentId, transactionId) {
    var p = this._docGet('payment', paymentId);
    if (!p) return { error: 'payment not found' };
    if (p.status === 'paid') return { ok: true, payment: copy(p) };
    p.status = 'paid'; p.transactionId = transactionId || null; p.paidAt = now();
    this._docPut('payment', paymentId, p);
    return { ok: true, payment: copy(p) };
  };

  /* ---------- 审核后台概览 ---------- */

  proto.adminOverview = function () {
    var reports = this._docAll('report');
    var merchants = this._docAll('merchant');
    var orders = this._docAll('order');
    var paidStatus = { paid: 1, shipped: 1, completed: 1 };
    var gmv = 0;
    var paidOrders = 0;
    orders.forEach(function (o) { if (paidStatus[o.status]) { gmv += o.totalCents || 0; paidOrders += 1; } });
    return {
      reportsPending: reports.filter(function (r) { return r.status === 'pending'; }).length,
      reportsTotal: reports.length,
      merchantsPending: merchants.filter(function (m) { return m.status === 'pending'; }).length,
      merchantsApproved: merchants.filter(function (m) { return m.status === 'approved'; }).length,
      ordersTotal: orders.length,
      paidOrders: paidOrders,
      pendingShip: orders.filter(function (o) { return o.status === 'paid'; }).length,
      gmvCents: gmv
    };
  };
}

module.exports = { install: install };