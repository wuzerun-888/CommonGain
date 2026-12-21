/* 应用注册表：当前公开的场景 App 在此登记，供测试与文档引用。
 * 源文件：apps/registry.js；新增 App 必须同步登记（见 docs/architecture/应用架构.md）。
 * 说明：主产品（统一 APP）与四个分发触点尚未公开，后续以新提交加入。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.CGAppRegistry = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  return {
    version: 1,
    apps: [
      {
        id: 'commongain-life',
        name: '共盈生活',
        type: 'scenario',
        stage: 'prototype',
        entry: 'apps/commongain-life/index.html',
        config: 'apps/commongain-life/app.config.js',
        description: '身边小店共建推荐：真实体验、有用验证、贡献记录（不涉及支付）。'
      },
      {
        id: 'commongain-council',
        name: '共盈议事',
        type: 'scenario',
        stage: 'prototype',
        entry: 'apps/commongain-council/index.html',
        config: 'apps/commongain-council/app.config.js',
        description: '社区提案、讨论与表决：四类提案、一人一票、门槛实时可见、仅作试运行记录。'
      },
      {
        id: 'commongain-ledger',
        name: '透明账本',
        type: 'scenario',
        stage: 'prototype',
        entry: 'apps/commongain-ledger/index.html',
        config: 'apps/commongain-ledger/app.config.js',
        description: '分配规则与分账预演：毛收入拆分、保底/贡献/3% 封顶、税前代扣税后三值、两套报送口径。'
      },
      {
        id: 'commongain-chat',
        name: '共盈沟通',
        type: 'scenario',
        stage: 'prototype',
        entry: 'apps/commongain-chat/index.html',
        config: 'apps/commongain-chat/app.config.js',
        description: '沟通与轻社交：单聊、群聊、通讯录（好友双向确认）、广场动态，无广告、无算法推荐、不拉人头。'
      },
      {
        id: 'commongain',
        name: '共盈',
        type: 'app',
        stage: 'prototype',
        entry: 'apps/commongain/index.html',
        config: 'apps/commongain/app.config.js',
        description: '统一 APP 公开版：一个入口聚合生活（电商生态）、沟通（信息生态）、议事（协同治理）与透明账本，一个账户累计贡献。'
      }
    ]
  };
});
