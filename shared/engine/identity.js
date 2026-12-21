'use strict';

/**
 * 共建者身份系统（身份层 · v2.1 新增，不可砍）
 * ------------------------------------------------------------------
 * 设计原则（《开发计划书》§1 / §3 / §5.2）：
 *  1. 使用者即所有者：每一位实名使用者注册即自动获一份"成员资格（社员身份）"，
 *     无需出资、无需购买，人人等额——这是合作社社员身份，不是证券或出资凭证。
 *  2. 即时尊严：当天即得"成员资格凭证（尊严证书）"+ 可见身份，不等贡献分账。
 *  3. 贡献权重按贡献积累，决定当期分账比例，上限 3%、年度衰减；它不是所有权份额。
 *  4. 首屏展示"你在这里建了什么"，而非"你能分多少钱"。
 *  5. 治理权真实可感：一人一票 + 贡献加权，提案与投票公开署名。
 *  6. 共创署名：让用户看到自己的名字留在共建的生态里。
 *
 * 注意：成员资格是身份与治理权记录，**不是资产凭证、不是证券、不承诺收益**；
 * 不可交易、不可转让、不可提现、不可炒作，退出不折算现金。
 * 贡献分账来自真实业务收入，由 ledger.js 计算，且可能为零。
 */

/**
 * 成员资格：一份等额成员资格 = 一票治理权 + 贡献计量权 + 当期收入分账资格。
 * 定义见内部制度文档（随合规意见分批公开）；章程锁死项禁止把它改成可交易资产或证券。
 */
const MEMBER_SHARE = Object.freeze({
  name: '成员资格（社员身份）',
  perMember: 1,
  rights: ['一人一票治理权', '贡献计量与公开署名', '当期真实收入的分账资格', '提案与审议权'],
  restrictions: [
    '不可交易、转让、提现、炒作',
    '不设股本增值与退出折算',
    '不是证券、不是出资凭证、不承诺固定收益',
  ],
});

const BADGES = {
  founder:      { name: '首批共建者', icon: '◆', desc: 'S0 阶段加入并获授证' },
  trader:       { name: '商家共建者', icon: '▣', desc: '完成首笔真实交易' },
  dataSteward:  { name: '数据舵手', icon: '◈', desc: '完成首次数据授权并产生贡献分账' },
  relationNode: { name: '关系节点', icon: '⬡', desc: '携带 ≥10 个可验证关系' },
  creator:      { name: '共创作者', icon: '✎', desc: '内容贡献被采纳' },
  governor:     { name: '治理代表', icon: '⚖', desc: '参与 ≥3 次治理投票' },
  coAuthor:     { name: '共创署名者', icon: '✍', desc: '规则/章程共创署名' },
  verifier:     { name: '守望者', icon: '◬', desc: '完成 ≥10 次有效验证且无失职记录' },
};

// 章程锁死项（《价值创造与分配的平衡.md》§5）：普通投票不得触碰，
// 修订须 ≥2/3 超级多数 + 全量公平性模拟 + 跨两届席位任期的冷静期。
const CHARTER_LOCKS = Object.freeze({
  ceiling:        { label: '单人权重上限 + 年度衰减', desc: '天花板必须存在，不可废除' },
  slopeFloor:     { label: '斜坡（按贡献分配）占比下限', desc: '贡献者的结构性收益差距不可被投票抹平' },
  floorFormula:   { label: '地板按成员资格、按当期真实收入计提', desc: '不可改为按人分配固定承诺额' },
  complianceVeto: { label: '合规审查组一票否决权', desc: '不可被投票废除' },
  endowment:      { label: '永续基金留存比例与主金不可分割', desc: '留存比例不可投票归零，主金不可分配' },
});

class IdentitySystem {
  constructor(options = {}) {
    this.members = new Map();
    this.proposals = new Map();
    this.nextProposalId = 1;
  }

