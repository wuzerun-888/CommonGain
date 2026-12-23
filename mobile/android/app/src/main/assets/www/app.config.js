(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.CG_APP_CONFIG = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  return {
    id: 'commongain',
    name: '共盈',
    tagline: '一个 APP · 电商生态 + 信息生态',
    type: 'app',
    stage: 'prototype',
    entry: 'apps/commongain/index.html',
    storagePrefix: 'cg_app_',
    compliance: '本原型为统一 APP 的公开演示版：所有金额均为预演（税前），不承诺收益；贡献不可交易；不涉及任何支付或资金；离线演示时消息与动态仅保存在本机浏览器、不会真正发送给他人，连接自建在线服务（P1）后会话与消息经服务端转发并同步；提案表决仅为试运行记录，不构成法定表决或重大经济决策依据；生活模块的体验分享离线即可使用；「共盈集市」（商家入驻、商品、订单、支付）与内容安全（拉黑、举报、敏感词拦截、人工审核后台）仅在连接在线服务后可用，默认支付通道为不产生真实扣款的模拟测试通道，接入持牌支付网关后才进入真实收单，且平台为原型阶段、不含实名认证与资金托管。'
  };
});
