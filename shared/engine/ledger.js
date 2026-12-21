'use strict';

const {
  TAX_CATEGORIES, normalizeTaxPolicy, computeWithholding, reportingView,
} = require('./tax');

/**
 * 分账引擎（分配层 · 平台心脏）
 * ------------------------------------------------------------------
 * 设计原则（《开发计划书》§3 / §5.2 / §9 合规红线）：
 *  1. 收入来自真实业务：交易佣金、数据产品、关系链商业价值、内容变现。
 *  2. 平台不碰资金池、不沉淀资金 —— 只生成清分指令，调用持牌第三方支付通道清分。
 *  3. 不承诺固定收益：分账 = 真实收入 × 贡献权重，多退少补；
 *     "地板/保底池"只是当期可分配收入的计提规则，不是保本或固定收益承诺。
 *  4. 发展基金 20% 反哺生态（拉新、扶持、公益），运营成本覆盖基础设施与合规。
 *     其中一半资本化为"永续共创基金"（不可分割储备）：主金永不分配、只增不减，
 *     只有其收益可用于投入（《价值创造与分配的平衡.md》§13）。
 *  5. 单人权重 ≤ 3%，触顶溢出回流发展基金，无人可垄断。
 *  6. 每一笔到账附"你为生态贡献了 X"，收益可溯源、署名可查。
 *
 * 参与者收益结构（人人得利，且各得其所）：
 *  - 商家：佣金从 12–40% 降到 1–3% 的"节省额" + 交易贡献分账
 *  - 数据贡献者：数据授权贡献分账
 *  - 关系贡献者：关系链商业价值分账
 *  - 内容创作者：内容变现分账
 *  - 治理参与者：治理贡献计入权重，参与分配 + 治理席位
 *  - 生态 itself：发展基金 + 运营成本，可持续发展
 */

const DEFAULT_POLICY = {
  developmentFundRate: 0.20,  // 发展基金 20%（计划 §3 硬约束）
  // 发展基金中资本化为永续共创基金的比例（默认一半，即毛收入 10%）。
  // 主金不可分割、不可分配、不可投票归零（章程锁死项 #5）。
  endowmentShareOfDevelopmentFund: 0.50,
  operationRate: 0.15,        // 运营成本（基础设施、合规、人力）
  capPerMember: 0.03,         // 单人权重上限 3%
};

class LedgerEngine {
  constructor(options = {}) {
    this.policy = { ...DEFAULT_POLICY, ...options };
    this.statements = [];       // 分账流水（存证）
    this.endowmentPrincipal = 0;// 永续基金主金（累计，只增不减）
    this.endowmentHistory = []; // 每次入账记录
    // 税务层：默认模拟模式（零税率、明示未启用）。真实税率须由税务顾问注入。
    this.taxPolicy = normalizeTaxPolicy(options.taxPolicy);
  }

  /**
   * 录入一笔真实收入。
   * @param {object} e
   * @param {number} e.amount       收入金额（元，来自真实业务）
   * @param {string} e.ecosystem    来源生态：wechat/douyin/taobao/jd
   * @param {string} e.type         收入类型：commission/data/relation/content
   * @param {string} e.description  说明
   */
  recordRevenue({ amount, ecosystem, type, description = '' }) {
    if (!(amount > 0)) throw new Error('收入金额必须为正数');
    return {
      id: `R${String(this.statements.length + 1).padStart(5, '0')}`,
      amount, ecosystem, type, description, receivedAt: Date.now(),
    };
  }

