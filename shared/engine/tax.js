'use strict';

/**
 * 税务层（Tax Layer）—— 分配机制的第四条边界
 * ------------------------------------------------------------------
 * 为什么单独成层：分账引擎只管"分出多少钱"，税务层负责回答三个不同的问题——
 *   ① 这笔钱在税法上是什么（税目 / 所得性质）
 *   ② 谁负有申报或扣缴义务（平台？通道？成员自己？）
 *   ③ 税负最终由谁承担（成员 / 平台 / 无人，即未达起征点）
 * 把这三件事混为一谈，就会出现两种致命错误：
 *   - 平台以为"不碰资金 = 没有税务义务"（错：支付方通常即扣缴义务人）
 *   - 平台"替所有人交税"（错：税负是成员的法定义务，代付会侵蚀贡献分账与基金）
 *
 * 设计纪律（与《税务设计》文档一一对应）：
 *  1. **不硬编码税率**：法律形式未定之前，默认 simulated 模式（零税率 + 明示未启用）。
 *     任何真实税率必须由持牌税务顾问按最终法域与主体形式出具意见后注入 policy。
 *  2. **税前分账 + 显式税目**：每笔分账同时保留 gross / withheld / net，
 *     不做"暗扣"。成员看到的是"税前 X、代扣 Y、到账 Z"。
 *  3. **代扣税款不进入平台账户**：作为独立清分指令直送税款专户（见 ledger）。
 *  4. **报送义务独立于资金流**：平台不碰资金，仍可能是报送/扣缴义务人（见 REPORTING_REGIMES）。
 *  5. **治理分账标 disputed**：公民参与被货币化征税是否成立，尚无共识，代码里显式标注。
 *
 * ⚠️ 本模块不含任何法律意见；REPORTING_REGIMES 是"法规事实快照"，随法规变化更新。
 */

/**
 * 税目表：八维贡献 → 可能的所得性质。
 * candidates 为各法域可能的定性（按可能性排序），最终以税务顾问意见为准。
 * disputed=true 表示定性本身存在实质争议，不得由工程侧单方决定。
 */
const TAX_CATEGORIES = {
  commission: {
    id: 'commission',
    label: '交易佣金分成',
    candidates: ['经营所得', '劳务报酬', '销售折让'],
    disputed: false,
    note: '成员因促成交易取得的分成；商家侧的"佣金节省"不是所得，不在此列',
  },
  data: {
    id: 'data',
    label: '数据授权收益',
    candidates: ['特许权使用费', '财产租赁所得', '经营所得'],
    disputed: false,
    note: '数据授权对价；若为"数据产品分成"则更接近经营所得',
  },
  relation: {
    id: 'relation',
    label: '关系链分账',
    candidates: ['劳务报酬', '经营所得'],
    disputed: false,
    note: '关系链商业价值的分配，非"介绍费"，故不按佣金定性',
  },
  content: {
    id: 'content',
    label: '内容分成',
    candidates: ['劳务报酬', '稿酬所得', '经营所得'],
    disputed: false,
    note: '',
  },
  governance: {
    id: 'governance',
    label: '治理参与分账',
    candidates: ['非应税（成员权利行使）', '偶然所得', '劳务报酬'],
    disputed: true,
    note: '★ 核心争议：一人一票的成员权利行使若被认定为应税所得，等于对公民参与征税。'
      + '在治理决议前，本类目应保持"可暂缓入账"状态，不得默认按劳务报酬扣缴。',
  },
  time: {
    id: 'time',
    label: '时间贡献分账',
    candidates: ['劳务报酬', '经营所得'],
    disputed: false,
    note: '须同时具备"非劳动关系"声明；周上限 20h 的设计即为避免被认定为事实雇佣',
  },
  ops: {
    id: 'ops',
    label: '运营贡献分账',
    candidates: ['劳务报酬', '经营所得'],
    disputed: false,
    note: '可验证运营事件的对价',
  },
  verification: {
    id: 'verification',
    label: '验证贡献分账',
    candidates: ['劳务报酬', '经营所得'],
    // 与治理分账同列争议：验证是"元贡献"，错验还产生负分，
    // 所得定性须与治理分账一并交给持牌顾问（讨论账本 C10 / T14）。
    disputed: true,
    note: '验证他人贡献的对价；错验扣分只冲减贡献权重，不产生负税额。'
      + '定性待税务意见书，未配置税率时不得默认按劳务报酬扣缴。',
  },
};

