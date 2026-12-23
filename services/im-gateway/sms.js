/* 共盈沟通 · 短信验证码发送适配层（可插拔）
 *
 * 默认 dev 模式：不真正发短信，只在服务端日志打印验证码，并在接口响应里返回 devCode（仅本地联调）。
 * 生产模式：设置环境变量 CG_SMS_WEBHOOK_URL（+ 可选 CG_SMS_WEBHOOK_TOKEN），
 *          由你们自己的短信网关 / 云函数接收 { phone, code, template } 后调用阿里云/腾讯云等持牌短信服务。
 *          生产环境不要设置 CG_SMS_DEV_EXPOSE=1，devCode 就不会出现在响应里。
 */
'use strict';

var crypto = require('crypto');

function maskPhone(phone) {
  var p = String(phone || '');
  if (p.length < 7) return '***';
  return p.slice(0, 3) + '****' + p.slice(-4);
}

function hashCode(phone, code) {
  return crypto.createHash('sha256').update(String(phone) + ':' + String(code)).digest('hex');
}

function createSmsSender(options) {
  var opts = options || {};
  var url = opts.url != null ? opts.url : (process.env.CG_SMS_WEBHOOK_URL || '');
  var token = opts.token != null ? opts.token : (process.env.CG_SMS_WEBHOOK_TOKEN || '');
  if (!url) {
    return {
      dev: true,
      send: function (phone, code) {
        if (opts.quiet) return Promise.resolve({ dev: true });
        console.log('[sms:dev] → ' + maskPhone(phone) + ' 验证码 ' + code + '（5 分钟内有效；本次为本地联调，未真正发送短信）');
        return Promise.resolve({ dev: true });
      }
    };
  }
  return {
    dev: false,
    send: function (phone, code) {
      if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unavailable'));
      return fetch(url, {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
        body: JSON.stringify({ phone: phone, code: code, template: 'login', ttl: 300 })
      }).then(function (r) {
        if (!r.ok) throw new Error('sms provider responded ' + r.status);
        return { dev: false };
      });
    }
  };
}

module.exports = { createSmsSender: createSmsSender, maskPhone: maskPhone, hashCode: hashCode };