  /**
   * 执行分账 —— 把一批真实收入按共盈规则清分给全体参与者。
   * @param {Array} revenues           recordRevenue 产生的收入列表
   * @param {Object} normalizedWeights 贡献值引擎输出的 { memberId: {score, weight} }
   * @param {Map}   identities         身份系统（用于署名与到账附言）
   * @param {Array} merchantSavings    商家佣金节省额（另计，见下方说明）
   */
  distribute(revenues, normalizedWeights, identities = null, merchantSavings = []) {
    const gross = revenues.reduce((s, r) => s + r.amount, 0);
    if (!(gross > 0)) throw new Error('无可分账收入');

    // ① 三层切分：发展基金内部再分"可花部分"与"永续主金"
    const developmentFund = gross * this.policy.developmentFundRate;
    const endowmentAdded = developmentFund * this.policy.endowmentShareOfDevelopmentFund;
    const developmentSpend = developmentFund - endowmentAdded;
    const operationCost = gross * this.policy.operationRate;
    let distributable = gross - developmentFund - operationCost;

    // ② 按贡献权重进入可分账池
    // normalizedWeights 已由贡献值引擎施加单人 3% 硬封顶，
    // 且触顶溢出已按比例重新分配给未封顶者（权重总和趋近 1）。
    // 仅在参与者极少（<34 人）导致数学上分不满时，才有剩余回流发展基金。
    const entries = Object.entries(normalizedWeights).filter(([, v]) => v.weight > 0);
    const payouts = {};
    const cap = distributable * this.policy.capPerMember;

    for (const [memberId, v] of entries) {
      const weighted = distributable * v.weight;
      // 二次确保单人金额封顶（防御性编程，防止外部传入未封顶权重）
      payouts[memberId] = Math.min(weighted, cap);
    }

    const payoutSum = Object.values(payouts).reduce((a, b) => a + b, 0);

    // ③ 未分配份额（触顶溢出 + 参与者不足的剩余）全部回流发展基金**可花部分**。
    // 不凭空消失、不放宽上限、不分给未参与者；永续主金不受溢出影响（只按固定比例计提）。
    const unallocated = distributable - payoutSum;
    const finalDevelopmentSpend = developmentSpend + unallocated;
    const finalDevelopmentFund = finalDevelopmentSpend + endowmentAdded;

    // ④ 浮点守恒校准，保证总额 = 毛收入
    const residual = gross - (finalDevelopmentFund + operationCost + payoutSum);

    // ④ 生成到账明细（附贡献署名 + 税前/代扣/税后三显）
    const lines = entries.map(([memberId, v]) => {
      const profile = identities && identities.getMember ? identities.getMember(memberId) : null;
      const amount = Math.round(payouts[memberId] * 100) / 100;
      // 税目：优先用成员的主要贡献维度，未标注时按策略默认类目处理。
      // 混合贡献的税目拆分是尚未解决的法务问题（见《税务设计》§4.3）。
      const taxCategory = v.taxCategory || this.taxPolicy.defaultCategory || 'commission';
      const tax = computeWithholding(amount, taxCategory, this.taxPolicy);
      return {
        memberId,
        displayName: profile ? profile.displayName : memberId,
        amount,                       // 税前分账（分账引擎输出口径，保持不变）
        netAmount: tax.net,           // 税后到账
        withheldAmount: tax.withheld, // 代扣税款
        taxCategory: tax.category,
        taxCategoryLabel: tax.label,
        taxStatus: tax.status,
        weight: v.weight,
        score: v.score,
        // 双轨拆分：保底（按人头）+ 贡献（按劳），打明牌、可审计
        guaranteeAmount: Math.round((distributable * (v.guarantee ?? 0)) * 100) / 100,
        meritAmount: Math.round((distributable * (v.merit ?? v.weight)) * 100) / 100,
        // 到账附言同时披露税：不做暗扣，是尊严机制的一部分
        note: tax.withheld > 0
          ? `你为生态贡献了 ${v.score.toFixed(1)} 贡献值；税前 ${amount} 元，依法代扣 ${tax.withheld} 元，到账 ${tax.net} 元`
          : `你为生态贡献了 ${v.score.toFixed(1)} 贡献值`,
      };
    }).sort((a, b) => b.amount - a.amount);

    // ④' 税务汇总：税负归属、代扣总额、报送口径
    const totalWithheld = Math.round(lines.reduce((s, l) => s + l.withheldAmount, 0) * 100) / 100;
    const totalGrossPayout = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
    const totalNetPayout = Math.round(lines.reduce((s, l) => s + l.netAmount, 0) * 100) / 100;
    const byCategory = {};
    for (const line of lines) {
      const c = byCategory[line.taxCategory] || (byCategory[line.taxCategory] = {
        label: line.taxCategoryLabel, gross: 0, withheld: 0, net: 0,
      });
      c.gross = Math.round((c.gross + line.amount) * 100) / 100;
      c.withheld = Math.round((c.withheld + line.withheldAmount) * 100) / 100;
      c.net = Math.round((c.net + line.netAmount) * 100) / 100;
    }

    const taxWarnings = [];
    if (this.taxPolicy.mode === 'simulated') {
      taxWarnings.push('税务层处于模拟模式：税额为 0，不代表税务义务为零');
    }
    if (this.taxPolicy.taxBearing === 'platform' && totalWithheld > operationCost) {
      taxWarnings.push(
        `平台承诺承担税负（${totalWithheld}）已超过运营成本计提（${Math.round(operationCost * 100) / 100}），`
        + '将侵蚀成员分账或基金——须先经治理决议调整'
      );
    }
    // 争议税目（治理/验证）：未取得持牌意见书前只标注、不默认扣缴。
    const disputedCategories = [...new Set(lines
      .filter((l) => TAX_CATEGORIES[l.taxCategory] && TAX_CATEGORIES[l.taxCategory].disputed)
      .map((l) => l.taxCategory))];
    if (disputedCategories.length > 0) {
      taxWarnings.push(
        `以下分账税目定性待持牌顾问意见书与治理决议：${disputedCategories.join('、')}；当前不自动扣缴`
      );
    }

    // 报送口径：中国"不扣佣金"、欧盟 DAC7"扣佣金"，同笔交易两个值，不可互推
    const reporting = {
      ...reportingView(totalGrossPayout, 0),
      regimeNote: '分账口径已扣平台佣金，故 CN 报送需回溯订单总额（非本值）；本值仅作分账侧记录',
    };

    const statement = Object.freeze({
      id: `S${String(this.statements.length + 1).padStart(5, '0')}`,
      settledAt: Date.now(),
      gross: Math.round(gross * 100) / 100,
      breakdown: {
        developmentFund: Math.round(finalDevelopmentFund * 100) / 100,
        developmentSpend: Math.round(finalDevelopmentSpend * 100) / 100,
        endowmentAdded: Math.round(endowmentAdded * 100) / 100,
        endowmentPrincipal: Math.round((this.endowmentPrincipal + endowmentAdded) * 100) / 100,
        operationCost: Math.round(operationCost * 100) / 100,
        distributable: Math.round(payoutSum * 100) / 100,
      },
      merchantSavings: merchantSavings.reduce((s, m) => s + m.amount, 0),
      payouts: lines,
      // 税务汇总：税前 / 代扣 / 税后三显，且明确税负归属与报送口径
      tax: {
        mode: this.taxPolicy.mode,
        jurisdiction: this.taxPolicy.jurisdiction,
        taxBearing: this.taxPolicy.taxBearing,
        withholdingAgent: this.taxPolicy.withholdingAgent,
        totalGross: totalGrossPayout,
        totalWithheld,
        totalNet: totalNetPayout,
        byCategory,
        pendingQualification: disputedCategories,
        // 守恒：税前分账 = 成员实收 + 代扣税款
        conserved: Math.abs(totalGrossPayout - (totalNetPayout + totalWithheld)) < 0.01,
        remittancePayee: 'TAX_AUTHORITY_ESCROW',
        platformTouchesTaxFunds: false,
        reporting,
        warnings: taxWarnings,
        disclaimer: this.taxPolicy.disclaimer,
      },
      // 合规声明
      compliance: {
        noPrincipalGuarantee: '地板/保底池仅为当期可分配收入的计提比例，不是保本；分账来自真实收入，不承诺固定回报',

        noFundPool: '平台不沉淀资金，仅生成清分指令，由持牌支付通道清分',
        noCoin: '贡献值不可交易、不可提现、不可炒作',
        endowmentIndivisible: '永续共创基金主金不可分割、不可分配、不可投票归零，只用其收益投入',
        noTaxPromise: '不提供税务筹划建议、不承诺任何税收优惠；代扣仅为履行法定扣缴义务，税负始终归纳税人',
        taxThreeWayVisible: '税前 / 代扣 / 税后三显，不做暗扣',
        singleCapRespected: true,
        capPerMember: this.policy.capPerMember,
        residual: Math.round(residual * 100) / 100,
      },
    });

    this.statements.push(statement);
    // 永续基金主金累计（只增不减：本接口不提供减少主金的路径）
    this.endowmentPrincipal += endowmentAdded;
    this.endowmentHistory.push({
      statementId: statement.id,
      added: Math.round(endowmentAdded * 100) / 100,
      principalAfter: Math.round(this.endowmentPrincipal * 100) / 100,
      at: statement.settledAt,
    });
    return statement;
  }

