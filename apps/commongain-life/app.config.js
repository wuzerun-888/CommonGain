(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.CG_APP_CONFIG = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  return {
    id: 'commongain-life',
    name: '共盈生活',
    tagline: '身边小店，值得被看见',
    type: 'scenario',
    stage: 'prototype',
    entry: 'apps/commongain-life/index.html',
    storagePrefix: 'cg_life_',
    compliance: '本原型仅演示贡献记录，所有数字为预演（税前），不承诺收益；贡献不可交易；不涉及任何支付或资金。'
  };
});
