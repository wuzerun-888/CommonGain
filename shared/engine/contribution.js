'use strict';

/**
 * 贡献值引擎（计量层）
 * ------------------------------------------------------------------
 * 设计原则（《开发计划书》v2.1 §3 / §5.2）：
 *  1. 八维计量：交易 / 数据 / 内容 / 关系 / 治理 / 时间 / 运营 / 验证，跨生态统一累计。
 *  2. 单人权重 ≤ 3%：防止任何人（含创始团队）靠早期贡献永久吃定生态。
 *  3. 年度衰减：贡献值随时间衰减（半衰期默认 365 天），持续贡献才有持续收益。
 *  4. 防刷：实名 + 行为图谱异常检测 + 质量检测，未验证记录不计分。
 *  5. 贡献值不可交易、不可提现、不可炒作 —— 它只是"分配权重"，不是钱。
 *  6. 时间/运营类贡献必须**双人验证**（verifiedBy 不得为本人），且时间投入
 *     有滚动 7 天周上限（默认 20h），补录超过窗口（默认 90 天）仅存证不计分。
 *     —— "按小时计酬"是雇佣劳动的回归，故时间/运营权重刻意低于结果类，
 *     且必须可验证、可归因到具体事项（task/evidence）。
 *
 * 重要区分：贡献值（score，计量权重）≠ 分账金额（payout，真金白银）。
 * 本模块只产出 score；分账由 ledger.js 依据 score 计算。
 */

// 八维贡献的基准权重。治理权重最高，鼓励"参与规则制定"这一尊严行为。
// 时间/运营权重低于结果类（trade/data/relation）：奖励"创造了什么"优先于"投入了多少"，
// 但必须为收入产生前的早期共建者提供入口（S0 阶段的主要计量通道）。
// 第八维 verification 是"元贡献"：验证本身就是劳动，否则没人愿意认真验证，
// 双人验证会退化为橡皮图章（讨论账本 C6）。
const CONTRIBUTION_TYPES = Object.freeze({
  trade:      { weight: 1.00, label: '交易贡献', desc: '商家成交、用户完成真实交易' },
  data:       { weight: 0.80, label: '数据贡献', desc: '用户授权数据被合规使用' },
  content:    { weight: 0.60, label: '内容贡献', desc: '创作、评价、共建内容' },
  relation:   { weight: 0.70, label: '关系贡献', desc: '可携带关系链产生的价值' },
  governance: { weight: 1.20, label: '治理贡献', desc: '提案、投票、共创署名、审议' },
  ops:        { weight: 0.50, label: '运营贡献', desc: '社区运营、客服答疑、宣发、活动组织（需双人验证 + 事项归因）' },
  time:       { weight: 0.40, label: '时间贡献', desc: '持续投入的工时（需双人验证，滚动 7 天周上限）' },
  verification: {
    weight: 0.55,
    label: '验证贡献',
    desc: '复核他人贡献、发现虚假或错误；含抽签复核。错验证扣分（可为负值）',
  },
});

const DAY_MS = 24 * 60 * 60 * 1000;

