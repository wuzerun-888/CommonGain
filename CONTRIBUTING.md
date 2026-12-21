# 参与贡献（CONTRIBUTING）

> 面向人类贡献者与 AI 协作者。本文只讲“怎么开始、怎么提交、什么会被拒绝”。

## 1. 三分钟开始

```bash
git clone https://github.com/wuzerun-888/CommonGain.git
cd CommonGain
node shared/engine/test/engine.test.js       # 引擎测试，应 50 项全过
node tests/scenario-apps.test.js            # 场景 App 静态校验，应全部通过
node tests/scenario-apps-interaction.test.js # 场景 App 交互测试，应 42 项全过
```

- 只需 **Node.js ≥ 18**，零第三方依赖，不装任何包；
- 三个场景 App 都是纯 HTML/CSS/JS，浏览器直接打开即可查看：
  - `apps/commongain-life/index.html`（共盈生活：身边小店共建推荐）
  - `apps/commongain-council/index.html`（共盈议事：提案、讨论与表决）
  - `apps/commongain-ledger/index.html`（透明账本：分配规则与分账预演）

## 2. 找到要做什么

- 给三个场景 App 挑错：交互、文案、可访问性、移动端适配；
- 对分配规则提出反例或改进提案；
- 补充测试用例或文档纠错——**修复一个错字也是共建**；
- 不确定做什么，先开一个 Issue 说明你想解决的问题。

## 3. 提交规则

| 项 | 规则 |
| --- | --- |
| 分支 | `main` 为稳定线；功能 `feat/xxx`、修复 `fix/xxx`、文档 `docs/xxx` |
| Commit | Conventional Commits：`feat(ledger): 增加逐笔明细示例` |
| 粒度 | 一个 PR 只做一件事；超过 ~300 行先开 Issue 对齐方案 |
| 必跑 | `node shared/engine/test/engine.test.js`、`node tests/scenario-apps.test.js`、`node tests/scenario-apps-interaction.test.js`；**动算法必须新增测试用例** |
| 同步 | 改 `shared/app-kit/` 或 `shared/sdk/browser/common-gain.js` 后，必须同步到全部场景 App 拷贝 |
| 禁止 | 密钥/`.env`、构建产物、与改动无关的格式化噪音 |

同步命令（改共享底座后执行）：

```bash
for app in _template commongain-life commongain-council commongain-ledger; do
  cp shared/app-kit/{app-kit.css,app-kit.js} "apps/$app/"
done
cp shared/sdk/browser/common-gain.js apps/commongain-ledger/common-gain.js
```

## 4. 会被直接拒绝的内容（合规红线，一票否决）

- **发币**：贡献值代币化、交易、提现、炒作；
- **多级分销**：拉人头层级计酬；
- **收益承诺**：任何“保证/稳赚/必将”式表述，金额必须标“预演（税前）”，并说明可能为零；
- **资金池**：绕过持牌通道的资金沉淀设计，或任何募资、投资、捐赠安排；
- **税务红线**：不提供税务筹划或“省税”建议；代扣代缴依法执行，税款走独立指令全额缴入国家财政；
- **情感红线**：不攻击具体企业、企业家或人群；只讨论规则与机制，不做对抗性比较；
- **数据隐私**：不爬取、不强制授权，数据用途明示且可撤回。

## 5. 治理类提案

涉及分配参数（保底 / 贡献 / 封顶 / 衰减 / 永续留存）的改动**不要直接改代码参数**：

1. 先开 Issue，附确定性公平性报告（封顶人数、最大/最小权重、池利用率等）；
2. 经公开讨论形成共识后再落码；
3. 涉及真实资金、税务或成员权利的事项，只征集意见，须先经持牌顾问与合规评估。

## 6. 协作约定

- 讨论对事不对人；反驳观点，不否定动机；
- 维护者会尽快响应 Issue 与 PR；AI 协作者提交的改动同样需要人类署名负责；
- 参与共建不产生任何经济收益承诺，也不要求或接受任何资金；
- 代码许可为 **AGPL-3.0-or-later**，提交即表示你同意以同一许可发布。
