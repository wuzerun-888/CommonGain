/* 共盈 · 在线服务客户端（P1，零依赖）
 * 对接 services/im-gateway：设备 / 手机验证码登录、好友、会话、消息、已读、SSE 实时流；
 * P2 追加：拉黑 / 举报、商家入驻、商品、订单、支付（mock 测试通道 / 持牌网关跳转）；
 * P3：成员档案（me 返回 member）与议事（proposals / voteProposal / commentProposal / advanceProposal）。
 * 同时适用于浏览器（fetch + EventSource）与 Node 测试（注入 fetchImpl / EventSource）。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(root);
  else root.CGCloud = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  function makeError(message, status, data) {
    var e = new Error(message || 'request failed');
    e.status = status || 0;
    e.data = data || null;
    return e;
  }

  function createClient(opts) {
    opts = opts || {};
    var baseUrl = String(opts.baseUrl || '').replace(/\/+$/, '');
    var token = opts.token || '';
    var fetchImpl = opts.fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(root) : null);
    var EventSourceImpl = opts.EventSource || (typeof EventSource !== 'undefined' ? EventSource : null);

    function request(method, path, body, auth) {
      if (!fetchImpl) return Promise.reject(makeError('当前环境不支持网络请求', 0));
      var headers = { 'Content-Type': 'application/json' };
      var sendToken = auth === false ? '' : token;
      if (sendToken) headers.Authorization = 'Bearer ' + sendToken;
      return fetchImpl(baseUrl + path, {
        method: method,
        headers: headers,
        body: body ? JSON.stringify(body) : undefined
      }).then(function (res) {
        return (res && typeof res.json === 'function' ? res.json().catch(function () { return {}; }) : Promise.resolve({}))
          .then(function (data) {
            if (!res || !res.ok) throw makeError((data && data.error) || ('HTTP ' + (res ? res.status : 0)), res ? res.status : 0, data);
            return data;
          });
      });
    }

    function connectStream(handlers) {
      if (!EventSourceImpl || !token) return null;
      var qs = 'token=' + encodeURIComponent(token) + (handlers.chatId ? '&chatId=' + encodeURIComponent(handlers.chatId) : '');
      var es = new EventSourceImpl(baseUrl + '/v1/chat/stream?' + qs);
      if (handlers.onStatus) {
        es.onopen = function () { handlers.onStatus('open'); };
        es.onerror = function () { handlers.onStatus('error'); };
      }
      ['ready', 'message', 'message_update', 'message_recalled', 'chat_update'].forEach(function (name) {
        if (typeof es.addEventListener !== 'function') return;
        es.addEventListener(name, function (ev) {
          var data = null;
          try { data = JSON.parse(ev.data); } catch (e) { data = null; }
          if (handlers.onEvent) handlers.onEvent(name, data);
        });
      });
      return { close: function () { try { es.close(); } catch (e) { /* 忽略 */ } } };
    }

    return {
      baseUrl: baseUrl,
      hasToken: function () { return !!token; },
      setToken: function (t) { token = t || ''; },
      getToken: function () { return token; },
      setBaseUrl: function (u) { baseUrl = String(u || '').replace(/\/+$/, ''); },

      health: function () { return request('GET', '/healthz', null, false); },
      authDevice: function (p) {
        return request('POST', '/v1/auth/device', p || {}, false).then(function (r) { token = r.token; return r; });
      },
      smsCode: function (phone) { return request('POST', '/v1/auth/sms/code', { phone: phone }, false); },
      smsLogin: function (p) {
        return request('POST', '/v1/auth/sms/login', p || {}, false).then(function (r) { token = r.token; return r; });
      },

      me: function () { return request('GET', '/v1/me'); },
      rename: function (name) { return request('POST', '/v1/me', { name: name }); },

      friends: function () { return request('GET', '/v1/friends'); },
      addFriend: function (userId) { return request('POST', '/v1/friends', { userId: userId }); },
      searchUsers: function (q) { return request('GET', '/v1/users/search?q=' + encodeURIComponent(q || '')); },

      chats: function () { return request('GET', '/v1/chats'); },
      createChat: function (payload) { return request('POST', '/v1/chats', payload || {}); },
      setNotice: function (chatId, notice) { return request('POST', '/v1/chats/notice', { chatId: chatId, notice: notice }); },

      sync: function (chatId, since) {
        return request('GET', '/v1/chat/sync?chatId=' + encodeURIComponent(chatId || '') + '&since=' + (Number(since) || 0));
      },
      send: function (payload) { return request('POST', '/v1/chat/messages', payload || {}); },
      update: function (payload) { return request('POST', '/v1/chat/update', payload || {}); },
      recall: function (chatId, clientMsgId) { return request('POST', '/v1/chat/recall', { chatId: chatId, clientMsgId: clientMsgId }); },
      markRead: function (chatId, upToSeq) { return request('POST', '/v1/chat/read', { chatId: chatId, upToSeq: upToSeq }); },

      /* 内容安全（P2）：拉黑 / 举报 */
      blocks: function () { return request('GET', '/v1/blocks'); },
      block: function (userId) { return request('POST', '/v1/blocks', { userId: userId }); },
      unblock: function (userId) { return request('POST', '/v1/blocks/remove', { userId: userId }); },
      reports: function () { return request('GET', '/v1/reports'); },
      report: function (payload) { return request('POST', '/v1/reports', payload || {}); },

      /* 集市与交易闭环（P2）：商家 / 商品 / 订单 / 支付 */
      merchants: function () { return request('GET', '/v1/merchants'); },
      myMerchant: function () { return request('GET', '/v1/merchants/mine'); },
      applyMerchant: function (payload) { return request('POST', '/v1/merchants/apply', payload || {}); },
      products: function (merchantId) { return request('GET', '/v1/products' + (merchantId ? '?merchantId=' + encodeURIComponent(merchantId) : '')); },
      myProducts: function () { return request('GET', '/v1/products/mine'); },
      createProduct: function (payload) { return request('POST', '/v1/products', payload || {}); },
      updateProduct: function (payload) { return request('POST', '/v1/products/update', payload || {}); },
      createOrder: function (payload) { return request('POST', '/v1/orders', payload || {}); },
      orders: function () { return request('GET', '/v1/orders'); },
      soldOrders: function () { return request('GET', '/v1/orders/sold'); },
      orderDetail: function (orderId) { return request('GET', '/v1/orders/detail?orderId=' + encodeURIComponent(orderId)); },
      cancelOrder: function (orderId) { return request('POST', '/v1/orders/cancel', { orderId: orderId }); },
      confirmOrder: function (orderId) { return request('POST', '/v1/orders/confirm', { orderId: orderId }); },
      shipOrder: function (orderId, tracking) { return request('POST', '/v1/orders/ship', { orderId: orderId, tracking: tracking || '' }); },
      refundOrder: function (orderId) { return request('POST', '/v1/orders/refund', { orderId: orderId }); },
      payOrder: function (orderId) { return request('POST', '/v1/orders/pay', { orderId: orderId }); },
      mockConfirm: function (paymentId) { return request('POST', '/v1/payments/mock/confirm', { paymentId: paymentId }); },

      /* 议事（P3）：服务端提案 / 讨论 / 一人一票 */
      proposals: function () { return request('GET', '/v1/council/proposals'); },
      proposal: function (proposalId) { return request('GET', '/v1/council/proposal?proposalId=' + encodeURIComponent(proposalId || '')); },
      createProposal: function (payload) { return request('POST', '/v1/council/proposals', payload || {}); },
      voteProposal: function (proposalId, choice) { return request('POST', '/v1/council/vote', { proposalId: proposalId, choice: choice }); },
      commentProposal: function (proposalId, text) { return request('POST', '/v1/council/comment', { proposalId: proposalId, text: text }); },
      advanceProposal: function (proposalId, action) { return request('POST', '/v1/council/advance', { proposalId: proposalId, action: action }); },

      subscribe: function (handlers) { return connectStream(handlers || {}); }
    };
  }

  return { createClient: createClient };
});