class ContributionEngine {
  /**
   * @param {object} options
   * @param {number} options.halfLifeDays  贡献值半衰期（天），默认 365
   * @param {number} options.capPerMember  单人权重上限，默认 0.03（3%）
   * @param {number} options.maxQuality    质量系数上限，防止刷高质量
   * @param {number} options.guaranteeRatio 保底池占比，默认 0.30（按有效人头均分）；
   *                                      其余 0.70 按贡献加权，确保多劳多得。
   *                                      0.30 是"尊严底线"与"价值创造激励"的平衡点：
   *                                      再高（如 0.5）会把收益差压到 2 倍以内，
   *                                      削弱创造更多价值的动力。
   * @param {number} options.maxTimeHoursPerWeek 时间贡献滚动 7 天上限（小时），默认 20
   * @param {number} options.maxBackfillDays   贡献补录窗口（天），默认 90；超窗仅存证不计分
   * @param {number} options.maxVerificationsPerWeek 每人滚动 7 天最多计分的验证条数，默认 20
   *        —— 防止"验证工厂"：只点通过就能刷分，比刷工时更容易。
   * @param {number} options.maxMutualVerificationsPerPair 同一对成员互验计分上限（窗口内），默认 3
   *        —— 防止两人结盟互刷验证分；超出后仍存证但不再计分。
   * @param {number} options.mutualWindowDays  互验对统计窗口（天），默认 90
   * @param {number} options.penaltyForUpheldChallenge 质疑成立时验证人扣分，默认 3
   *        —— 扣分 = 抵消 3 次验证信用，让"放水"有真实代价。
   */
  constructor(options = {}) {
    this.halfLifeDays = options.halfLifeDays ?? 365;
    this.capPerMember = options.capPerMember ?? 0.03;
    this.maxQuality = options.maxQuality ?? 1.5;
    this.guaranteeRatio = options.guaranteeRatio ?? 0.30;
    this.maxTimeHoursPerWeek = options.maxTimeHoursPerWeek ?? 20;
    this.maxBackfillDays = options.maxBackfillDays ?? 90;
    this.maxVerificationsPerWeek = options.maxVerificationsPerWeek ?? 20;
    this.maxMutualVerificationsPerPair = options.maxMutualVerificationsPerPair ?? 3;
    this.mutualWindowDays = options.mutualWindowDays ?? 90;
    this.penaltyForUpheldChallenge = options.penaltyForUpheldChallenge ?? 3;
    this.records = [];          // 全部贡献记录（不可篡改，仅供存证）
    this._memberIndex = new Map(); // memberId -> record[]，加速查询
    this._seq = 0;              // 记录序号（撤销与质疑定位用）
    this._revoked = new Set();  // 被裁定作废的记录 id（存证不变，撤销是叠加事件）
    this._pairVerifications = new Map(); // "a::b" -> [{by,to,at}]，互验对统计
    this.adjudications = [];    // 质疑裁决记录
  }

  /**
   * 记录一笔贡献。
   * @param {object} entry
   * @param {string} entry.memberId        成员 ID（已实名）
   * @param {string} entry.type            贡献类型（见 CONTRIBUTION_TYPES）
   * @param {number} entry.rawValue        原始计量值（如 GMV、数据条数、关系数）
   * @param {number} [entry.quality=1]     质量系数 0~1.5
   * @param {boolean}[entry.realNameVerified=true] 是否实名
   * @param {boolean}[entry.passedRiskCheck=true]  是否通过行为图谱风控
   * @param {number} [entry.timestamp]     发生时间戳(ms)
   * @param {string} [entry.ecosystem]     来源生态：suixing/dangjia/dongjia/shuying
   * @param {string} [entry.verifiedBy]    验证人成员 ID（time/ops 类型必填，且不得为本人）
   * @param {string} [entry.counterparty]  verification 类型专用：被验证人 ID（防互刷互验）
   * @param {string} [entry.task]          事项归因（time/ops 建议填写，供审计回放）
   * @returns {object} 归一化后的贡献记录
   */
  record(entry) {
    const {
      memberId, type, rawValue, quality = 1,
      realNameVerified = true, passedRiskCheck = true,
      timestamp = Date.now(), ecosystem = 'unknown',
      verifiedBy = null, counterparty = null, task = null,
    } = entry;

    if (!memberId) throw new Error('[贡献值] memberId 必填');
    if (!CONTRIBUTION_TYPES[type]) throw new Error(`[贡献值] 未知贡献类型: ${type}`);
    if (!Number.isFinite(rawValue)) throw new Error('[贡献值] rawValue 必须为数字');
    // verification 允许负值（验证失职追责）；其余类型不得为负
    if (rawValue < 0 && type !== 'verification') throw new Error('[贡献值] rawValue 必须为非负数');

    // 防刷闸门：未实名或未通过风控的记录不产生贡献值（仅存证）
    const valid = realNameVerified && passedRiskCheck;
    const q = Math.min(Math.max(quality, 0), this.maxQuality);

