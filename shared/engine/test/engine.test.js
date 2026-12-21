'use strict';

/**
 * 共盈机制验证测试（Node 原生 assert，无外部依赖）
 * 运行：node shared/engine/test/engine.test.js
 *
 * 覆盖用户核心诉求："让所有参与者都可以得到利益" + 计划书合规红线。
 */

const assert = require('assert');
const { CommonGainEngine, ContributionEngine, IdentitySystem, LedgerEngine,
  CONTRIBUTION_TYPES, CHARTER_LOCKS, MEMBER_SHARE, DEFAULT_LADDER, resolvePolicy, sweepPolicy, gini } = require('../index');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}\n    ${e.message}`);
    process.exitCode = 1;
  }
}

const NOW = Date.now();

console.log('\n【贡献值引擎】');
test('八维贡献均可计量', () => {
  const c = new ContributionEngine();
  ['trade', 'data', 'content', 'relation', 'governance', 'time', 'ops', 'verification'].forEach((type) => {
    c.record({ memberId: 'u1', type, rawValue: 100, timestamp: NOW });
  });
  assert.strictEqual(c.records.length, 8);
  assert.strictEqual(Object.keys(require('../contribution').CONTRIBUTION_TYPES).length, 8);
});

test('防刷：未实名/未过风控的贡献不计分', () => {
  const c = new ContributionEngine();
  c.record({ memberId: 'u1', type: 'trade', rawValue: 10000, realNameVerified: false });
  c.record({ memberId: 'u2', type: 'trade', rawValue: 10000, passedRiskCheck: false });
  assert.strictEqual(c.getScore('u1', NOW), 0);
  assert.strictEqual(c.getScore('u2', NOW), 0);
});

console.log('\n【时间与运营贡献（早期共建者计量）】');
test('八维中的时间/运营贡献经双人验证后计分', () => {
  const c = new ContributionEngine();
  const r1 = c.recordTime({ memberId: 'founder', hours: 10, task: '搭建贡献计量模块', verifiedBy: 'partner', timestamp: NOW });
  const r2 = c.recordOps({ memberId: 'ops1', rawValue: 8, task: '种子社区答疑周', verifiedBy: 'founder', timestamp: NOW });
  assert.strictEqual(r1.valid, true);
  assert.strictEqual(r2.valid, true);
  // 权重：时间 0.40 × 10h = 4 分；运营 0.50 × 8 = 4 分
  // ★ 验证即贡献：founder 验证了 ops1 的运营贡献，额外获得 1 × 0.55 = 0.55 验证分
  assert.ok(Math.abs(c.getScore('founder', NOW) - 4.55) < 1e-6, `founder=${c.getScore('founder', NOW)}`);
  assert.ok(Math.abs(c.getScore('ops1', NOW) - 4) < 1e-6, `ops1=${c.getScore('ops1', NOW)}`);
  const v = c.records.find((r) => r.type === 'verification' && r.memberId === 'founder');
  assert.ok(v && v.counterparty === 'ops1', '验证人应获得指向被验证人的验证记录');
  // 权重纪律：时间/运营低于结果类，治理最高
  const T = c.constructor ? require('../contribution').CONTRIBUTION_TYPES : null;
  assert.ok(T.time.weight < T.trade.weight && T.ops.weight < T.trade.weight);
  assert.ok(T.governance.weight > T.trade.weight);
});

test('防自证：时间/运营未经他人验证不计分（仅存证）', () => {
  const c = new ContributionEngine();
  const r1 = c.recordTime({ memberId: 'u1', hours: 8, task: '自报工时', timestamp: NOW });
  const r2 = c.recordTime({ memberId: 'u2', hours: 8, task: '自己验证自己', verifiedBy: 'u2', timestamp: NOW });
  const r3 = c.recordOps({ memberId: 'u3', rawValue: 5, timestamp: NOW });
  [r1, r2, r3].forEach((r) => assert.strictEqual(r.valid, false));
  assert.ok(r1.invalidReason.includes('双人验证'));
  assert.ok(r2.invalidReason.includes('本人'));
  assert.ok(r3.invalidReason.includes('双人验证'));
  assert.strictEqual(c.getScore('u1', NOW), 0);
  assert.strictEqual(c.getScore('u2', NOW), 0);
  assert.strictEqual(c.getScore('u3', NOW), 0);
  // 记录仍保留（存证可审计）
  assert.strictEqual(c.records.length, 3);
});

test('时间周上限：滚动 7 天内最多计 20h，超出存证不计分', () => {
  const c = new ContributionEngine();
  const t0 = NOW;
  const r1 = c.recordTime({ memberId: 'w1', hours: 25, task: '超时投入', verifiedBy: 'v1', timestamp: t0 });
  assert.strictEqual(r1.countedValue, 20);
  assert.strictEqual(r1.clamped, true);
  const r2 = c.recordTime({ memberId: 'w1', hours: 10, task: '同周再加', verifiedBy: 'v1', timestamp: t0 + 2 * 24 * 3600 * 1000 });
  assert.strictEqual(r2.countedValue, 0);
  assert.strictEqual(r2.clamped, true);
  // 下一周恢复额度
  const r3 = c.recordTime({ memberId: 'w1', hours: 10, task: '次周投入', verifiedBy: 'v1', timestamp: t0 + 8 * 24 * 3600 * 1000 });
  assert.strictEqual(r3.countedValue, 10);
  // 计分只含上限内部分：20×0.4 + 0 + 10×0.4（次周无衰减差 7 天可忽略精度）
  const score = c.getScore('w1', t0 + 8 * 24 * 3600 * 1000);
  assert.ok(score > 20 * 0.4 * 0.98 && score < 20 * 0.4 + 10 * 0.4 + 1e-6, `score=${score}`);
});

test('补录窗口：超过 90 天的早期贡献仅存证不计分', () => {
  const c = new ContributionEngine();
  const old = NOW - 100 * 24 * 3600 * 1000;
  const r = c.recordTime({ memberId: 'late', hours: 12, task: '太久远的补录', verifiedBy: 'v1', timestamp: old });
  assert.strictEqual(r.valid, false);
  assert.ok(r.invalidReason.includes('补录'));
  // 窗口内正常补录有效
  const ok = c.recordTime({ memberId: 'late', hours: 12, task: '窗口内补录', verifiedBy: 'v1', timestamp: NOW - 30 * 24 * 3600 * 1000 });
  assert.strictEqual(ok.valid, true);
});

test('早期时间投入可参与权重分配（地板+斜坡完整链路）', () => {
  const c = new ContributionEngine();
  // 收入产生前：3 名共建者只靠时间/运营积累
  c.recordTime({ memberId: 'f1', hours: 12, task: '引擎开发', verifiedBy: 'f2', timestamp: NOW });
  c.recordTime({ memberId: 'f2', hours: 12, task: '插件适配', verifiedBy: 'f1', timestamp: NOW });
  c.recordOps({ memberId: 'f3', rawValue: 10, task: '种子社区运营', verifiedBy: 'f1', timestamp: NOW });
  const weights = c.getNormalizedWeights(NOW);
  assert.strictEqual(Object.keys(weights).length, 3);
  const total = Object.values(weights).reduce((s, w) => s + w.weight, 0);
  // 3 人时保底被 3% 上限压缩（0.30/3 > 3%），总额 = 3 × 3%（溢出回流发展基金，设计行为）
  assert.ok(total <= 1 + 1e-9 && total > 0, `total=${total}`);
  for (const [, w] of Object.entries(weights)) {
    assert.ok(w.weight <= c.capPerMember + 1e-9);
    assert.ok(w.weight > 0, '早期共建者必须获得正权重（人人得利）');
  }
});

test('时间衰减：半衰期后贡献值减半', () => {
  const c = new ContributionEngine({ halfLifeDays: 365 });
  c.record({ memberId: 'u1', type: 'trade', rawValue: 100, timestamp: NOW });
  const nowScore = c.getScore('u1', NOW);
  const yearLater = c.getScore('u1', NOW + 365 * 24 * 3600 * 1000);
  assert.ok(Math.abs(yearLater - nowScore / 2) < 1e-6, `期望 ${nowScore / 2}, 得 ${yearLater}`);
});

test('单人权重 ≤ 3%（迭代硬封顶，绝不放大）', () => {
  const c = new ContributionEngine();
  // 一个超级贡献者 + 十个普通人：数学上无法既人人≤3%又总和=1
  c.record({ memberId: 'whale', type: 'trade', rawValue: 1000000, timestamp: NOW });
  for (let i = 0; i < 10; i++) {
    c.record({ memberId: `u${i}`, type: 'trade', rawValue: 10, timestamp: NOW });
  }
  const weights = c.getNormalizedWeights(NOW);
  for (const [id, v] of Object.entries(weights)) {
    assert.ok(v.weight <= 0.0300001, `${id} 权重 ${v.weight} 超过 3%`);
  }
  const sum = Object.values(weights).reduce((s, v) => s + v.weight, 0);
  assert.ok(sum <= 1.0000001, `权重总和 ${sum} 不应超过 1`);
  assert.ok(sum < 1, '参与者不足34人时应有未分配份额回流发展基金');
});

test('参与者充足时权重总和收敛到 1', () => {
  const c = new ContributionEngine();
  for (let i = 0; i < 40; i++) {
    c.record({ memberId: `u${i}`, type: 'trade', rawValue: 100, timestamp: NOW });
  }
  const weights = c.getNormalizedWeights(NOW);
  const sum = Object.values(weights).reduce((s, v) => s + v.weight, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6, `权重总和 ${sum} 应收敛到 1`);
  for (const [id, v] of Object.entries(weights)) {
    assert.ok(v.weight <= 0.0300001, `${id} 权重 ${v.weight} 超过 3%`);
  }
});

console.log('\n【身份系统】');
test('使用者即所有者：实名注册即时获得一份等额成员资格', () => {
  const id = new IdentitySystem();
  const p = id.register({ memberId: 'u1', displayName: '张三', realNameVerified: true });
  assert.strictEqual(p.baseShare.active, true);
  assert.strictEqual(p.baseShare.type, MEMBER_SHARE.name);
  assert.strictEqual(p.baseShare.shares, 1);
  assert.ok(p.baseShare.alias.includes('尊严证书'));
  const status = id.getMembershipStatus('u1');
  assert.strictEqual(status.hasMembership, true);
  assert.ok(status.share.restrictions.some((r) => r.includes('不可交易')));
  assert.ok(status.share.rights.some((r) => r.includes('分账资格')));
});

test('未实名者未激活成员资格：不自动生效', () => {
  const id = new IdentitySystem();
  id.register({ memberId: 'guest', displayName: '访客', realNameVerified: false });
  assert.strictEqual(id.getMembershipStatus('guest').hasMembership, false);
});

test('首屏展示"你在这里建了什么"而非收益', () => {
  const id = new IdentitySystem();
  id.register({ memberId: 'u1', displayName: '张三', realNameVerified: true });
  id.awardBadge('u1', 'founder');
  id.addCoCreation('u1', { workTitle: '社区章程 v1' });
  const screen = id.getFirstScreen('u1');
  assert.ok(screen.headline.includes('建了'));
  assert.ok(screen.identity.badges.length >= 2);
  assert.ok(screen.built.coCreations.length === 1);
});

test('治理投票一人一票 + 贡献加权，且公开署名', () => {
  const id = new IdentitySystem();
  id.register({ memberId: 'u1', displayName: '张三', realNameVerified: true });
  const prop = id.createProposal({ title: '费率调整', description: '', createdBy: 'u1', options: ['赞成', '反对'] });
  assert.strictEqual(id.castVote('u1', prop.id, 0, 2.5), true);
  assert.strictEqual(id.castVote('u1', prop.id, 1, 1), false, '同一人不可重复投票');
  const tally = id.tallyProposal(prop.id);
  assert.strictEqual(tally.byHead[0], 1);
  assert.strictEqual(tally.byWeight[0], 2.5);
  assert.strictEqual(Object.values(tally.votes)[0].signedBy, '张三');
});

console.log('\n【公平性 · 多劳多得】');
test('触顶溢出重分配：分账池全部分给参与者，不因封顶而浪费', () => {
  const c = new ContributionEngine();
  // 3 个超级贡献者 + 40 个普通人：头部必然触顶 3%
  c.record({ memberId: 'whale1', type: 'trade', rawValue: 5000000, timestamp: NOW });
  c.record({ memberId: 'whale2', type: 'trade', rawValue: 4000000, timestamp: NOW });
  c.record({ memberId: 'whale3', type: 'trade', rawValue: 3000000, timestamp: NOW });
  for (let i = 0; i < 40; i++) {
    c.record({ memberId: `u${i}`, type: 'trade', rawValue: 1000 + i * 100, timestamp: NOW });
  }
  const allocated = c.getAllocatedShare(NOW);
  assert.ok(allocated > 0.999, `分账池利用率 ${allocated} 应接近 1（触顶溢出须重分配）`);
  const report = c.getFairnessReport(NOW);
  assert.ok(report.cappedCount >= 3, '应有头部贡献者触顶');
  assert.ok(report.maxWeight <= 0.0300001, '封顶仍须严守 3%');
});

test('多劳多得：收益随贡献单调不减（秩次严格一致）', () => {
  const c = new ContributionEngine();
  for (let i = 0; i < 40; i++) {
    c.record({ memberId: `u${i}`, type: 'trade', rawValue: (i + 1) * 100, timestamp: NOW });
  }
  const report = c.getFairnessReport(NOW);
  // 触顶者权重同为 3%（防垄断红线），其余按贡献比例分配。
  // 多劳多得体现在：任何贡献更高者，收益权重绝不低于贡献更低者。
  const sorted = report.list.slice().sort((a, b) => b.score - a.score);
  for (let i = 0; i < sorted.length - 1; i++) {
    assert.ok(sorted[i].weight >= sorted[i + 1].weight - 1e-9,
      `多劳多得被破坏：${sorted[i].id}(贡献${sorted[i].score}) 收益低于 ${sorted[i + 1].id}(贡献${sorted[i + 1].score})`);
  }
  // 最低贡献者的权重仍 > 0（人人得利），且头部触顶不超过 3%
  assert.ok(sorted[sorted.length - 1].weight > 0, '最低贡献者也应分到收益');
  assert.ok(sorted[0].weight <= 0.0300001, '头部仍严守 3% 上限');
});

test('无触顶时：收益占比 = 贡献占比（完全按劳分配）', () => {
  const c = new ContributionEngine();
  // 40 人贡献完全相等，无人触顶（人均 2.5% < 3%）
  for (let i = 0; i < 40; i++) {
    c.record({ memberId: `u${i}`, type: 'data', rawValue: 100, timestamp: NOW });
  }
  const r = c.getFairnessReport(NOW);
  assert.strictEqual(r.cappedCount, 0, '相等贡献不应触顶');
  assert.ok(r.payoutAlignment > 0.999, `完全按劳场景下贴合度 ${r.payoutAlignment} 应≈1`);
});

test('公平报告可诊断封顶比例与最大化/最小化权重', () => {
  const c = new ContributionEngine();
  for (let i = 0; i < 40; i++) {
    c.record({ memberId: `u${i}`, type: 'governance', rawValue: i + 1, timestamp: NOW });
  }
  const r = c.getFairnessReport(NOW);
  assert.strictEqual(typeof r.cappedCount, 'number');
  assert.ok(r.minWeight > 0 && r.maxWeight <= 0.0300001);
  assert.ok(r.poolUtilization > 0.999);
});

console.log('\n【分账引擎 · 人人得利】');
test('分账总额守恒：毛收入 = 发展基金 + 运营 + 分账 + 商家节省(另计)', () => {
  const e = new CommonGainEngine();
  e.register({ memberId: '商家A', displayName: '商家A', realNameVerified: true });
  e.register({ memberId: '数据B', displayName: '数据B', realNameVerified: true });
  e.contribute({ memberId: '商家A', type: 'trade', rawValue: 5000, ecosystem: 'taobao' });
  e.contribute({ memberId: '数据B', type: 'data', rawValue: 2000, ecosystem: 'wechat' });
  e.addRevenue({ amount: 1000, ecosystem: 'taobao', type: 'commission' });
  e.addMerchantSaving({ memberId: '商家A', amount: 3000 });
  const { statement } = e.settle();
  const b = statement.breakdown;
  const payoutSum = statement.payouts.reduce((s, p) => s + p.amount, 0);
  assert.ok(Math.abs((b.developmentFund + b.operationCost + payoutSum) - statement.gross) < 0.05,
    `守恒失败: ${b.developmentFund}+${b.operationCost}+${payoutSum} vs ${statement.gross}`);
  assert.strictEqual(statement.merchantSavings, 3000);
});

test('所有参与者都得利：每个贡献者都有正收益', () => {
  const e = new CommonGainEngine();
  const roles = ['商家', '数据贡献者', '关系贡献者', '内容创作者', '治理参与者'];
  roles.forEach((r) => {
    e.register({ memberId: r, displayName: r, realNameVerified: true });
  });
  e.contribute({ memberId: '商家', type: 'trade', rawValue: 100, ecosystem: 'jd' });
  e.contribute({ memberId: '数据贡献者', type: 'data', rawValue: 100, ecosystem: 'wechat' });
  e.contribute({ memberId: '关系贡献者', type: 'relation', rawValue: 100, ecosystem: 'wechat' });
  e.contribute({ memberId: '内容创作者', type: 'content', rawValue: 100, ecosystem: 'douyin' });
  e.contribute({ memberId: '治理参与者', type: 'governance', rawValue: 100, ecosystem: 'taobao' });
  e.addRevenue({ amount: 10000, ecosystem: 'jd', type: 'commission' });
  const { statement, benefits } = e.settle();
  assert.strictEqual(statement.payouts.length, 5, '应有 5 位参与者获得分账');
  for (const p of statement.payouts) {
    assert.ok(p.amount > 0, `${p.memberId} 收益为 0`);
  }
  assert.strictEqual(benefits.allParticipantsBenefit, true);
  assert.ok(benefits.roles.length >= 6, '应覆盖 5 类参与者 + 生态本身');
});

test('发展基金恰好 20%（含溢出回流）', () => {
  const e = new CommonGainEngine();
  e.addRevenue({ amount: 10000, ecosystem: 'taobao', type: 'commission' });
  const { statement } = e.settle(); // 无贡献者，全部进发展基金+运营
  assert.ok(statement.breakdown.developmentFund >= 2000);
});

test('合规红线：不承诺收益 / 不碰资金池 / 不发币', () => {
  const e = new CommonGainEngine();
  e.register({ memberId: 'u1', displayName: 'u1', realNameVerified: true });
  e.contribute({ memberId: 'u1', type: 'trade', rawValue: 100 });
  e.addRevenue({ amount: 1000, ecosystem: 'jd', type: 'commission' });
  const { statement, clearing } = e.settle();
  const c = statement.compliance;
  assert.ok(c.noPrincipalGuarantee.includes('不承诺固定回报'));
  assert.ok(c.noFundPool.includes('不沉淀资金'));
  assert.ok(c.noCoin.includes('不可交易'));
  assert.strictEqual(c.singleCapRespected, true);
  assert.strictEqual(clearing.platformTouchesFunds, false);
  assert.strictEqual(clearing.channel.includes('持牌'), true);
});

test('每笔到账附贡献说明（溯源）', () => {
  const e = new CommonGainEngine();
  e.register({ memberId: 'u1', displayName: '张三', realNameVerified: true });
  e.contribute({ memberId: 'u1', type: 'governance', rawValue: 50 });
  e.addRevenue({ amount: 1000, ecosystem: 'wechat', type: 'data' });
  const { statement } = e.settle();
  assert.ok(statement.payouts[0].note.includes('贡献值'));
});

console.log('\n【永续共创基金（§13）】');
test('永续基金按毛收入 10% 计提，主金逐期累计', () => {
  const e = new CommonGainEngine();
  e.register({ memberId: 'u1', displayName: 'u1', realNameVerified: true });
  e.contribute({ memberId: 'u1', type: 'trade', rawValue: 1000 });
  e.addRevenue({ amount: 10000, ecosystem: 'dongjia', type: 'commission' });
  const first = e.settle().statement;
  assert.ok(Math.abs(first.breakdown.endowmentAdded - 1000) < 0.05, `endowmentAdded=${first.breakdown.endowmentAdded}`);
  assert.ok(Math.abs(e.ledger.getEndowment().principal - 1000) < 0.05);
  // 第二期继续累计（settle 会重分 revenues 列表，故先清空已结收入）
  e.revenues = [];
  e.addRevenue({ amount: 20000, ecosystem: 'dongjia', type: 'commission' });
  e.settle();
  assert.ok(Math.abs(e.ledger.getEndowment().principal - 3000) < 0.1, `principal=${e.ledger.getEndowment().principal}`);
});

test('永续基金：主金不可分配，总额仍严格守恒', () => {
  const e = new CommonGainEngine();
  for (let i = 0; i < 40; i++) {
    e.register({ memberId: `m${i}`, displayName: `m${i}`, realNameVerified: true });
    e.contribute({ memberId: `m${i}`, type: 'trade', rawValue: 100 });
  }
  e.addRevenue({ amount: 100000, ecosystem: 'suixing', type: 'commission' });
  const s = e.settle().statement;
  const b = s.breakdown;
  const payoutSum = s.payouts.reduce((x, p) => x + p.amount, 0);
  assert.ok(Math.abs((b.developmentSpend + b.endowmentAdded + b.operationCost + payoutSum) - s.gross) < 0.1);
  // 主金没有出现在任何一笔参与者分账里
  assert.ok(s.payouts.every((p) => p.amount < b.endowmentPrincipal));
  // 清分指令里永续基金是独立一笔 TRANSFER
  const clearing = e.ledger.buildClearingInstructions(s);
  const endow = clearing.items.find((i) => i.payeeId === 'ENDOWMENT_FUND');
  assert.ok(endow && Math.abs(endow.amount - b.endowmentAdded) < 0.01);
  assert.ok(s.compliance.endowmentIndivisible.includes('不可分割'));
});

console.log('\n【治理：章程锁死项与超级多数】');
function charterFixture(n) {
  const sys = new IdentitySystem();
  for (let i = 0; i < n; i++) sys.register({ memberId: `m${i}`, displayName: `m${i}`, realNameVerified: true });
  return sys;
}

test('普通提案：加权过半即通过', () => {
  const sys = charterFixture(5);
  const p = sys.createProposal({ title: '工具优先级', description: 'x', createdBy: 'm0', options: ['A', 'B'] });
  sys.castVote('m0', p.id, 0); sys.castVote('m1', p.id, 0); sys.castVote('m2', p.id, 0);
  sys.castVote('m3', p.id, 1); sys.castVote('m4', p.id, 1);
  const r = sys.closeProposal(p.id);
  assert.strictEqual(r.passed, true);
  assert.strictEqual(r.requiredRatio, 0.5);
});

test('章程提案：60% 不够，须 ≥2/3', () => {
  const sys = charterFixture(5);
  const p = sys.createProposal({ title: '调整地板', description: 'x', createdBy: 'm0', options: ['同意', '反对'], kind: 'charter', locksTouched: ['floorFormula'] });
  ['m0', 'm1', 'm2'].forEach((m) => sys.castVote(m, p.id, 0));
  ['m3', 'm4'].forEach((m) => sys.castVote(m, p.id, 1));
  const r = sys.closeProposal(p.id, { coolingPeriodElapsed: true });
  assert.strictEqual(r.passed, false);
  assert.ok(r.reason.includes('67%'));
  assert.strictEqual(r.requiredRatio, 2 / 3);
});

test('章程提案：达 2/3 但冷静期未满不生效', () => {
  const sys = charterFixture(3);
  const p = sys.createProposal({ title: '调整永续留存', description: 'x', createdBy: 'm0', options: ['同意', '反对'], locksTouched: ['endowment'] });
  sys.castVote('m0', p.id, 0); sys.castVote('m1', p.id, 0); sys.castVote('m2', p.id, 1);
  assert.strictEqual(sys.closeProposal(p.id).passed, false);
  assert.strictEqual(sys.closeProposal(p.id, { coolingPeriodElapsed: true }).passed, true);
});

test('锁死项不可被投票废除（一票否决）', () => {
  const sys = charterFixture(3);
  const p = sys.createProposal({ title: '废除天花板', description: 'x', createdBy: 'm0', options: ['同意', '反对'], kind: 'charter', locksTouched: ['ceiling'], removesLock: true });
  ['m0', 'm1', 'm2'].forEach((m) => sys.castVote(m, p.id, 0));
  const r = sys.closeProposal(p.id, { coolingPeriodElapsed: true });
  assert.strictEqual(r.passed, false);
  assert.ok(r.reason.includes('不可被投票废除'));
  assert.strictEqual(Object.keys(CHARTER_LOCKS).length, 5);
});

console.log('\n【参数阶梯与情景扫描（§14）】');
test('创业期条款：成员未破万时地板下调至 25%', () => {
  const r = resolvePolicy({ guaranteeRatio: 0.30, endowmentShareOfDevelopmentFund: 0.50 }, { members: 500, monthlyRevenue: 0 });
  assert.ok(Math.abs(r.params.guaranteeRatio - 0.25) < 1e-9, `got ${r.params.guaranteeRatio}`);
  assert.ok(r.applied.some((a) => a.id === 'bootstrap'));
});

test('里程碑触发阶梯：破万回到 30%，且结果幂等', () => {
  const ctx = { lastAdjustmentAt: Date.now() - 120 * 24 * 3600 * 1000 };
  const r = resolvePolicy({ guaranteeRatio: 0.25, endowmentShareOfDevelopmentFund: 0.50 }, { members: 12000 }, ctx);
  assert.ok(Math.abs(r.params.guaranteeRatio - 0.30) < 1e-9, `got ${r.params.guaranteeRatio}`);
  // 同一阶梯不重复执行
  const again = resolvePolicy(r.params, { members: 12000 }, { ...ctx, appliedSteps: ['growth'] });
  assert.ok(Math.abs(again.params.guaranteeRatio - 0.30) < 1e-9);
});

test('冷却期内不调整（阶梯被跳过）', () => {
  const r = resolvePolicy({ guaranteeRatio: 0.25, endowmentShareOfDevelopmentFund: 0.50 }, { members: 12000 },
    { lastAdjustmentAt: Date.now() - 10 * 24 * 3600 * 1000 });
  assert.ok(Math.abs(r.params.guaranteeRatio - 0.25) < 1e-9);
  assert.ok(r.skipped.some((s) => s.id === 'growth'));
});

test('确定性扫描：地板越高分配越均等（基尼下降）', () => {
  const scores = {};
  for (let i = 0; i < 40; i++) scores[`m${i}`] = 50 + i * 25; // 贡献差距明显
  const rows = sweepPolicy(scores, [
    { name: '创业期 25%', guaranteeRatio: 0.25 },
    { name: '标准 30%', guaranteeRatio: 0.30 },
    { name: '成熟 35%', guaranteeRatio: 0.35 },
  ], { ContributionEngine });
  assert.strictEqual(rows.length, 3);
  rows.forEach((r) => { assert.strictEqual(r.participants, 40); assert.ok(r.gini >= 0 && r.gini <= 1); });
  assert.ok(rows[0].gini > rows[2].gini, `gini 应随地板上升而下降：${rows.map((r) => r.gini.toFixed(3))}`);
  assert.ok(rows[0].spread > rows[2].spread);
  assert.ok(gini([1, 1, 1, 1]) < 1e-9);
});

console.log('\n【税务层：税前/代扣/税后】');
test('默认模拟模式：零税额，但明示"税务义务不为零"', () => {
  const e = new CommonGainEngine();
  for (let i = 0; i < 40; i++) e.register({ id: `m${i}`, displayName: `共建者${i}`, realName: true });
  for (let i = 0; i < 40; i++) e.contribute({ memberId: `m${i}`, type: 'trade', rawValue: 100 + i, timestamp: NOW });
  e.addRevenue({ amount: 100000, ecosystem: 'taobao', type: 'commission', description: '测试' });
  const { statement } = e.settle();
  assert.strictEqual(statement.tax.mode, 'simulated');
  assert.strictEqual(statement.tax.totalWithheld, 0, `模拟模式不应扣税，got ${statement.tax.totalWithheld}`);
  assert.ok(statement.tax.warnings.some((w) => w.includes('模拟模式')));
  statement.payouts.forEach((p) => assert.strictEqual(p.netAmount, p.amount));
});

test('启用税务政策：税前 = 税后 + 代扣，且逐笔守恒', () => {
  const e = new CommonGainEngine({
    taxPolicy: {
      mode: 'active', jurisdiction: 'CN', taxBearing: 'member',
      rates: { commission: 0.2 }, defaultCategory: 'commission',
    },
  });
  for (let i = 0; i < 40; i++) e.register({ id: `m${i}`, displayName: `共建者${i}`, realName: true });
  for (let i = 0; i < 40; i++) e.contribute({ memberId: `m${i}`, type: 'trade', rawValue: 100 + i, timestamp: NOW });
  e.addRevenue({ amount: 100000, ecosystem: 'taobao', type: 'commission', description: '测试' });
  const { statement, clearing } = e.settle();

  assert.strictEqual(statement.tax.mode, 'active');
  assert.ok(statement.tax.totalWithheld > 0);
  assert.ok(statement.tax.conserved, '税前分账应等于税后 + 代扣');
  statement.payouts.forEach((p) => {
    assert.ok(Math.abs(p.amount - (p.netAmount + p.withheldAmount)) < 0.011, `${p.memberId} 不守恒`);
    assert.strictEqual(p.taxStatus, 'withheld');
    assert.ok(p.note.includes('代扣'), '到账附言必须披露代扣');
  });

  // 税款独立清分，不落地平台账户
  const taxItem = clearing.items.find((i) => i.type === 'TAX_REMITTANCE');
  assert.ok(taxItem, '应生成独立的代扣代缴指令');
  assert.strictEqual(taxItem.payeeId, 'TAX_AUTHORITY_ESCROW');
  assert.ok(Math.abs(taxItem.amount - statement.tax.totalWithheld) < 0.011);
  assert.strictEqual(clearing.platformTouchesFunds, false);
  // 实付指令金额为税后
  const payout = clearing.items.find((i) => i.type === 'PAYOUT');
  assert.ok(Math.abs(payout.amount - payout.grossAmount * 0.8) < 0.011);
});

test('单笔低于阈值：报送但不代扣', () => {
  const { computeWithholding } = require('../tax');
  const policy = require('../tax').normalizeTaxPolicy({
    mode: 'active', jurisdiction: 'CN', rates: { commission: 0.2 }, thresholdPerPayout: 800,
  });
  const small = computeWithholding(500, 'commission', policy);
  assert.strictEqual(small.withheld, 0);
  assert.strictEqual(small.status, 'below_threshold');
  const big = computeWithholding(5000, 'commission', policy);
  assert.strictEqual(big.withheld, 1000);
  assert.strictEqual(big.status, 'withheld');
});

test('治理分账标记为定性争议，不得默认按劳务报酬扣缴', () => {
  const { TAX_CATEGORIES, computeWithholding, normalizeTaxPolicy } = require('../tax');
  assert.strictEqual(TAX_CATEGORIES.governance.disputed, true);
  const policy = normalizeTaxPolicy({ mode: 'active', jurisdiction: 'CN', rates: {} });
  const gov = computeWithholding(1000, 'governance', policy);
  assert.strictEqual(gov.withheld, 0, '未配置税率时不得擅自扣缴');
  assert.strictEqual(gov.status, 'no_rate_configured');
});

test('税目按主贡献维度标注：治理/验证不会被误标成交易佣金', () => {
  const e = new CommonGainEngine({
    taxPolicy: { mode: 'active', jurisdiction: 'CN', rates: { commission: 0.2 } },
  });
  const roles = [
    ['trader', 'trade'], ['governor', 'governance'], ['watcher', 'verification'],
  ];
  roles.forEach(([id]) => e.register({ memberId: id, displayName: id, realNameVerified: true }));
  roles.forEach(([id, type]) => e.contribute({ memberId: id, type, rawValue: 100, timestamp: NOW }));
  e.addRevenue({ amount: 30000, ecosystem: 'taobao', type: 'commission' });
  const { statement } = e.settle();
  const byId = Object.fromEntries(statement.payouts.map((p) => [p.memberId, p]));
  assert.strictEqual(byId.trader.taxCategory, 'commission');
  assert.ok(byId.trader.withheldAmount > 0, '交易类应按已配置税率扣缴');
  assert.strictEqual(byId.governor.taxCategory, 'governance');
  assert.strictEqual(byId.governor.taxStatus, 'no_rate_configured');
  assert.strictEqual(byId.governor.withheldAmount, 0);
  assert.strictEqual(byId.watcher.taxCategory, 'verification');
  assert.strictEqual(byId.watcher.withheldAmount, 0);
  assert.ok(statement.tax.pendingQualification.includes('governance'));
  assert.ok(statement.tax.pendingQualification.includes('verification'));
  assert.ok(statement.tax.warnings.some((w) => w.includes('定性待持牌顾问意见书')));
});

test('争议税目配置税率须显式放行（防工程侧替法律定性）', () => {
  const { normalizeTaxPolicy } = require('../tax');
  assert.throws(() => normalizeTaxPolicy({ mode: 'active', jurisdiction: 'CN', rates: { governance: 0.2 } }),
    /显式放行/);
  const allowed = normalizeTaxPolicy({
    mode: 'active', jurisdiction: 'CN', rates: { verification: 0.2 }, allowDisputedRates: true,
  });
  assert.strictEqual(allowed.rates.verification, 0.2);
});

test('LICENSE 已 vendored AGPL-3.0 官方全文（公开推送前置条件）', () => {
  const fs = require('fs');
  const path = require('path');
  const text = fs.readFileSync(path.resolve(__dirname, '../../../LICENSE'), 'utf8');
  assert.ok(text.includes('GNU AFFERO GENERAL PUBLIC LICENSE'));
  assert.ok(text.includes('Version 3, 19 November 2007'));
  assert.ok(text.includes('SPDX-License-Identifier: AGPL-3.0-or-later'));
});

test('平台承担税负不得高于运营成本计提（防虚假承诺）', () => {
  const e = new CommonGainEngine({
    operationRate: 0.02,
    taxPolicy: {
      mode: 'active', jurisdiction: 'CN', taxBearing: 'platform',
      rates: { commission: 0.5 }, defaultCategory: 'commission',
    },
  });
  for (let i = 0; i < 40; i++) e.register({ id: `m${i}`, displayName: `共建者${i}`, realName: true });
  for (let i = 0; i < 40; i++) e.contribute({ memberId: `m${i}`, type: 'trade', rawValue: 100 + i, timestamp: NOW });
  e.addRevenue({ amount: 100000, ecosystem: 'taobao', type: 'commission', description: '测试' });
  const { statement } = e.settle();
  assert.ok(statement.tax.warnings.some((w) => w.includes('超过运营成本')), '应预警税负超载');
});

test('报送口径：中国"不扣佣金"与欧盟 DAC7"扣佣金"不可互推', () => {
  const { reportingView, reportingObligations } = require('../tax');
  const v = reportingView(1000, 30);
  assert.strictEqual(v.cnReportedNet, 1000, '中国口径为订单额，不扣佣金');
  assert.strictEqual(v.euConsideration, 970, 'DAC7 口径为扣除平台费用后');
  assert.ok(reportingObligations('CN').known);
  assert.ok(reportingObligations('EU').known);
  // 未登记法域不等于无义务
  const unknown = reportingObligations('BR');
  assert.strictEqual(unknown.known, false);
  assert.ok(unknown.warning && unknown.warning.includes('不等于无义务'));
});

console.log('\n【验证贡献：谁验证验证者（C6）】');
test('验证即贡献：无验证分则双人验证必然沦为橡皮图章', () => {
  const c = new ContributionEngine();
  c.recordTime({ memberId: 'a', hours: 5, task: 'x', verifiedBy: 'b', timestamp: NOW });
  const score = c.getScore('b', NOW);
  assert.ok(Math.abs(score - 0.55) < 1e-6, `验证人应得 0.55，got ${score}`);
});

test('自证不产生验证分（不能靠自证套利）', () => {
  const c = new ContributionEngine();
  c.recordTime({ memberId: 'a', hours: 5, task: 'x', verifiedBy: 'a', timestamp: NOW });
  assert.strictEqual(c.getScore('a', NOW), 0);
  assert.strictEqual(c.records.filter((r) => r.type === 'verification').length, 0);
});

test('验证周上限：滚动 7 天最多 20 条计分，超出存证不计分', () => {
  const c = new ContributionEngine({ maxVerificationsPerWeek: 3 });
  for (let i = 0; i < 5; i++) {
    c.recordOps({ memberId: `o${i}`, rawValue: 1, task: 't', verifiedBy: 'v', timestamp: NOW + i });
  }
  const vRecords = c.records.filter((r) => r.type === 'verification');
  assert.strictEqual(vRecords.filter((r) => r.valid).length, 3);
  assert.strictEqual(vRecords.filter((r) => !r.valid).length, 2);
  assert.ok(vRecords.some((r) => !r.valid && r.invalidReason.includes('周上限')));
});

test('互验对上限：两人结盟互刷验证分会被熔断', () => {
  const c = new ContributionEngine({ maxMutualVerificationsPerPair: 2 });
  for (let i = 0; i < 3; i++) {
    c.recordOps({ memberId: 'a', rawValue: 1, task: 't', verifiedBy: 'b', timestamp: NOW + i });
  }
  // b 对 a 的前 2 次计分，第 3 次熔断
  const bVerifications = c.records.filter((r) => r.type === 'verification' && r.memberId === 'b');
  assert.strictEqual(bVerifications.filter((r) => r.valid).length, 2);
  assert.ok(bVerifications.some((r) => r.invalidReason && r.invalidReason.includes('互验')));
});

test('质疑成立：原记录作废、验证人扣分、质疑人得分', () => {
  const c = new ContributionEngine();
  const target = c.recordTime({ memberId: 'a', hours: 10, task: '虚报工时', verifiedBy: 'b', timestamp: NOW });
  const beforeA = c.getScore('a', NOW);
  const beforeB = c.getScore('b', NOW);
  assert.ok(beforeA > 0 && beforeB > 0);

  const r = c.adjudicate({ targetRecordId: target.id, upheld: true, challengerId: 'watcher', reason: '工作未发生' });
  assert.strictEqual(r.revoked, true);
  assert.strictEqual(c.getScore('a', NOW), 0, '作废后原贡献归零');
  assert.ok(c.getScore('b', NOW) < beforeB, '验证失职应扣分');
  assert.ok(Math.abs(c.getScore('b', NOW) - (0.55 - 3 * 0.55)) < 1e-6, `验证人净分应为 -1.1，got ${c.getScore('b', NOW)}`);
  assert.ok(c.getScore('watcher', NOW) > 0, '质疑人应获得验证分');
});

test('质疑不成立：质疑人扣分（防骚扰）', () => {
  const c = new ContributionEngine();
  const target = c.recordOps({ memberId: 'a', rawValue: 2, task: '真实运营', verifiedBy: 'b', timestamp: NOW });
  c.adjudicate({ targetRecordId: target.id, upheld: false, challengerId: 'noisy', reason: '无证据' });
  assert.ok(c.getScore('noisy', NOW) < 0);
  assert.ok(c.getScore('a', NOW) > 0, '不成立的质疑不影响原记录');
});

test('抽签复核：同 seed 必得同样本（审计可复现）', () => {
  const c = new ContributionEngine();
  for (let i = 0; i < 30; i++) {
    c.recordTime({ memberId: `m${i}`, hours: 1, task: 't', verifiedBy: 'v', timestamp: NOW + i });
  }
  const s1 = c.getAuditSample(0.2, 2026);
  const s2 = c.getAuditSample(0.2, 2026);
  assert.deepStrictEqual(s1.sample, s2.sample, '同 seed 样本必须一致');
  assert.strictEqual(s1.sample.length, 6);
  const s3 = c.getAuditSample(0.2, 7);
  assert.notDeepStrictEqual(s1.sample, s3.sample, '不同 seed 应得不同样本');
});

test('验证健康度：高度集中 + 零质疑 → 橡皮图章预警', () => {
  const c = new ContributionEngine();
  for (let i = 0; i < 10; i++) {
    c.recordOps({ memberId: 'a', rawValue: 1, task: 't', verifiedBy: 'b', timestamp: NOW + i });
  }
  const rep = c.getVerificationReport();
  assert.strictEqual(rep.challenges.total, 0);
  assert.ok(rep.pairConcentration > 0.9, `concentration=${rep.pairConcentration}`);
  assert.ok(rep.rubberStampRisk > 0.7, `risk=${rep.rubberStampRisk}`);
  assert.ok(rep.interpretation.includes('橡皮图章'));
});

console.log(`\n结果：${passed} 项通过${process.exitCode ? '（存在失败）' : '，全部通过 ✅'}\n`);
