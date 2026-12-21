/* App 元数据模板：复制目录后改这里（id 与目录名一致，storagePrefix 用 cg_<短名>_） */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.CG_APP_CONFIG = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  return {
    id: 'app-template',
    name: '场景 App 模板',
    tagline: '一句话说清这个 App 帮谁解决什么',
    type: 'scenario',
    stage: 'prototype',
    entry: 'apps/_template/index.html',
    storagePrefix: 'cg_template_',
    compliance: '本原型仅演示贡献记录，所有数字为预演（税前），不承诺收益；贡献不可交易；不涉及任何支付或资金。'
  };
});