/**
 * 贡献类型 → 税目 id 的映射。
 * 一个成员可能同时有多维贡献；ledger 使用"主贡献维度 + 策略兜底"近似，
 * 该近似已明示于《税务设计》§4.2，G1 首次真实分账前须复核是否改为拆账。
 */
const TAX_CATEGORY_BY_CONTRIBUTION_TYPE = Object.freeze({
  trade: 'commission',
  data: 'data',
  relation: 'relation',
  content: 'content',
  governance: 'governance',
  time: 'time',
  ops: 'ops',
  verification: 'verification',
});

/**
 * 报送义务快照（法规事实，非法律意见）。
 * 关键洞察：报送义务来自"促成交易并知晓金额"，与"是否经手资金"无关。
 * asOf 字段用于提醒复核——法规会变，本表必须随变化更新。
 */
const REPORTING_REGIMES = [
  {
    id: 'CN-PLATFORM-INFO',
    jurisdiction: 'CN',
    asOf: '2026-12',
    authority: '国务院令第810号《互联网平台企业涉税信息报送规定》+ 税务总局公告2025年第15号',
    effectiveFrom: '2025-06-20',
    triggers: ['网络商品销售平台', '服务类平台', '灵活用工平台', '为平台内经营者提供营利性服务的小程序/快应用'],
    reportScope: ['平台企业基本信息', '平台内经营者与从业人员身份信息', '收入信息（总额/退款/净额）'],
    cadence: '基本信息：业务起 30 日内；身份与上季度收入：季度终了次月内',
    criticalRule: '报送的收入净额 = 收入总额 - 退款，**不扣除平台佣金/服务费**',
    pitfall: '若本项目仅报送"扣佣后净额"，将构成少报收入口径错误',
    notTaxItself: '报送不等于征税，也不新设纳税义务',
  },
  {
    id: 'EU-DAC7',
    jurisdiction: 'EU',
    asOf: '2026-12',
    authority: 'Council Directive (EU) 2021/514 (DAC7)，2023-01-01 适用',
    effectiveFrom: '2023-01-01',
    triggers: ['不动产租赁', '个人服务', '商品销售', '运输工具租赁'],
    reportScope: ['卖家身份（含 TIN）', 'consideration 总额', '平台收取的费用/佣金/预扣税', '交易笔数'],
    cadence: '按年度报告期，季度汇总',
    threshold: '货物类：年交易 <30 笔且 ≤€2,000 可豁免（excluded seller）',
    criticalRule: 'consideration = 扣除平台费用、佣金及代扣税后的净额',
    pitfall: '与中国"不扣佣金"口径相反；同一笔交易须能同时产出 gross 与 net 两个报送值',
    notTaxItself: '报告义务不改变各成员国实体税法下的纳税义务',
  },
];

/** 默认税务策略：模拟模式 —— 零税率、明示未启用、不得用于任何对外承诺 */
const SIMULATED_POLICY = Object.freeze({
  mode: 'simulated',              // simulated | active
  jurisdiction: 'UNSPECIFIED',
  withholdingAgent: 'third_party_channel', // 代扣执行方
  taxBearing: 'member',           // member | platform
  thresholdPerPayout: 0,          // 单笔低于此额不代扣（仍报送）
  rates: {},                      // { [categoryId]: 0.2 }
  defaultCategory: 'commission',  // 未标注税目时的兜底类目
  // 争议类目（治理/验证）即便配置了税率也不自动启用：
  // 必须由持牌顾问出具定性意见并在治理决议中显式放行。
  allowDisputedRates: false,
  currency: 'CNY',
  disclaimer: '模拟模式：未启用真实税率，所有税额为 0；不得用于任何对外收益或税务承诺',
});

/**
 * 归一化外部传入的税务策略（允许部分覆盖）。
 */