  /**
   * 注册共建者 —— 使用者即所有者：实名即自动授予一份等额成员资格 + 成员资格凭证
   * @returns 共建者档案
   */
  register({ memberId, displayName, realNameVerified = false, joinedAt = Date.now(), ecosystem = null }) {
    if (this.members.has(memberId)) return this.members.get(memberId);
    const profile = {
      memberId,
      displayName,
      realNameVerified,
      joinedAt,
      ecosystems: ecosystem ? [ecosystem] : [],
      // 使用者即所有者：每位实名使用者一份等额成员资格，不可交易
      baseShare: {
        type: MEMBER_SHARE.name,
        alias: '成员资格凭证 · 尊严证书',
        shares: MEMBER_SHARE.perMember,
        grantedAt: joinedAt,
        active: realNameVerified,
        rights: MEMBER_SHARE.rights.slice(),
        restrictions: MEMBER_SHARE.restrictions.slice(),
      },
      contributionBadges: [],
      governanceSeats: 0,
      coCreations: [],
      voteHistory: [],
    };
    this.members.set(memberId, profile);
    return profile;
  }

  /** 授予贡献徽章（由各生态达成条件时调用） */
  awardBadge(memberId, badgeKey) {
    const p = this.members.get(memberId);
    if (!p || !BADGES[badgeKey]) return false;
    if (p.contributionBadges.includes(badgeKey)) return false;
    p.contributionBadges.push(badgeKey);
    return true;
  }

  /** 记录共创署名（规则/章程共创） */
  addCoCreation(memberId, { workTitle, ecosystem = null, at = Date.now() }) {
    const p = this.members.get(memberId);
    if (!p) return false;
    p.coCreations.push({ workTitle, ecosystem, at });
    this.awardBadge(memberId, 'coAuthor');
    return true;
  }

  /** 创建治理提案
   * @param {string} [kind='normal']  'normal' | 'charter'
   * @param {string[]} [locksTouched] 触及的章程锁死项 key（触发超级多数程序）
   * @param {boolean} [removesLock]   是否试图废除锁死项本身（一律否决）
   */
  createProposal({ title, description, createdBy, options, deadline, kind = 'normal', locksTouched = [], removesLock = false }) {
    const p = this.members.get(createdBy);
    if (!p || !p.realNameVerified) throw new Error('仅实名共建者可发起提案');
    if (!Array.isArray(options) || options.length < 2) throw new Error('提案至少需要两个选项');
    for (const key of locksTouched) {
      if (!CHARTER_LOCKS[key]) throw new Error(`未知章程锁死项: ${key}`);
    }
    const id = `P${String(this.nextProposalId++).padStart(3, '0')}`;
    const proposal = {
      id, title, description, createdBy, options,
      deadline, votes: {}, createdAt: Date.now(),
      kind, locksTouched, removesLock,
    };
    this.proposals.set(id, proposal);
    return proposal;
  }

  /** 章程锁死项清单（治理文档 §2 / 平衡文档 §5） */
  getCharterLocks() { return CHARTER_LOCKS; }

  /**
   * 治理投票：一人一票 + 贡献加权
   * @param weight 由贡献值引擎提供的权重（默认 1，即纯一人一票）
   */
  castVote(memberId, proposalId, optionIndex, weight = 1) {
    const p = this.members.get(memberId);
    const proposal = this.proposals.get(proposalId);
    if (!p || !proposal) return false;
    if (proposal.deadline && Date.now() > proposal.deadline) return false;
    if (p.voteHistory.some((v) => v.proposalId === proposalId)) return false;

    proposal.votes[memberId] = { optionIndex, weight, at: Date.now(), signedBy: p.displayName };
    p.voteHistory.push({ proposalId, optionIndex, at: Date.now() });
    if (p.voteHistory.length >= 3) this.awardBadge(memberId, 'governor');
    p.governanceSeats = p.voteHistory.length;
    return true;
  }

  /** 统计提案结果（一人一票与贡献加权双轨展示） */
  tallyProposal(proposalId) {
    const proposal = this.proposals.get(proposalId);
    if (!proposal) return null;
    const byHead = {}, byWeight = {};
    proposal.options.forEach((_, i) => { byHead[i] = 0; byWeight[i] = 0; });
    for (const v of Object.values(proposal.votes)) {
      byHead[v.optionIndex] += 1;
      byWeight[v.optionIndex] += v.weight;
    }
    return {
      proposalId: proposal.id,
      title: proposal.title,
      totalVoters: Object.keys(proposal.votes).length,
      byHead,
      byWeight,
      votes: proposal.votes, // 公开署名可查
    };
  }