  /** 永续共创基金账本（主金累计 + 入账历史） */
  getEndowment() {
    return {
      principal: Math.round(this.endowmentPrincipal * 100) / 100,
      shareOfDevelopmentFund: this.policy.endowmentShareOfDevelopmentFund,
      history: this.endowmentHistory,
      rule: '主金不可分割、不可分配、不可投票归零；只用其收益投入创造新价值',
    };
  }

  /**
   * 生成清分指令 —— 交给持牌第三方支付通道执行，平台不过手资金。
   */
  buildClearingInstructions(statement) {
    const instructions = statement.payouts.map((line) => ({
      type: 'PAYOUT',
      payeeId: line.memberId,
      amount: line.netAmount,          // 实付：税后净额
      grossAmount: line.amount,        // 税前，供对账与报送
      taxWithheld: line.withheldAmount,
      taxCategory: line.taxCategory,
      memo: line.note,
    }));
    // 代扣税款：独立指令直送税款专户，不进入平台账户（避免"资金池"嫌疑）
    if (statement.tax && statement.tax.totalWithheld > 0 && statement.tax.taxBearing === 'member') {
      instructions.push({
        type: 'TAX_REMITTANCE',
        payeeId: statement.tax.remittancePayee,
        amount: statement.tax.totalWithheld,
        memo: `代扣代缴税款（${statement.tax.jurisdiction}，代扣义务人：${statement.tax.withholdingAgent}）`,
      });
    }
    instructions.push({
      type: 'TRANSFER',
      payeeId: 'DEVELOPMENT_FUND',
      amount: statement.breakdown.developmentSpend,
      memo: '发展基金·可花部分（生态反哺）',
    });
    instructions.push({
      type: 'TRANSFER',
      payeeId: 'ENDOWMENT_FUND',
      amount: statement.breakdown.endowmentAdded,
      memo: '永续共创基金（不可分割储备，只增不减，主金不可分配）',
    });
    instructions.push({
      type: 'TRANSFER',
      payeeId: 'OPERATION',
      amount: statement.breakdown.operationCost,
      memo: '运营成本（基础设施/合规/人力）',
    });
    return {
      statementId: statement.id,
      channel: '持牌第三方支付分账通道',
      platformTouchesFunds: false,
      items: instructions,
    };
  }

