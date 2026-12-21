(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.CG_APP_CONFIG = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  return {
    id: 'commongain-chat',
    name: '共盈沟通',
    tagline: '和共建者聊在一起',
    type: 'scenario',
    stage: 'prototype',
    entry: 'apps/commongain-chat/index.html',
    storagePrefix: 'cg_chat_',
    compliance: '本原型仅演示沟通与社交交互，所有数字为预演（税前），不承诺收益；贡献不可交易；不涉及任何支付或资金；消息与动态仅保存在本机浏览器，不会真正发送给他人，好友与群聊均为虚构演示数据。'
  };
});