    // ---- 时间/运营类的专项闸门 ----
    let countedValue = rawValue;
    let invalidReason = null;
    if (type === 'time' || type === 'ops') {
      // 1) 双人验证：必须由另一名成员验证，杜绝自证工时
      if (!verifiedBy) {
        invalidReason = '未双人验证（time/ops 必须由另一名成员验证）';
      } else if (verifiedBy === memberId) {
        invalidReason = '自证无效（verifiedBy 不得为本人）';
      }
      // 2) 补录窗口：超过 maxBackfillDays 的旧贡献仅存证，不进入分配
      if (!invalidReason && Date.now() - timestamp > this.maxBackfillDays * DAY_MS) {
        invalidReason = `超出补录窗口（> ${this.maxBackfillDays} 天，仅存证）`;
      }
      // 3) 时间投入滚动 7 天周上限：超时部分存证但不计分
      if (!invalidReason && type === 'time' && rawValue > 0) {
        const weekAgo = timestamp - 7 * DAY_MS;
        const weekRecorded = (this._memberIndex.get(memberId) || [])
          .filter((r) => r.type === 'time' && r.valid)
          .filter((r) => r.timestamp > weekAgo && r.timestamp <= timestamp)
          .reduce((s, r) => s + (r.countedValue ?? r.rawValue), 0);
        const room = Math.max(0, this.maxTimeHoursPerWeek - weekRecorded);
        if (room < rawValue) {
          countedValue = room;
        }
      }
    }

    // ---- 验证类：容量上限 + 互验对上限（防"验证工厂"与两人结盟互刷）----
    if (type === 'verification' && rawValue > 0) {
      const own = this._memberIndex.get(memberId) || [];
      const weekAgo = timestamp - 7 * DAY_MS;
      const weekCount = own.filter((r) => r.type === 'verification' && r.valid && r.rawValue > 0
        && !this._revoked.has(r.id) && r.timestamp > weekAgo && r.timestamp <= timestamp).length;
      if (weekCount >= this.maxVerificationsPerWeek) {
        countedValue = 0;
        invalidReason = `验证超出周上限（滚动 7 天最多 ${this.maxVerificationsPerWeek} 条计分）`;
      }
      if (!invalidReason && counterparty) {
        const winStart = timestamp - this.mutualWindowDays * DAY_MS;
        const pairCount = (this._pairVerifications.get(this._pairKey(memberId, counterparty)) || [])
          .filter((p) => p.at > winStart).length;
        if (pairCount >= this.maxMutualVerificationsPerPair) {
          countedValue = 0;
          invalidReason = `同一对成员互验超出上限（${this.mutualWindowDays} 天内最多 `
            + `${this.maxMutualVerificationsPerPair} 次计分，防结盟互刷）`;
        }
      }
    }

    const clamped = countedValue !== rawValue;
    const baseScore = valid && !invalidReason ? countedValue * CONTRIBUTION_TYPES[type].weight * q : 0;

    this._seq += 1;
    const record = Object.freeze({
      id: `C${String(this._seq).padStart(6, '0')}`,
      memberId,
      type,
      rawValue,
      countedValue,
      clamped,
      quality: q,
      ecosystem,
      timestamp,
      realNameVerified,
      passedRiskCheck,
      verifiedBy: type === 'time' || type === 'ops' ? verifiedBy : null,
      counterparty: type === 'verification' ? counterparty : null,
      task,
      invalidReason,
      baseScore,
      valid: valid && !invalidReason,
    });

    this.records.push(record);
    if (!this._memberIndex.has(memberId)) this._memberIndex.set(memberId, []);
    this._memberIndex.get(memberId).push(record);

    // 登记互验对（仅在真正计分时，避免被拒记录撑爆统计）
    if (type === 'verification' && record.valid && rawValue > 0 && counterparty) {
      const key = this._pairKey(memberId, counterparty);
      if (!this._pairVerifications.has(key)) this._pairVerifications.set(key, []);
      this._pairVerifications.get(key).push({ by: memberId, to: counterparty, at: timestamp });
    }

    // ★ 验证即贡献：time/ops 记录有效成立时，验证人自动获得一笔验证分。
    // 不需要验证人额外操作——不奖励认真验证，双人验证必然沦为橡皮图章。
    if ((type === 'time' || type === 'ops') && record.valid && verifiedBy) {
      this._awardVerification({
        verifierId: verifiedBy,
        subjectId: memberId,
        targetId: record.id,
        timestamp,
        ecosystem,
      });
    }

    return record;
  }

  /** 无序对 key：A↔B 与 B↔A 视为同一对 */
  _pairKey(a, b) {
    return [a, b].sort().join('::');
  }

