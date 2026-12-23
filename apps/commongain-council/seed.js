/* 共盈议事演示种子数据（纯数据，无逻辑）
 * 提案类别：product 产品方向 / rule 社区规则 / tech 技术实现 / params 分配参数（仅意见征集）
 * phase：discuss 讨论中 / vote 表决中 / closed 已截止
 * createdAtDaysAgo / deadlineDaysFromNow 由 app.js 转成时间戳
 */
(function (root) {
  'use strict';
  root.CG_COUNCIL_SEED = {
    activeParticipants: 24,
    proposals: [
      {
        id: 'p1',
        title: '在共盈生活里增加「体验纠错」公开记录',
        category: 'product',
        kind: 'mixed',
        author: '阿禾',
        createdAtDaysAgo: 6,
        deadlineDaysFromNow: 2,
        phase: 'vote',
        votes: { for: 9, against: 3, abstain: 2 },
        outcome: null,
        problem: '现在只能对一条体验点「有用」，遇到夸大或过时的信息，只能私下提醒，别人看不到纠错过程。',
        solution: '方案 A：每条体验下增加「纠错」入口，纠错理由公开，原作者可回应；方案 B：只做私信提醒，不公开。倾向方案 A，先在一个社区试运行。',
        risk: '可能出现恶意纠错或商家施压。对策：纠错需给出具体理由，被纠错方可申诉，处理结果公开摘要。',
        review: '试运行 30 天后看三项：纠错数量、被采纳比例、是否有商家施压投诉。',
        metric: '试运行 30 天：纠错数量、被采纳比例、商家施压投诉数；每条纠错理由与处理结果公开，可按公开记录复算。',
        scope: '发布体验的共建者与商家；替代选项：仅私信提醒（方案 B）或公开纠错（方案 A）。',
        rollback: '出现两起以上核实无误的恶意纠错或商家施压投诉，立即暂停并回滚为仅私信提醒。',
        trialDays: 30,
        forecasts: [
          { actor: '林间', claim: '纠错入口上线 30 天内，被采纳比例不会高于 40%（按公开处理记录可复算）', daysAgo: 2 }
        ],
        minorityOpinions: [
          { id: 'p1-o1', author: '石头', text: '公开纠错可能被用来打压说真话的体验者，建议先只对勾选「真实到店」的体验开放纠错。', endorses: ['石头'], daysAgo: 3 }
        ]
      },
      {
        id: 'p2',
        title: '明确维护者任期与复核规则（公约修订）',
        category: 'rule',
        kind: 'value',
        author: '林间',
        createdAtDaysAgo: 9,
        deadlineDaysFromNow: 4,
        phase: 'vote',
        votes: { for: 5, against: 2, abstain: 1 },
        outcome: null,
        problem: '公约写了维护者任期 6 个月、可连任，但没有写届满后如何复核、逾期不回应怎么办。',
        solution: '补充两条：任期届满须公开复盘一次，不自动连任；维护者对提案逾期 7 天不回应，提案人可申请另一位维护者接手。',
        risk: '增加维护者负担。对策：复盘模板化，只填三栏（做了什么、没做什么、下阶段）。',
        review: '生效后 60 天复盘一次，看是否有提案因无人回应而停滞。',
        scope: '全体实名参与者与维护者；替代选项：维持现状 / 任期届满公开复盘不自动连任 / 逾期 14 天由他人接手。',
        rollback: '生效后 60 天内出现两起以上因无人回应导致提案停滞，即回滚为原规则。',
        trialDays: 60,
        minorityOpinions: [
          { id: 'p2-o1', author: '石头', text: '「逾期 7 天不回应就换人」容易把正常休假当成失职，建议放宽到 14 天并允许公开说明。', endorses: ['石头', '小满', '阿禾'], daysAgo: 3 }
        ]
      },
      {
        id: 'p3',
        title: '关于保底计提比例的意见征集（非决议）',
        category: 'params',
        kind: 'value',
        author: '石头',
        createdAtDaysAgo: 4,
        deadlineDaysFromNow: 5,
        phase: 'vote',
        votes: { for: 4, against: 6, abstain: 3 },
        outcome: null,
        problem: '有共建者提出，早期可分配收入较少时，30% 的计提是否偏高，想听听大家的意见。',
        solution: '本提案只做意见征集，不形成任何决定。分配参数的调整须先出公平性报告，经公开讨论并由正式组织依章程决定。',
        risk: '容易被误解为「投票就能改分配参数」。页面会明确标注：意见征集，不构成决议。',
        review: '意见汇总后公开，供后续公平性报告参考。',
        scope: '全体参与者（涉及参与者分账池计提比例）；替代选项：维持 30% / 早期阶梯计提；本提案仅意见征集，不形成决议。'
      },
      {
        id: 'p4',
        title: '共盈议事是否开放匿名提案？',
        category: 'product',
        kind: 'mixed',
        author: '小满',
        createdAtDaysAgo: 2,
        deadlineDaysFromNow: 5,
        phase: 'discuss',
        votes: { for: 0, against: 0, abstain: 0 },
        outcome: null,
        problem: '有些议题大家愿意讨论但不想署名，担心被贴标签。',
        solution: '方案 A：允许匿名发起，但表决仍按账号一人一票；方案 B：只允许匿名讨论，不允许匿名提案。',
        risk: '匿名可能被用来刷提案或攻击他人。对策：匿名提案同样受讨论秩序约束，违规照常处置。',
        review: '讨论满 7 天再决定是否进入表决。',
        metric: '匿名提案占比、被认定滥用（刷提案或人身攻击）的比例；讨论满 7 天后按公开提案记录统计。',
        scope: '提案人与被讨论对象；替代选项：允许匿名提案 / 仅允许匿名讨论不匿名提案 / 维持实名。',
        rollback: '出现匿名提案用于攻击他人且无法处置时，立即回滚为实名提案。',
        trialDays: 30,
        minorityOpinions: [
          { id: 'p4-o1', author: '阿禾', text: '匿名提案容易被用来刷提案或攻击他人，建议先只开放匿名讨论，提案仍然实名。', endorses: ['阿禾', '石头'], daysAgo: 1 }
        ]
      },
      {
        id: 'p5',
        title: '统一场景 App 的本地存储前缀',
        category: 'tech',
        kind: 'fact',
        author: '维护者 · 阿青',
        createdAtDaysAgo: 1,
        deadlineDaysFromNow: 6,
        phase: 'discuss',
        votes: { for: 0, against: 0, abstain: 0 },
        outcome: null,
        problem: '不同场景 App 的 localStorage 键名容易撞车，测试也不好写。',
        solution: '统一为 cg_<短名>_ 前缀，例如 cg_life_、cg_council_；由模板和校验脚本共同约束。',
        risk: '改动会触及已有拷贝，需要一次性同步。属可逆技术选择，由维护者评审决定。',
        review: '合并后跑一遍场景校验与烟雾测试即可。',
        metric: '改完后运行场景校验与测试全部通过、各 App 的 localStorage 键名无冲突；可用 grep 前缀复算。',
        rollback: '任一场景数据丢失或校验失败，即回退到旧前缀。'
      },
      {
        id: 'p6',
        title: '首页只展示「真实到店或购买」的体验',
        category: 'product',
        kind: 'mixed',
        author: '阿禾',
        createdAtDaysAgo: 20,
        deadlineDaysFromNow: -8,
        phase: 'closed',
        votes: { for: 12, against: 2, abstain: 1 },
        outcome: 'passed',
        problem: '没有真实消费的体验容易变成云评测，参考价值低。',
        solution: '发布体验须勾选真实到店或购买承诺，未勾选的仅进入草稿，不公开展示。',
        risk: '可能挡住一部分善意分享。对策：保留「到店见闻」单独标签，与「购买体验」区分展示。',
        review: '已运行 20 天，体验质量反馈良好，继续观察。',
        metric: '首页展示体验中勾选真实到店或购买承诺的比例、有效体验数量与可信度反馈；按公开体验记录统计。',
        rollback: '30 天内有效体验数量下降超过一半，或核实两起以上虚假承诺，即回滚为原展示规则。',
        trialDays: 30,
        trialEndsAfterDays: 22,
        sunset: true,
        forecasts: [
          { actor: '阿禾', claim: '真实承诺上线后 30 天内，有效体验数量下降不会超过三成', daysAgo: 9 }
        ]
      },
      {
        id: 'p7',
        title: '给每条提案增加「撤回」按钮',
        category: 'product',
        kind: 'mixed',
        author: '小满',
        createdAtDaysAgo: 15,
        deadlineDaysFromNow: -5,
        phase: 'closed',
        votes: { for: 2, against: 8, abstain: 2 },
        outcome: 'not_passed',
        problem: '提案人有时想撤回自己的提案。',
        solution: '在提案详情页增加撤回按钮，撤回后保留记录但不再展示在列表。',
        risk: '撤回可能被用来回避讨论记录。对策：撤回保留公开记录，只标记状态。',
        review: '未获通过，提案人可修订后重新提交。',
        metric: '撤回后保留公开记录的比例、恶意撤回投诉数；按提案历史记录统计。',
        scope: '提案人与参与讨论者；替代选项：不设撤回 / 保留记录的标记撤回。',
        rollback: '如出现利用撤回逃避讨论记录，立即取消撤回入口。',
        trialDays: 30
      }
    ],
    comments: {
      p1: [
        { author: '林间', text: '支持方案 A，但纠错理由建议必填至少 20 字，避免一句话乱标。', daysAgo: 3 },
        { author: '阿禾', text: '同意，另外可以给被纠错方一次公开回应的机会。', daysAgo: 2 }
      ],
      p2: [
        { author: '石头', text: '复盘模板化是对的，不然维护者真的没时间写长文。', daysAgo: 5 }
      ],
      p3: [
        { author: '林间', text: '提醒一下：这类议题只能收集意见，不能靠投票改参数。', daysAgo: 3 },
        { author: '石头', text: '同意，页面已经写清楚了，我只是想先听听大家怎么想。', daysAgo: 2 }
      ],
      p4: [
        { author: '阿禾', text: '倾向方案 B，匿名讨论可以，提案还是署名吧，方便跟进。', daysAgo: 1 }
      ],
      p5: [],
      p6: [
        { author: '小满', text: '已经执行了，首页现在只展示勾选了承诺的体验。', daysAgo: 9 }
      ],
      p7: []
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
