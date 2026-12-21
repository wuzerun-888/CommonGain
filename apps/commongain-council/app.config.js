(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.CG_APP_CONFIG = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  return {
    id: 'commongain-council',
    name: '共盈议事',
    tagline: '规则由参与者共同讨论',
    type: 'scenario',
    stage: 'prototype',
    entry: 'apps/commongain-council/index.html',
    storagePrefix: 'cg_council_',
    compliance: '本原型仅演示社区提案与意见记录，所有数字为预演（税前），不承诺收益；贡献不可交易；不涉及任何支付或资金；线上表决在正式身份系统建立前仅为试运行记录，不构成法定表决或重大经济决策依据。'
  };
});