  /**
   * 授予验证分（内部）。rawValue=1 表示"完成一次有效验证"。
   * 走完整 record 流程，因此同样受周上限与互验对约束。
   */
  _awardVerification({ verifierId, subjectId, targetId, timestamp, ecosystem }) {
    return this.record({
      memberId: verifierId,
      type: 'verification',
      rawValue: 1,
      counterparty: subjectId,
      task: `验证 ${targetId}`,
      timestamp,
      ecosystem,
    });
  }

  /**
   * 记录时间贡献（早期共建者的主要计量通道）。
   * 时间必须归因到具体事项并经另一名成员验证；滚动 7 天周上限默认 20h，
   * 超出部分存证不计分；补录超过 90 天仅存证。
   * @param {object} entry { memberId, hours, task, verifiedBy, timestamp?, ecosystem?, quality? }
   */
  recordTime(entry) {
    const { hours, ...rest } = entry;
    return this.record({ ...rest, type: 'time', rawValue: hours });
  }

  /**
   * 记录运营贡献（社区运营/客服/宣发/活动）。
   * rawValue 为运营计量值（如活动场次、答疑人次、被采纳的宣发件数），
   * 必须附 evidence 事项说明并经另一名成员验证。
   * @param {object} entry { memberId, rawValue, task, verifiedBy, timestamp?, ecosystem?, quality? }
   */
  recordOps(entry) {
    const { rawValue, ...rest } = entry;
    return this.record({ ...rest, type: 'ops', rawValue });
  }

  /**
   * 时间衰减因子。半衰期意味着：过了 halfLifeDays 天，贡献值减半。
   * 这是"持续贡献才有持续收益"的数学表达，防止躺平。
   */
  _decay(timestamp, atTime) {
    const ageDays = Math.max(0, (atTime - timestamp) / DAY_MS);
    return Math.pow(0.5, ageDays / this.halfLifeDays);
  }

  /** 单个成员当前有效贡献值（含衰减、仅计有效记录；已撤销记录不计） */
  getScore(memberId, atTime = Date.now()) {
    const list = this._memberIndex.get(memberId) || [];
    return list.reduce((sum, r) => {
      if (!r.valid) return sum;
      if (this._revoked.has(r.id)) return sum;
      return sum + r.baseScore * this._decay(r.timestamp, atTime);
    }, 0);
  }

  /** 全部分成员当前贡献值：{ memberId: score } */
  getScores(atTime = Date.now()) {
    const out = {};
    for (const memberId of this._memberIndex.keys()) {
      out[memberId] = this.getScore(memberId, atTime);
    }
    return out;
  }

  /** 按生态聚合贡献（用于四生态战报） */
  getScoresByEcosystem(atTime = Date.now()) {
    const out = {};
    for (const r of this.records) {
      if (!r.valid) continue;
      if (this._revoked.has(r.id)) continue;
      out[r.ecosystem] = (out[r.ecosystem] || 0) + r.baseScore * this._decay(r.timestamp, atTime);
    }
    return out;
  }

  /**
   * 每个成员的主贡献维度（按衰减后分数取最大）。
   * 用途：ledger 以此近似税目（见《税务设计》§4.2 的"主贡献维度 + 策略兜底"），
   * 不再把所有人都默认标成交易佣金。近似不是最终定性——G1 前须评估拆账。
   * @returns {{ memberId: contributionType }}
   */
  getPrimaryContributionTypes(atTime = Date.now()) {
    const byMember = {};
    for (const r of this.records) {
      if (!r.valid || this._revoked.has(r.id)) continue;
      const types = byMember[r.memberId] || (byMember[r.memberId] = {});
      types[r.type] = (types[r.type] || 0) + r.baseScore * this._decay(r.timestamp, atTime);
    }
    const out = {};
    for (const [memberId, types] of Object.entries(byMember)) {
      const sorted = Object.entries(types).sort((a, b) => b[1] - a[1]);
      if (sorted.length) out[memberId] = sorted[0][0];
    }
    return out;
  }