function normalizeTaxPolicy(overrides = {}) {
  const policy = { ...SIMULATED_POLICY, ...overrides };
  policy.rates = { ...(overrides.rates || {}) };
  if (policy.mode !== 'simulated' && policy.mode !== 'active') {
    throw new Error(`未知的税务模式：${policy.mode}（仅支持 simulated / active）`);
  }
  if (policy.taxBearing !== 'member' && policy.taxBearing !== 'platform') {
    throw new Error(`未知的税负承担方：${policy.taxBearing}`);
  }
  if (policy.mode === 'active' && policy.jurisdiction === 'UNSPECIFIED') {
    throw new Error('启用真实税务模式必须声明 jurisdiction（法域），否则税目无法定性');
  }
  for (const [cat, rate] of Object.entries(policy.rates)) {
    if (!TAX_CATEGORIES[cat]) throw new Error(`未知税目：${cat}`);
    if (!(rate >= 0 && rate <= 1)) throw new Error(`税率必须在 0–1 之间：${cat}=${rate}`);
  }
  if (!TAX_CATEGORIES[policy.defaultCategory]) {
    throw new Error(`未知兜底税目：${policy.defaultCategory}`);
  }
  const disputedRates = Object.keys(policy.rates).filter((cat) => TAX_CATEGORIES[cat].disputed);
  if (disputedRates.length > 0 && policy.allowDisputedRates !== true) {
    throw new Error(`争议税目须持牌顾问意见 + 治理决议显式放行后方可配置：${disputedRates.join('、')}`);
  }
  if (TAX_CATEGORIES[policy.defaultCategory].disputed && policy.allowDisputedRates !== true) {
    throw new Error(`兜底税目不得设为未放行的争议类目：${policy.defaultCategory}`);
  }
  return policy;
}

/**
 * 计算单笔分账的税额与净额。
 * @param {number} gross     税前分账金额
 * @param {string} category  税目 id
 * @param {object} policy    normalizeTaxPolicy 的输出
 * @returns {{gross,withheld,net,rate,status,category,label,disputed,note}}
 */
function computeWithholding(gross, category, policy) {
  const meta = TAX_CATEGORIES[category];
  if (!meta) throw new Error(`未知税目：${category}`);
  if (!(gross >= 0)) throw new Error('分账金额不能为负');

  const round = (n) => Math.round(n * 100) / 100;
  const base = {
    category,
    label: meta.label,
    disputed: !!meta.disputed,
    note: meta.note,
    gross: round(gross),
    rate: 0,
    withheld: 0,
    net: round(gross),
    status: 'simulated',
  };

  if (policy.mode === 'simulated') return base;

  if (policy.thresholdPerPayout > 0 && gross < policy.thresholdPerPayout) {
    return { ...base, status: 'below_threshold' }; // 报送但不扣缴
  }

  const rate = policy.rates[category] || 0;
  if (rate === 0) return { ...base, status: 'no_rate_configured' };

  const withheld = round(gross * rate);
  const net = round(gross - withheld);
  return {
    ...base,
    rate,
    withheld,
    net,
    // 平台承担的，成员实际到手不变，税负出运营成本
    status: policy.taxBearing === 'platform' ? 'borne_by_platform' : 'withheld',
  };
}

/**
 * 报送口径提醒：同一笔交易在中/欧两套规则下需要不同的报送值。
 * 这是"双主场"数据模型必须保留 gross 与 net 双字段的技术依据。
 */
function reportingView(grossCommission, platformFee) {
  const round = (n) => Math.round(n * 100) / 100;
  return {
    // 中国口径：收入净额 = 总额 - 退款，不扣佣金
    cnReportedNet: round(grossCommission),
    // 欧盟 DAC7 口径：consideration = 扣除平台费用/佣金/代扣税
    euConsideration: round(grossCommission - platformFee),
    note: '两口径不可互推；若只存一个字段，必然在其中一侧构成错报',
  };
}

/** 某法域下的报送义务摘要 */
function reportingObligations(jurisdiction) {
  const j = (jurisdiction || '').toUpperCase();
  const hit = REPORTING_REGIMES.filter((r) => r.jurisdiction === j);
  return {
    jurisdiction: j || 'UNSPECIFIED',
    regimes: hit,
    known: hit.length > 0,
    // 未登记的法域不是"没有义务"，而是"尚未完成调研"
    warning: hit.length === 0
      ? '该法域尚未登记报送规则——不等于无义务，进入该市场前必须补齐法律调研'
      : null,
  };
}

module.exports = {
  TAX_CATEGORIES,
  TAX_CATEGORY_BY_CONTRIBUTION_TYPE,
  REPORTING_REGIMES,
  SIMULATED_POLICY,
  normalizeTaxPolicy,
  computeWithholding,
  reportingView,
  reportingObligations,
};