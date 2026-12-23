/* 共盈 · 支付通道适配层（可插拔，零依赖）
 * 重要：本层不碰钱、不沉淀资金。
 *  - mock（默认）：测试通道，只把订单标记为已支付，不产生任何真实扣款，页面会明确标"测试通道"。
 *  - webhook：对接你自己的持牌支付网关 / 收银台服务（CG_PAY_WEBHOOK_URL）。服务端向该地址下单拿到 payUrl，
 *    支付结果由网关回调 POST /v1/payments/notify 并用 HMAC 签名校验。真实微信支付 / 支付宝 / 聚合支付都必须走这条路，
 *    由持牌机构完成收单与清算，本项目不直接持有商户密钥与资金。
 * 配置：CG_PAY_PROVIDER=mock|webhook，CG_PAY_WEBHOOK_URL，CG_PAY_WEBHOOK_TOKEN，CG_PAY_PUBLIC_URL（拼 notifyUrl 用）
 */
'use strict';

var crypto = require('crypto');

function signingString(body) {
  return [body.paymentId || '', body.orderId || '', body.amountCents || 0, body.status || ''].join('|');
}

function sign(body, token) {
  return crypto.createHmac('sha256', String(token || '')).update(signingString(body)).digest('hex');
}

function safeEqual(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function createProvider(opts) {
  opts = opts || {};
  var name = String(opts.provider || process.env.CG_PAY_PROVIDER || 'mock').toLowerCase();
  var publicUrl = String(opts.publicUrl || process.env.CG_PAY_PUBLIC_URL || '').replace(/\/+$/, '');

  if (name === 'mock') {
    return {
      name: 'mock',
      selectable: true,
      label: '模拟支付（测试通道，不产生真实扣款）',
      createPayment: function (req) {
        return Promise.resolve({ provider: 'mock', mode: 'mock', payUrl: null, transactionId: null });
      },
      verifyNotify: function (body, signValue) {
        return { ok: true, transactionId: 'mock-' + (body.paymentId || ''), amountCents: Number(body.amountCents) || 0 };
      }
    };
  }

  if (name === 'webhook') {
    var url = opts.webhookUrl != null ? opts.webhookUrl : (process.env.CG_PAY_WEBHOOK_URL || '');
    var token = opts.webhookToken != null ? opts.webhookToken : (process.env.CG_PAY_WEBHOOK_TOKEN || '');
    if (!url) throw new Error('CG_PAY_PROVIDER=webhook 需要配置 CG_PAY_WEBHOOK_URL（持牌支付网关下单地址）');
    return {
      name: 'webhook',
      selectable: false,
      label: '持牌支付通道',
      createPayment: function (req) {
        if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unavailable'));
        return fetch(url, {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
          body: JSON.stringify({
            paymentId: req.paymentId, orderId: req.orderId, amountCents: req.amountCents,
            subject: req.subject, notifyUrl: publicUrl ? (publicUrl + '/v1/payments/notify') : '/v1/payments/notify'
          })
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (d) {
            if (!r.ok) throw new Error((d && d.error) || ('支付网关返回 ' + r.status));
            if (!d || !d.payUrl) throw new Error('支付网关未返回 payUrl');
            return { provider: d.provider || 'webhook', mode: 'redirect', payUrl: String(d.payUrl), transactionId: d.transactionId || null };
          });
        });
      },
      verifyNotify: function (body, signValue) {
        if (token) {
          var expect = sign(body, token);
          if (!signValue || !safeEqual(signValue, expect)) return { ok: false, error: '签名校验失败' };
        }
        if (body.status !== 'paid') return { ok: false, error: '支付状态不是已支付' };
        return { ok: true, transactionId: body.transactionId || null, amountCents: Number(body.amountCents) || 0 };
      }
    };
  }

  throw new Error('CG_PAY_PROVIDER 仅支持 mock / webhook（真实微信 / 支付宝请通过持牌支付网关接入 webhook）');
}

module.exports = { createProvider: createProvider, sign: sign, signingString: signingString };