  /**
   * 归一化权重（双轨制：保底 + 多劳多得 + 3% 硬封顶）
   * ------------------------------------------------------------------
   * 设计目标（回应"避免平均主义 + 确保最低收益 + 不打击积极性"）：
   *
   *  轨一 · 保底池（默认 30%）：按"有效参与者"人头均分。
   *    - 确保最小贡献者也有收益，感到被尊重、有席位（即时尊严的延续）。
   *    - 门槛：必须实名 + 至少一次有效贡献，杜绝纯躺平者领保底。
   *    - 占比 30% 抬高尊严底线，但刻意不超过 30%：
   *      实测 30% 时高低收益差仍有 2.23 倍（14% 时 2.52 倍），
   *      再往上会把差距压进 2 倍、滑向平均主义，损害价值创造动机。
   *
   *  轨二 · 贡献池（默认 70%）：按贡献值加权，多劳多得的主战场。
   *    - 迭代封顶：任何人总权重（保底+贡献）超过 3% 即刻钉死，
   *      溢出按贡献比例重分配给未触顶者，直到所有人 ≤3%。
   *
   * ★ 两轨溢出都重分配给未触顶者，不回流、不放宽、不凭空消失。
   *   参与者不足 34 人数学上分不满时，剩余才回流发展基金（见 ledger.js）。
   *
   * @returns {{ memberId: {score, weight, guarantee, merit} }} 权重总和 ≤ 1
   */
  getNormalizedWeights(atTime = Date.now()) {
    return this.getWeightsFromScores(this.getScores(atTime));
  }

  /**
   * 由贡献分数直接归一化（供参数扫描/情景模拟使用，不依赖历史记录）。
   * 与 getNormalizedWeights 共用同一套双轨算法，保证"模拟结果 = 真实结果"。
   * @param {Object<string, number>} scores { memberId: score }
   */
  getWeightsFromScores(scores) {
    const entries = Object.entries(scores).filter(([, s]) => s > 0);
    if (entries.length === 0) return {};

    const n = entries.length;
    const cap = this.capPerMember;
    const guaranteePerHead = this.guaranteeRatio / n;

    // 若人头太少导致保底本身就顶破 3%（如 <5 人），按比例压缩保底，
    // 守住"单人≤3%"这条不可逾越的红线。
    const g = Math.min(guaranteePerHead, cap);
    const weights = {};
    for (const [id] of entries) weights[id] = { total: g, guarantee: g, merit: 0 };
    let allocated = n * g;              // 保底已分配总量
    const remaining = 1 - allocated;    // 贡献池待分配

    // 贡献池：按贡献比例迭代封顶，但每人的上限是 (cap − 该人保底)
    let active = entries.map(([id, score]) => ({ id, score, room: cap - g }));
    let activeTotal = entries.reduce((s, [, v]) => s + v, 0);
    let meritPool = remaining;

    while (active.length > 0 && meritPool > 1e-12) {
      const targets = active.map((a) => meritPool * (a.score / activeTotal));
      const cappedIdx = targets
        .map((t, i) => (t > active[i].room ? i : -1))
        .filter((i) => i >= 0);

      if (cappedIdx.length === 0) {
        for (let i = 0; i < active.length; i++) {
          weights[active[i].id].merit += targets[i];
          weights[active[i].id].total += targets[i];
        }
        meritPool = 0;
        break;
      }

      const cappedSet = new Set(cappedIdx);
      for (const i of cappedIdx) {
        const add = active[i].room;
        weights[active[i].id].merit += add;
        weights[active[i].id].total += add;
        meritPool -= add;
      }
      active = active.filter((_, i) => !cappedSet.has(i));
      activeTotal = active.reduce((s, a) => s + a.score, 0);
    }

    const out = {};
    for (const [id, w] of Object.entries(weights)) {
      out[id] = {
        score: scores[id],
        weight: w.total,
        guarantee: w.guarantee,
        merit: w.merit,
      };
    }
    return out;
  }

  /** 权重分配总额比例：接近 1 表示分账池被充分分给参与者 */
  getAllocatedShare(atTime = Date.now()) {
    const weights = this.getNormalizedWeights(atTime);
    return Object.values(weights).reduce((s, v) => s + v.weight, 0);
  }

