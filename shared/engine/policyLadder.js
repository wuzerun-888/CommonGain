'use strict';

/**
 * 参数阶梯与情景扫描（治理/后台工具 · Node 专用）
 * ------------------------------------------------------------------
 * 依据《价值创造与分配的平衡.md》§14：
 *  1. 阶梯化：参数随可验证里程碑自动触发，不靠临时投票；
 *  2. 死区限速：单次调整 ≤ maxDeltaPerStep，两次调整间隔 ≥ minIntervalDays；
 *  3. 分级只升不降：地板占比、永续基金留存只升不降；斜坡 = 1 − 地板，随之反向；
 *  4. 确定性扫描：审计证据一律由本模块的确定性计算产出（LLM 只做探索性分析，不作证据）。
 *
 * 创业期条款（回应体检发现的"冷启动激励真空"）：成员规模未过阈值时，
 * 地板下调至 25%（斜坡 75%），成员破万自动回归 30% —— 早期创造者拿到更陡的斜坡，
 * 但这是**预设阶梯**而非临时投票，且只在地板未升上去之前生效一次。
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULT_LADDER = Object.freeze({
  version: 'v1',
  bootstrap: {
    when: { maxMembers: 10000 },
    params: { guaranteeRatio: 0.25 },
    note: '创业期：地板 25%（斜坡 75%），成员破万自动进入阶梯',
  },
  steps: [
    { id: 'growth',      milestone: { members: 10000 },        delta: { guaranteeRatio: 0.05 }, note: '地板回归 30%' },
    { id: 'maturity',    milestone: { members: 100000 },       delta: { guaranteeRatio: 0.02 }, note: '地板升至 32%' },
    { id: 'endowment-1', milestone: { monthlyRevenue: 1000000 },  delta: { endowmentShareOfDevelopmentFund: 0.10 }, note: '永续基金留存上调至 60%' },
    { id: 'endowment-2', milestone: { monthlyRevenue: 10000000 }, delta: { endowmentShareOfDevelopmentFund: 0.10 }, note: '永续基金留存上调至 70%' },
  ],
  caps: { guaranteeRatio: 0.40, endowmentShareOfDevelopmentFund: 0.70 },
  limits: { maxDeltaPerStep: 0.05, minIntervalDays: 90 },
});

function clamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }

/**
 * 按里程碑解析参数。纯函数，不修改入参。
 * @param {object} current 当前参数（如 { guaranteeRatio: 0.30, endowmentShareOfDevelopmentFund: 0.50 }）
 * @param {object} metrics 可验证里程碑数据（{ members, monthlyRevenue }）
 * @param {object} [ctx]   { appliedSteps:[], bootstrapApplied:boolean, lastAdjustmentAt, now }
 * @param {object} [ladder]
 * @returns {{params:object, applied:object[], skipped:object[], ladderVersion:string}}
 */
function resolve(current, metrics, ctx = {}, ladder = DEFAULT_LADDER) {
  const params = { ...current };
  const applied = [];
  const skipped = [];
  const now = ctx.now ?? Date.now();
  let lastAt = ctx.lastAdjustmentAt ?? 0;
  const appliedIds = new Set(ctx.appliedSteps || []);
  const members = metrics.members ?? 0;

  // 创业期条款：一次性、只在成员未过阈值时生效（且只向下调地板）
  if (ladder.bootstrap && !ctx.bootstrapApplied && members <= ladder.bootstrap.when.maxMembers) {
    const floorKey = 'guaranteeRatio';
    const target = ladder.bootstrap.params[floorKey];
    if (params[floorKey] != null && target < params[floorKey]) {
      params[floorKey] = target;
      applied.push({ id: 'bootstrap', note: ladder.bootstrap.note });
    }
  }

  for (const step of ladder.steps) {
    if (appliedIds.has(step.id)) continue;
    const met = Object.entries(step.milestone).every(([k, v]) => (metrics[k] ?? 0) >= v);
    if (!met) continue;

    // 冷却期：两次调整之间至少间隔 minIntervalDays
    if (now - lastAt < ladder.limits.minIntervalDays * DAY_MS) {
      skipped.push({ id: step.id, reason: '冷却期未满' });
      continue;
    }

    const next = { ...params };
    for (const [key, delta] of Object.entries(step.delta)) {
      const before = next[key];
      if (before == null) continue;
      // 死区限速：单步幅度不超过上限
      let d = clamp(delta, -ladder.limits.maxDeltaPerStep, ladder.limits.maxDeltaPerStep);
      // 只升不降（地板、永续留存）
      if (d < 0) d = 0;
      next[key] = clamp(before + d, 0, ladder.caps[key] ?? 1);
    }
    params.guaranteeRatio = next.guaranteeRatio ?? params.guaranteeRatio;
    params.endowmentShareOfDevelopmentFund = next.endowmentShareOfDevelopmentFund ?? params.endowmentShareOfDevelopmentFund;
    applied.push({ id: step.id, note: step.note });
    lastAt = now;
  }

  return { params, applied, skipped, ladderVersion: ladder.version };
}

/** 基尼系数（0 = 完全均等，1 = 完全集中） */
function gini(values) {
  const v = (values || []).filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const n = v.length;
  if (n === 0) return 0;
  const sum = v.reduce((s, x) => s + x, 0);
  if (sum === 0) return 0;
  let cum = 0;
  for (let i = 0; i < n; i++) cum += (i + 1) * v[i];
  return (2 * cum) / (n * sum) - (n + 1) / n;
}

/**
 * 情景扫描：给定同一批贡献分数，评估多组参数的分配后果。
 * 这是"代码出证据"原则的实现——LLM 可以提方案，但审计证据必须确定性可复现。
 * @param {Object<string, number>} scores { memberId: score }
 * @param {Array<{name:string, guaranteeRatio:number}>} candidates
 * @returns {Array<object>} 每行含参与者、触顶比例、基尼、最大/最小权重、分配利用率
 */
function sweep(scores, candidates, { ContributionEngine } = {}) {
  if (!ContributionEngine) {
    throw new Error('sweep 需要传入 ContributionEngine（避免本模块反向依赖引擎）');
  }
  return (candidates || []).map((c) => {
    const engine = new ContributionEngine({ guaranteeRatio: c.guaranteeRatio });
    const weights = engine.getWeightsFromScores(scores);
    const list = Object.values(weights);
    const ws = list.map((w) => w.weight);
    const total = ws.reduce((s, x) => s + x, 0);
    const maxW = ws.length ? Math.max(...ws) : 0;
    const minW = ws.length ? Math.min(...ws) : 0;
    return {
      name: c.name,
      guaranteeRatio: c.guaranteeRatio,
      participants: list.length,
      cappedRatio: list.filter((w) => Math.abs(w.weight - engine.capPerMember) < 1e-9).length / (list.length || 1),
      gini: gini(ws),
      maxWeight: maxW,
      minWeight: minW,
      spread: minW > 0 ? maxW / minW : 0,
      poolUtilization: total,
    };
  });
}

module.exports = { DEFAULT_LADDER, resolve, sweep, gini, DAY_MS };