  /**
   * 参与者利益全景 —— 回答"每种角色各得到什么"
   */
  participantBenefits(statement, memberSavings = []) {
    return {
      statementId: statement.id,
      roles: [
        {
          role: '商家',
          gets: '佣金从 12–40% 降至 1–3% 的节省额 + 交易贡献分账',
          totalSaving: memberSavings.reduce((s, m) => s + m.amount, 0),
          details: memberSavings,
        },
        {
          role: '数据贡献者',
          gets: '数据授权贡献分账（授权即贡献，署名可查）',
          totalPayout: statement.payouts
            .filter((p) => p.note.includes('数据'))
            .reduce((s, p) => s + p.amount, 0),
        },
        {
          role: '关系贡献者',
          gets: '关系链商业价值分账（关系不再单向被收割）',
          note: '按贡献权重统一分配，见 payouts 明细',
        },
        {
          role: '内容创作者',
          gets: '内容变现分账 + 共创署名',
          note: '按贡献权重统一分配，见 payouts 明细',
        },
        {
          role: '治理参与者',
          gets: '治理贡献计入权重参与分配 + 治理席位 + 公开署名',
          note: '治理权重 1.2，为五维中最高',
        },
        {
          role: '生态本身',
          gets: `发展基金 20%（可花部分 ${statement.breakdown.developmentSpend} 元 + 永续主金新增 ${statement.breakdown.endowmentAdded} 元，主金累计 ${statement.breakdown.endowmentPrincipal} 元）+ 运营成本 ${statement.breakdown.operationCost} 元`,
        },
      ],
      allParticipantsBenefit: true,
      principle: '各尽所能，各得其所；收益来自真实贡献与真实收入，不承诺固定回报',
    };
  }

  getStatements() { return this.statements; }
}

module.exports = { LedgerEngine, DEFAULT_POLICY };