  /**
   * 公平性诊断：在不破坏 3% 红线的前提下，衡量分配有多"按劳"。
   * @returns {object}
   */
  getFairnessReport(atTime = Date.now()) {
    const weights = this.getNormalizedWeights(atTime);
    const scores = this.getScores(atTime);
    const list = Object.entries(weights).map(([id, v]) => ({
      id,
      score: v.score,
      weight: v.weight,
      capped: Math.abs(v.weight - this.capPerMember) < 1e-6,
    })).sort((a, b) => b.weight - a.weight);

    const totalWeight = list.reduce((s, x) => s + x.weight, 0);
    const cappedCount = list.filter((x) => x.capped).length;

    // 贡献占比 vs 收益占比的贴合度（用未触顶者验证多劳多得）
    const totalScore = list.reduce((s, x) => s + x.score, 0);
    let alignmentSum = 0, alignmentN = 0;
    for (const x of list) {
      if (x.capped || x.score <= 0) continue;
      const contributionShare = x.score / totalScore;
      const payoutShare = x.weight / totalWeight;
      alignmentSum += Math.min(contributionShare, payoutShare) / Math.max(contributionShare, payoutShare);
      alignmentN++;
    }

    return {
      participants: list.length,
      cappedCount,
      cappedRatio: cappedCount / list.length,
      poolUtilization: totalWeight,          // 分账池利用率，1 = 全部分给参与者
      maxWeight: list[0] ? list[0].weight : 0,
      minWeight: list[list.length - 1] ? list[list.length - 1].weight : 0,
      // 未触顶者的"贡献-收益"贴合度，1 = 完全按劳分配
      payoutAlignment: alignmentN ? alignmentSum / alignmentN : 1,
      list,
    };
  }

  /**
   * 质疑裁决（回答"谁验证验证者"，账本 C6）。
   * ------------------------------------------------------------------
   * 调用方是治理层：成员对某条 time/ops 记录发起质疑，经复核后由治理给出结论，
   * 本方法只负责记账，不替治理做判断（与税务层"不替法律做判断"同构）。
   *
   * 三种结果：
   *  - 质疑成立：原记录作废（撤销是叠加事件，原始存证不被篡改）
   *              + 验证人扣分（放水有代价）+ 质疑人得分（发现问题也是贡献）
   *  - 质疑不成立：质疑人扣分（防止用质疑骚扰正常共建者）
   *
   * @param {object} req
   * @param {string} req.targetRecordId 被质疑记录 id
   * @param {boolean} req.upheld        裁决结论：是否成立
   * @param {string} [req.challengerId] 质疑人
   * @param {string} [req.reason]       裁决理由（存证）
   */
  adjudicate({ targetRecordId, upheld, challengerId = null, reason = '' }) {
    const target = this.records.find((r) => r.id === targetRecordId);
    if (!target) throw new Error(`[贡献值] 记录不存在: ${targetRecordId}`);
    if (typeof upheld !== 'boolean') throw new Error('[贡献值] upheld 必须为布尔值（裁决结论）');
    if (this._revoked.has(targetRecordId)) throw new Error('[贡献值] 该记录已被裁定作废，不可重复裁决');

    const at = Date.now();
    const result = { targetRecordId, upheld, revoked: false, penalties: [], awards: [], reason, at };

    if (upheld) {
      this._revoked.add(targetRecordId);
      result.revoked = true;
      // 验证人失职 → 负分（抵消多次验证信用）
      if (target.verifiedBy) {
        const p = this.record({
          memberId: target.verifiedBy,
          type: 'verification',
          rawValue: -this.penaltyForUpheldChallenge,
          counterparty: target.memberId,
          task: `验证失职：${targetRecordId}`,
          timestamp: at,
          ecosystem: target.ecosystem,
        });
        result.penalties.push({
          memberId: target.verifiedBy, points: p.countedValue, recordId: p.id,
        });
      }
      // 质疑人 → 正分（发现虚假贡献同样是守护机制）
      if (challengerId && challengerId !== target.memberId) {
        const a = this._awardVerification({
          verifierId: challengerId,
          subjectId: target.memberId,
          targetId: targetRecordId,
          timestamp: at,
          ecosystem: target.ecosystem,
        });
        result.awards.push({ memberId: challengerId, points: a.countedValue, recordId: a.id });
      }
    } else if (challengerId) {
      // 质疑不成立 → 质疑人扣 1 分，防止滥用质疑
      const p = this.record({
        memberId: challengerId,
        type: 'verification',
        rawValue: -1,
        counterparty: target.memberId,
        task: `质疑不成立：${targetRecordId}`,
        timestamp: at,
        ecosystem: target.ecosystem,
      });
      result.penalties.push({ memberId: challengerId, points: p.countedValue, recordId: p.id });
    }

    this.adjudications.push(result);
    return result;
  }

