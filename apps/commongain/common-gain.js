/*!
 * CommonGain SDK · 浏览器版（零依赖 IIFE）
 * ---------------------------------------------------------------
 * 用途：让浏览器插件 / App / 小程序原型在前端直接做"迁移收益预演"。
 * 算法与 shared/engine/（Node 版）保持一致：
 *   - 七维贡献计量（交易/数据/内容/关系/治理/运营/时间），治理权重最高；
 *     时间/运营需双人验证 + 周 20h 上限 + 90 天补录窗口（prepareContributions）
 *   - 双轨分配：保底池 30% 按有效人头均分 + 贡献池 70% 按贡献加权
 *   - 单人 3% 硬封顶，触顶溢出按贡献比例重分配给未触顶者
 *   - 北极星：创造总价值 = 平台毛收入 + 商家佣金节省
 *
 * 重要：这是"预演"工具，只输出预估值，不构成收益承诺。
 *       真实分账由后端持牌通道清分（见 services/api-gateway）。
 * 引入方式：<script src="common-gain.js"></script> → window.CommonGain
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CommonGain = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // 七维贡献权重（与 Node 版 CONTRIBUTION_TYPES 一致）
  // 时间/运营权重低于结果类：奖励"创造了什么"优先于"投入了多少"，
  // 但为收入产生前的早期共建者提供入口（需双人验证，见 prepareContributions）。
  var CONTRIBUTION_TYPES = {
    trade:      { weight: 1.00, label: '交易贡献' },
    data:       { weight: 0.80, label: '数据贡献' },
    content:    { weight: 0.60, label: '内容贡献' },
    relation:   { weight: 0.70, label: '关系贡献' },
    governance: { weight: 1.20, label: '治理贡献' },
    ops:        { weight: 0.50, label: '运营贡献' },
    time:       { weight: 0.40, label: '时间贡献' },
    // 验证即贡献（Node 版 contribution.js 的第八维）：App 侧只用于展示与预演，
    // 不承担双人验证/追责逻辑——那属于服务端计量层。
    verification: { weight: 0.55, label: '验证贡献' },
  };

  // 时间/运营类专项规则（与 Node 版 maxTimeHoursPerWeek/maxBackfillDays 一致）
  var TIME_RULES = {
    maxHoursPerWeek: 20,  // 时间贡献滚动 7 天上限（小时）
    maxBackfillDays: 90,  // 补录窗口（天），超窗仅存证不计分
  };

  var DEFAULT = {
    guaranteeRatio: 0.30, // 保底池占比
    capPerMember: 0.03,   // 单人硬封顶
    developmentRate: 0.20,// 发展基金
    operationRate: 0.15,  // 运营成本
    halfLifeDays: 365,    // 贡献半衰期
  };

  // 各平台综合抽成率（公开费率 + 流量/广告成本的保守估计，用于"你被抽成多少"浮层）
  // 仅作估算与对比，不构成对任何平台的指控；数值可在集成时按最新公开费率校准。
  var PLATFORM_EXTRACTION = {
    taobao: { name: '淘宝', commission: 0.05, traffic: 0.10, total: 0.15 },
    jd:     { name: '京东', commission: 0.06, traffic: 0.06, total: 0.12 },
    douyin: { name: '抖音', commission: 0.13, traffic: 0.02, total: 0.15 },
    wechat: { name: '微信', commission: 0.06, traffic: 0.04, total: 0.10 },
    meituan:{ name: '美团', commission: 0.22, traffic: 0.03, total: 0.25 },
  };

  var DAY = 24 * 60 * 60 * 1000;

  // 贡献维度 → 税目（与 Node 版 shared/engine/tax.js 映射一致）。
  // 仅作标注，不代表定性：治理/验证为争议类目，模拟模式一律不扣缴。
  var TAX_CATEGORY_BY_CONTRIBUTION_TYPE = {
    trade: 'commission', data: 'data', relation: 'relation', content: 'content',
    governance: 'governance', time: 'time', ops: 'ops', verification: 'verification'
  };

  function clamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }

  /**
   * 时间/运营类贡献的专项闸门（与 Node 版 record() 逻辑严格一致）：
   *  1) time/ops 必须双人验证（verifiedBy 存在且 ≠ 本人），否则剔除（仅存证）；
   *  2) 补录超过 maxBackfillDays 的记录不计分；
   *  3) 时间投入滚动 7 天周上限（默认 20h），超出部分存证不计分（countedValue 截断）。
   * @param {Array} list 原始贡献数组
   * @param {object} [opts] 可覆盖 maxTimeHoursPerWeek / maxBackfillDays
   * @returns {Array} 处理后的贡献数组（可直接传入 normalize/simulate）
   */
  function prepareContributions(list, opts) {
    var cfg = opts || {};
    var maxHours = cfg.maxTimeHoursPerWeek || TIME_RULES.maxHoursPerWeek;
    var backfillDays = cfg.maxBackfillDays || TIME_RULES.maxBackfillDays;
    var now = Date.now();
    var out = [];
    var byId = {};
    (list || []).slice()
      .sort(function (a, b) { return (a && a.timestamp || now) - (b && b.timestamp || now); })
      .forEach(function (c) {
        if (!c || !c.id) return;
        var rec = Object.assign({}, c);
        rec.timestamp = rec.timestamp || now;
        if (rec.type === 'time' || rec.type === 'ops') {
          var verifyFail = !rec.verifiedBy || rec.verifiedBy === rec.id;
          var backfillFail = now - rec.timestamp > backfillDays * DAY;
          if (verifyFail || backfillFail) {
            rec.value = 0;
            rec.excluded = verifyFail ? '未双人验证' : '超出补录窗口';
            out.push(rec);
            return;
          }
        }
        if (rec.type === 'time' && rec.value > 0) {
          var weekAgo = rec.timestamp - 7 * DAY;
          var recorded = (byId[rec.id] || [])
            .filter(function (r) { return r.type === 'time'; })
            .filter(function (r) { return r.timestamp > weekAgo && r.timestamp <= rec.timestamp; })
            .reduce(function (s, r) { return s + (r.countedValue != null ? r.countedValue : r.value); }, 0);
          var room = Math.max(0, maxHours - recorded);
          if (room < rec.value) { rec.countedValue = room; rec.clamped = true; }
        }
        (byId[rec.id] = byId[rec.id] || []).push(rec);
        out.push(rec);
      });
    return out;
  }

  /**
   * 计算单条贡献的加权分值（含时间衰减与质量系数）
   */
  function scoreOf(record, opts, now) {
    var cfg = opts || {};
    var type = CONTRIBUTION_TYPES[record.type];
    if (!type) return 0;
    var quality = clamp(record.quality == null ? 1 : record.quality, 0, cfg.maxQuality || 1.5);
    var ageDays = record.timestamp ? (now - record.timestamp) / DAY : 0;
    var decay = Math.pow(0.5, ageDays / (cfg.halfLifeDays || DEFAULT.halfLifeDays));
    var value = record.countedValue != null ? record.countedValue : record.value;
    return value * type.weight * quality * decay;
  }

  /**
   * 双轨归一化权重：保底按人头 + 贡献按劳 + 3% 迭代封顶
   * @param {Array<{id,value,type,quality,timestamp}>} contributions
   * @param {object} opts
   * @returns {{weights:object, scores:object, report:object}}
   */
  function normalize(contributions, opts) {
    var cfg = Object.assign({}, DEFAULT, opts || {});
    var now = Date.now();
    var cap = cfg.capPerMember;
    var guaranteeRatio = cfg.guaranteeRatio;

    var scores = {};
    // 先过时间/运营专项闸门（双人验证/周上限/补录窗口），与 Node 版一致
    prepareContributions(contributions, cfg).forEach(function (c) {
      if (!c || !c.id) return;
      scores[c.id] = (scores[c.id] || 0) + scoreOf(c, cfg, now);
    });

    var entries = Object.keys(scores).filter(function (id) { return scores[id] > 0; });
    var weights = {};
    if (!entries.length) return { weights: weights, scores: scores, report: { participants: 0 } };

    var n = entries.length;
    // 轨一：保底按有效人头均分；人数过少导致保底本身破顶时按比例压缩
    var guaranteePerHead = Math.min(guaranteeRatio / n, cap);
    entries.forEach(function (id) {
      weights[id] = { total: guaranteePerHead, guarantee: guaranteePerHead, merit: 0 };
    });
    var allocated = n * guaranteePerHead;

    // 轨二：贡献池按贡献比例迭代封顶（与 Node 版严格一致）
    // 每人的追加空间上限 = 3% − 该人保底；用 meritPool 递减而非"溢出重设"，
    // 否则会漏分未触顶者本轮该得的份额（历史 bug，务必保持此写法）。
    var room = Math.max(0, cap - guaranteePerHead);
    var active = entries.map(function (id) { return { id: id, score: scores[id] }; });
    var activeTotal = entries.reduce(function (s, id) { return s + scores[id]; }, 0);
    var meritPool = Math.max(0, 1 - allocated);

    while (active.length > 0 && meritPool > 1e-12) {
      var targets = active.map(function (a) { return meritPool * (a.score / activeTotal); });
      var cappedIdx = targets.map(function (t, i) { return t > room ? i : -1; })
                             .filter(function (i) { return i >= 0; });

      if (!cappedIdx.length) {
        for (var i = 0; i < active.length; i++) {
          weights[active[i].id].merit += targets[i];
          weights[active[i].id].total += targets[i];
        }
        meritPool = 0;
        break;
      }

      var cappedSet = cappedIdx.map(function (i) { return active[i].id; });
      cappedIdx.forEach(function (i) {
        weights[active[i].id].merit += room;
        weights[active[i].id].total += room;
        meritPool -= room;
      });
      active = active.filter(function (a) { return cappedSet.indexOf(a.id) < 0; });
      activeTotal = active.reduce(function (s, a) { return s + a.score; }, 0);
    }

    var list = entries.map(function (id) {
      return {
        id: id, score: scores[id], weight: weights[id].total,
        guarantee: weights[id].guarantee, merit: weights[id].merit,
        capped: Math.abs(weights[id].total - cap) < 1e-6,
      };
    }).sort(function (a, b) { return b.weight - a.weight; });

    var totalWeight = list.reduce(function (s, x) { return s + x.weight; }, 0);
    var maxW = list.length ? list[0].weight : 0;
    var minW = list.length ? list[list.length - 1].weight : 0;
    var report = {
      participants: n,
      cappedCount: list.filter(function (x) { return x.capped; }).length,
      poolUtilization: totalWeight,
      maxWeight: maxW,
      minWeight: minW,
      spread: minW > 0 ? maxW / minW : 0,
    };

    return { weights: weights, scores: scores, report: report, list: list };
  }

  /**
   * 迁移收益预演（插件/App 核心调用）
   * @param {object} input
   *   - monthlyRevenue: 该用户预计带来的月度真实收入（元）
   *   - merchantSaving: 迁移后为商家节省的佣金（元，可选）
   *   - contributions: 贡献数组
   *   - opts: 覆盖默认配置
   * @returns {object} 预演结果（含 disclaimer）
   */
  function simulate(input) {
    input = input || {};
    var cfg = Object.assign({}, DEFAULT, input.opts || {});
    var gross = input.monthlyRevenue || 0;
    var saving = input.merchantSaving || 0;
    var norm = normalize(input.contributions || [], cfg);

    var distributable = gross * (1 - cfg.developmentRate - cfg.operationRate);
    var payouts = (norm.list || []).map(function (x) {
      var amount = Math.round(distributable * x.weight * 100) / 100;
      // 税务层（模拟模式）：字段与 Node 版 ledger 对齐，便于前端"税前/到账"双显。
      // App 演示阶段不启用真实税率；真实税率须由税务顾问按法域注入（见 docs/compliance/税务设计.md）。
      return {
        id: x.id,
        weight: x.weight,
        guarantee: x.guarantee,
        merit: x.merit,
        amount: amount,                 // 税前分账
        netAmount: amount,              // 税后到账（模拟模式等同）
        withheldAmount: 0,              // 代扣
        taxCategory: x.taxCategory || TAX_CATEGORY_BY_CONTRIBUTION_TYPE[x.type] || 'commission',
        taxStatus: 'simulated',
        capped: x.capped,
      };
    });
    var totalValueCreated = gross + saving;
    var totalPaid = payouts.reduce(function (s, p) { return s + p.amount; }, 0);

    return {
      gross: gross,
      merchantSaving: saving,
      distributable: distributable,
      totalValueCreated: totalValueCreated,
      valueCreationLeverage: totalPaid > 0 ? Math.round(totalValueCreated / totalPaid * 100) / 100 : 0,
      payouts: payouts,
      tax: {
        mode: 'simulated',
        totalGross: Math.round(totalPaid * 100) / 100,
        totalWithheld: 0,
        totalNet: Math.round(totalPaid * 100) / 100,
        note: '模拟模式：税额为 0，不代表税务义务为零；真实税率按法域注入',
      },
      fairness: norm.report,
      myPayout: input.memberId ? (payouts.filter(function (p) { return p.id === input.memberId; })[0] || null) : null,
      disclaimer: '仅为迁移收益预演（税前口径），非收益承诺。真实贡献分账来自实际业务收入，由持牌通道清分，并依法代扣代缴。',
    };
  }

  /**
   * "你被抽成多少"估算（插件浮层用）
   * @param {number} amount 订单/流水金额
   * @param {string} platform 平台 key
   */
  function extractionEstimate(amount, platform) {
    var p = PLATFORM_EXTRACTION[platform] || PLATFORM_EXTRACTION.taobao;
    var extracted = amount * p.total;
    var savedOnCommonGain = amount * 0.02; // 共盈佣金按 2% 计
    return {
      platform: p.name,
      rate: p.total,
      rateLabel: Math.round(p.total * 100) + '%',
      extracted: Math.round(extracted * 100) / 100,
      commonGainFee: Math.round(savedOnCommonGain * 100) / 100,
      save: Math.round((extracted - savedOnCommonGain) * 100) / 100,
    };
  }

  function money(n) { return '¥' + Math.round(n).toLocaleString('zh-CN'); }

  return {
    CONTRIBUTION_TYPES: CONTRIBUTION_TYPES,
    TIME_RULES: TIME_RULES,
    DEFAULT: DEFAULT,
    PLATFORM_EXTRACTION: PLATFORM_EXTRACTION,
    prepareContributions: prepareContributions,
    normalize: normalize,
    simulate: simulate,
    extractionEstimate: extractionEstimate,
    money: money,
    version: '1.1.0',
  };
});
