(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.CG_APP_CONFIG = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  return {
    id: 'commongain-ledger',
    name: '透明账本',
    tagline: '每一笔分账，都能自己算一遍',
    type: 'scenario',
    stage: 'prototype',
    entry: 'apps/commongain-ledger/index.html',
    storagePrefix: 'cg_ledger_',
    compliance: '本原型仅做分账规则预演，所有数字为预演（税前），不承诺收益；实际到账以税后为准，即税前金额扣除依法代扣代缴的国家税收，税款全额缴入国家财政；保底池是当期可分配收入的计提比例，不是保底收益或本金保障承诺；贡献不可交易；参与者指使用平台的用户，开发与参与共建者报酬从发展基金列支；不涉及任何真实支付或资金。'
  };
});