  /**
   * 抽签复核样本（"谁验证验证者"的规模化解法）。
   * ------------------------------------------------------------------
   * 从全部有效的 time/ops 记录中按比例随机抽样，交第三方复核。
   * 用确定性伪随机（LCG + seed）：同一 seed 必得同一样本——审计必须可复现，
   * 不能用不可复现的随机数充当"抽查过"的证据。
   * @param {number} ratio 抽样比例（0–1），默认 0.1
   * @param {number} seed  随机种子，默认 42
   */
  getAuditSample(ratio = 0.1, seed = 42) {
    const pool = this.records.filter((r) => r.valid
      && (r.type === 'time' || r.type === 'ops')
      && !this._revoked.has(r.id));
    if (pool.length === 0) return { sample: [], ratio, seed, poolSize: 0 };

    const n = Math.max(1, Math.round(pool.length * Math.min(Math.max(ratio, 0), 1)));
    let s = seed >>> 0;
    const next = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const idx = pool.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const t = idx[i]; idx[i] = idx[j]; idx[j] = t;
    }
    return {
      sample: idx.slice(0, n).map((i) => pool[i].id),
      ratio,
      seed,
      poolSize: pool.length,
      note: '同一 seed 可复现同一样本；复核结论请走 adjudicate() 记账',
    };
  }

  /**
   * 验证健康度（供月度公平性仪表盘，与《平衡文档》§7 并列）。
   * 指标为启发式，不是结论：它只提示"该抽签复核了"，不判定任何人有罪。
   */
  getVerificationReport() {
    const positive = this.records.filter((r) => r.type === 'verification' && r.valid && r.rawValue > 0);
    const negative = this.records.filter((r) => r.type === 'verification' && r.rawValue < 0);
    const verifiers = new Set(positive.map((r) => r.memberId));

    let pairMax = 0;
    let pairTotal = 0;
    for (const list of this._pairVerifications.values()) {
      pairTotal += list.length;
      if (list.length > pairMax) pairMax = list.length;
    }
    const concentration = pairTotal > 0 ? pairMax / pairTotal : 0;

    const upheld = this.adjudications.filter((a) => a.upheld).length;
    const totalChallenges = this.adjudications.length;
    // 橡皮图章风险：验证越集中在少数成员对 + 越零质疑，风险越高
    const stampRisk = Math.min(1,
      0.6 * concentration + 0.4 * (totalChallenges === 0 ? 1 : 1 - upheld / totalChallenges));

    return {
      totalVerifications: positive.length,
      uniqueVerifiers: verifiers.size,
      penaltyRecords: negative.length,
      pairConcentration: Math.round(concentration * 1000) / 1000,
      maxVerificationsPerPair: pairMax,
      challenges: {
        total: totalChallenges,
        upheld,
        upheldRate: totalChallenges ? Math.round((upheld / totalChallenges) * 1000) / 1000 : null,
      },
      revokedRecords: this._revoked.size,
      rubberStampRisk: Math.round(stampRisk * 1000) / 1000,
      interpretation: stampRisk > 0.7 ? '高：验证高度集中在少数成员对且零质疑，疑似橡皮图章，应立即抽签复核'
        : stampRisk > 0.4 ? '中：需提高抽签复核比例'
          : '低：验证分布与质疑机制均在工作',
      note: '启发式指标，非结论；最终判断须结合抽签复核结果',
    };
  }

  /** 存证导出（供区块链存证，仅存证不发币） */
  exportForNotarization() {
    return {
      generatedAt: Date.now(),
      halfLifeDays: this.halfLifeDays,
      capPerMember: this.capPerMember,
      recordCount: this.records.length,
      revoked: Array.from(this._revoked),
      adjudications: this.adjudications,
      records: this.records,
    };
  }
}

module.exports = { ContributionEngine, CONTRIBUTION_TYPES, DAY_MS };
