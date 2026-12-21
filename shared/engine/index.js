'use strict';

/**
 * 共盈机制统一编排器（CommonGain Engine）
 * ------------------------------------------------------------------
 * 把计量层 / 身份层 / 分配层串成一条可运行的流水线：
 *   注册共建者 → 记录八维贡献 → 计算权重 → 录入真实收入
 *   → 分账（含永续基金计提）→ 生成清分指令 → 输出"人人得利"全景
 *
 * 另有治理工具：章程锁死项（CHARTER_LOCKS）、参数阶梯与情景扫描（policyLadder）。
 * 这是四个生态 APP（随行/当家/东家/数盈）共同调用的中枢。
 */

const { ContributionEngine, CONTRIBUTION_TYPES } = require('./contribution');
const { IdentitySystem, BADGES, CHARTER_LOCKS, MEMBER_SHARE } = require('./identity');
const { LedgerEngine, DEFAULT_POLICY } = require('./ledger');
const { DEFAULT_LADDER, resolve: resolvePolicy, sweep: sweepPolicy, gini } = require('./policyLadder');
const {
  TAX_CATEGORIES, TAX_CATEGORY_BY_CONTRIBUTION_TYPE, REPORTING_REGIMES, SIMULATED_POLICY,
  normalizeTaxPolicy, computeWithholding, reportingView, reportingObligations,
} = require('./tax');

class CommonGainEngine {
  constructor(options = {}) {
    this.contribution = new ContributionEngine(options);
    this.identity = new IdentitySystem(options);
    this.ledger = new LedgerEngine(options);
    this.revenues = [];
    this.merchantSavings = [];
  }

  /** 注册共建者（即时获得尊严证书） */
  register(member) { return this.identity.register(member); }

  /** 记录贡献（八维） */
  contribute(record) { return this.contribution.record(record); }

  /** 录入真实收入 */
  addRevenue(revenue) {
    const line = this.ledger.recordRevenue(revenue);
    this.revenues.push(line);
    return line;
  }

  /** 录入商家佣金节省额（商家直接得利） */
  addMerchantSaving(saving) {
    this.merchantSavings.push(saving);
    return saving;
  }

  /** 执行共盈分账 */
  settle(options = {}) {
    const fairness = this.contribution.getFairnessReport(options.atTime);
    const weights = this.contribution.getNormalizedWeights(options.atTime);
    // 税目按"主贡献维度 + 策略兜底"近似标注（税务设计 §4.2）：
    // 治理/验证类争议税目不会被误标成交易佣金去自动扣缴。
    const primaryTypes = this.contribution.getPrimaryContributionTypes(options.atTime);
    for (const [memberId, w] of Object.entries(weights)) {
      const mapped = TAX_CATEGORY_BY_CONTRIBUTION_TYPE[primaryTypes[memberId]];
      if (mapped) w.taxCategory = mapped;
    }
    const statement = this.ledger.distribute(
      this.revenues, weights, this.identity, this.merchantSavings
    );
    const clearing = this.ledger.buildClearingInstructions(statement);
    const benefits = this.ledger.participantBenefits(statement, this.merchantSavings);
    return { statement, clearing, benefits, weights, fairness };
  }

  /** 共建者首屏（尊严体验） */
  firstScreen(memberId) { return this.identity.getFirstScreen(memberId); }

  /**
   * 系统全景快照
   * "创造价值最大化"的量化口径：
   *  - totalValueCreated = 平台毛收入 + 为商家节省的佣金
   *    这是生态参与者共同创造的真实性价值（蛋糕总量）。
   *  - valueCreationLeverage = 每 1 元参与者分账，撬动多少元总价值创造。
   *    机制目标不是把存量蛋糕切细，而是让蛋糕本身最大化。
   */
  snapshot(atTime = Date.now()) {
    const revenueTotal = this.revenues.reduce((s, r) => s + r.amount, 0);
    const merchantSavingTotal = this.merchantSavings.reduce((s, m) => s + m.amount, 0);
    const lastStatement = this.ledger.getStatements().slice(-1)[0];
    const distributed = lastStatement ? lastStatement.breakdown.distributable : 0;
    return {
      members: this.identity.members.size,
      revenueTotal,
      merchantSavingTotal,
      totalValueCreated: revenueTotal + merchantSavingTotal, // ★ 北极星：创造的总价值
      valueCreationLeverage: distributed > 0
        ? Math.round(((revenueTotal + merchantSavingTotal) / distributed) * 100) / 100
        : 0,
      contributionsByEcosystem: this.contribution.getScoresByEcosystem(atTime),
      statements: this.ledger.getStatements().length,
      fairness: this.contribution.getFairnessReport(atTime),
    };
  }
}

module.exports = {
  CommonGainEngine,
  ContributionEngine, CONTRIBUTION_TYPES,
  IdentitySystem, BADGES, CHARTER_LOCKS, MEMBER_SHARE,
  LedgerEngine, DEFAULT_POLICY,
  DEFAULT_LADDER, resolvePolicy, sweepPolicy, gini,
  TAX_CATEGORIES, TAX_CATEGORY_BY_CONTRIBUTION_TYPE, REPORTING_REGIMES, SIMULATED_POLICY,
  normalizeTaxPolicy, computeWithholding, reportingView, reportingObligations,
};