  /**
   * 结算提案（含章程锁死项保护）
   * ------------------------------------------------------------------
   * 普通提案：加权过半（默认 50%）且达到法定人数。
   * 章程类提案（kind=charter 或触及锁死项）：须 ≥2/3 加权多数 + 冷静期已满。
   * 试图废除锁死项本身（removesLock）：一律否决，不进入投票结果计算。
   * @returns {{passed:boolean, reason:string, requiredRatio:number, ratio:number, winningOption:number|null}}
   */
  closeProposal(proposalId, { coolingPeriodElapsed = false, quorumRatio = 0 } = {}) {
    const proposal = this.proposals.get(proposalId);
    if (!proposal) return { passed: false, reason: '提案不存在', requiredRatio: 1, ratio: 0, winningOption: null };

    const t = this.tallyProposal(proposalId);
    const totalWeight = Object.values(t.byWeight).reduce((s, v) => s + v, 0);
    let winningOption = null;
    let winWeight = 0;
    for (const [i, w] of Object.entries(t.byWeight)) {
      if (w > winWeight) { winWeight = w; winningOption = Number(i); }
    }
    const ratio = totalWeight > 0 ? winWeight / totalWeight : 0;
    const isCharter = proposal.kind === 'charter' || (proposal.locksTouched || []).length > 0;
    const requiredRatio = isCharter ? 2 / 3 : 0.5;

    const quorum = Math.max(1, Math.ceil(this.members.size * quorumRatio));
    if (t.totalVoters < quorum) {
      return { passed: false, reason: `未达法定人数（${t.totalVoters}/${quorum}）`, requiredRatio, ratio, winningOption };
    }
    if (proposal.removesLock) {
      return { passed: false, reason: '章程锁死项不可被投票废除（一票否决）', requiredRatio, ratio, winningOption };
    }
    if (ratio < requiredRatio) {
      return { passed: false, reason: `未达 ${Math.round(requiredRatio * 100)}% 门槛（实际 ${(ratio * 100).toFixed(1)}%）`, requiredRatio, ratio, winningOption };
    }
    if (isCharter && !coolingPeriodElapsed) {
      return { passed: false, reason: '章程类提案须经过冷静期后方可生效', requiredRatio, ratio, winningOption };
    }
    return { passed: true, reason: '通过', requiredRatio, ratio, winningOption };
  }

  /** 成员资格查询：是否已获得成员资格，及其权利/限制 */
  getMembershipStatus(memberId) {
    const p = this.members.get(memberId);
    if (!p) return null;
    return {
      memberId,
      hasMembership: p.baseShare.active && p.baseShare.shares === MEMBER_SHARE.perMember,
      share: p.baseShare,
      definition: MEMBER_SHARE,
      note: '成员资格指合作社社员身份；贡献分账来自当期真实收入、按贡献计算、可能为零。',
    };
  }

  /**
   * 生成首屏"你在这里建了什么" —— 尊严体验的核心
   */
  getFirstScreen(memberId) {
    const p = this.members.get(memberId);
    if (!p) return null;
    return {
      headline: `${p.displayName}，你在这里建了这些：`,
      identity: {
        base: p.baseShare.active ? '成员资格 · 已激活（成员资格凭证/尊严证书）' : '待实名激活',
        member: p.baseShare.active,
        badges: p.contributionBadges.map((k) => ({ key: k, ...BADGES[k] })),
        governanceSeats: p.governanceSeats,
      },
      built: {
        ecosystems: p.ecosystems,
        coCreations: p.coCreations,
      },
      // 明确不展示"你能分多少钱"作为第一屏
      note: '每位实名使用者都是共同所有者（社员身份）；贡献分账来自当期真实收入、按贡献计算、可能为零，不承诺任何回报。',
    };
  }

  getMember(memberId) { return this.members.get(memberId); }
}

module.exports = { IdentitySystem, BADGES, CHARTER_LOCKS, MEMBER_SHARE };
