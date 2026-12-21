/* 共盈议事 · 提案 / 讨论 / 表决 原型（零依赖，数据仅存本机 localStorage）
 * 规则口径见 docs/community/共建者公约与提案决策规则.md
 * 说明：正式身份系统建立前，线上表决仅为社区试运行记录，不构成法定表决。
 */
(function () {
  'use strict';

  var cfg = window.CG_APP_CONFIG;
  var kit = window.CGAppKit;
  var store = kit.createStore(cfg.storagePrefix);
  var seed = window.CG_COUNCIL_SEED;

  var DAY = 86400000;

  var CATS = {
    product: { label: '产品方向', desc: '公开提案与讨论；通过后由维护者确认可行性并纳入路线图。' },
    rule: { label: '社区规则', desc: '公开提案与表决，一人一票；须有效票 2/3 赞成且赞成不少于 7 票。' },
    tech: { label: '技术实现', desc: '可逆技术选择，由维护者评审决定，不进入表决。' },
    params: { label: '分配参数', desc: '仅意见征集：分配参数须先出公平性报告，由正式组织依章程决定，投票不产生决议。' }
  };

  var STATUS = {
    discuss: { label: '讨论中', cls: 'discuss' },
    vote: { label: '表决中', cls: 'vote' },
    passed: { label: '已通过', cls: 'passed' },
    not_passed: { label: '未通过', cls: 'rejected' },
    opinion: { label: '仅意见征集', cls: 'opinion' }
  };

  var ui = { page: 'home', id: null, filter: 'all' };
  var state = null;

  /* ---------- 状态 ---------- */

  function buildInitial() {
    var now = Date.now();
    var proposals = seed.proposals.map(function (p) {
      var copy = {
        id: p.id,
        title: p.title,
        category: p.category,
        author: p.author,
        phase: p.phase,
        outcome: p.outcome,
        votes: { 'for': p.votes['for'], against: p.votes.against, abstain: p.votes.abstain },
        problem: p.problem,
        solution: p.solution,
        risk: p.risk,
        review: p.review,
        createdAt: now - p.createdAtDaysAgo * DAY,
        deadline: now + p.deadlineDaysFromNow * DAY
      };
      return copy;
    });
    var comments = {};
    Object.keys(seed.comments).forEach(function (id) {
      comments[id] = seed.comments[id].map(function (c) {
        return { author: c.author, text: c.text, at: now - c.daysAgo * DAY };
      });
    });
    return {
      nickname: '共建者-0421',
      score: 0,
      proposals: proposals,
      comments: comments,
      myVotes: {},
      contrib: [],
      activeParticipants: seed.activeParticipants
    };
  }

  function load() {
    var saved = store.read('state', null);
    if (saved && Array.isArray(saved.proposals)) return saved;
    var init = buildInitial();
    store.write('state', init);
    return init;
  }

  function save() { store.write('state', state); }

  function addContrib(text, delta) {
    state.score += delta;
    state.contrib.unshift({ text: text, delta: delta, at: Date.now() });
    if (state.contrib.length > 60) state.contrib.length = 60;
  }

  function findProposal(id) {
    for (var i = 0; i < state.proposals.length; i++) {
      if (state.proposals[i].id === id) return state.proposals[i];
    }
    return null;
  }

  /* ---------- 规则计算（确定性，口径同公约 §4.3） ---------- */

  function tally(p) {
    var v = p.votes;
    var valid = v['for'] + v.against;
    var total = valid + v.abstain;
    var isRule = p.category === 'rule';
    var ratioNeeded = isRule ? 2 / 3 : 0.5;
    var minFor = isRule ? 7 : 5;
    var minVoters = Math.ceil(state.activeParticipants * 0.2);
    var ratio = valid > 0 ? v['for'] / valid : 0;
    var ratioOk = valid > 0 && ratio >= ratioNeeded;
    var votersOk = total >= minVoters;
    var forOk = v['for'] >= minFor;
    var met = ratioOk && votersOk && forOk;
    return {
      valid: valid, total: total, ratio: ratio,
      ratioNeeded: ratioNeeded, minFor: minFor, minVoters: minVoters,
      ratioOk: ratioOk, votersOk: votersOk, forOk: forOk, met: met
    };
  }

  function statusOf(p) {
    if (p.phase !== 'closed') return p.phase;
    return p.outcome || 'opinion';
  }

  function daysLeft(p) {
    return Math.ceil((p.deadline - Date.now()) / DAY);
  }

  function deadlineText(p) {
    if (p.phase === 'closed') return '已截止';
    var d = daysLeft(p);
    if (d <= 0) return '今天截止';
    return '剩余 ' + d + ' 天';
  }

  /* ---------- 渲染工具 ---------- */

  function esc(s) { return kit.esc(s); }

  function statusPill(p) {
    var st = statusOf(p);
    var meta = STATUS[st] || STATUS.discuss;
    return '<span class="pill pill-' + meta.cls + '">' + esc(meta.label) + '</span>';
  }

  function voteBar(p) {
    var t = tally(p);
    var max = Math.max(t.total, 1);
    var wf = Math.round(p.votes['for'] / max * 100);
    var wa = Math.round(p.votes.against / max * 100);
    return '<div class="bar"><i class="bar-for" style="width:' + wf + '%"></i><i class="bar-against" style="width:' + wa + '%"></i></div>' +
      '<div class="bar-legend"><span>赞成 ' + p.votes['for'] + '</span><span>反对 ' + p.votes.against + '</span><span>弃权 ' + p.votes.abstain + '</span></div>';
  }

  function topbar() {
    return '<header class="topbar">' +
      '<div class="brand"><span class="brand-mark">议</span>' + esc(cfg.name) + '</div>' +
      '<span class="proto-badge">原型 · 试运行记录</span>' +
      '</header>';
  }

  function nav() {
    var items = [
      { key: 'home', label: '提案', icon: '☰' },
      { key: 'create', label: '发起', icon: '＋' },
      { key: 'me', label: '我的', icon: '◉' },
      { key: 'rules', label: '规则', icon: '§' }
    ];
    return '<nav class="bottom-nav">' + items.map(function (it) {
      var active = (ui.page === it.key || (ui.page === 'detail' && it.key === 'home')) ? ' active' : '';
      return '<button class="nav-item' + active + '" data-action="nav" data-page="' + it.key + '">' +
        '<span class="nav-icon">' + it.icon + '</span><span>' + it.label + '</span></button>';
    }).join('') + '</nav>';
  }

  function render() {
    var root = document.getElementById('app');
    var body = '';
    if (ui.page === 'home') body = renderHome();
    else if (ui.page === 'detail') body = renderDetail();
    else if (ui.page === 'create') body = renderCreate();
    else if (ui.page === 'me') body = renderMe();
    else body = renderRules();
    root.innerHTML = topbar() + body + nav() + kit.complianceFooter(cfg.compliance);
  }

  /* ---------- 首页 ---------- */

  function renderHome() {
    var ps = state.proposals;
    var discussing = ps.filter(function (p) { return p.phase === 'discuss'; }).length;
    var voting = ps.filter(function (p) { return p.phase === 'vote'; }).length;
    var decided = ps.filter(function (p) { return p.phase === 'closed' && p.outcome === 'passed'; }).length;

    var list = ps.slice().sort(function (a, b) {
      var order = { vote: 0, discuss: 1, closed: 2 };
      if (order[a.phase] !== order[b.phase]) return order[a.phase] - order[b.phase];
      return b.createdAt - a.createdAt;
    });
    if (ui.filter !== 'all') {
      list = list.filter(function (p) { return p.category === ui.filter; });
    }

    var chips = '<div class="chips">' +
      chip('all', '全部') +
      Object.keys(CATS).map(function (k) { return chip(k, CATS[k].label); }).join('') +
      '</div>';

    var cards = list.map(function (p) {
      var st = statusOf(p);
      var isVotable = p.phase === 'vote';
      return '<article class="card proposal-card" data-action="open" data-id="' + p.id + '">' +
        '<div class="card-top">' + statusPill(p) +
        '<span class="cat-tag">' + esc(CATS[p.category].label) + '</span>' +
        '<span class="deadline">' + esc(deadlineText(p)) + '</span></div>' +
        '<h3>' + esc(p.title) + '</h3>' +
        '<p class="byline">' + esc(p.author) + ' · ' + esc(kit.fmtDate(p.createdAt)) +
        ' · 讨论 ' + ((state.comments[p.id] || []).length) + ' 条</p>' +
        (isVotable || p.phase === 'closed' ? voteBar(p) : '') +
        '</article>';
    }).join('');

    return '<main class="page">' +
      '<section class="hero">' +
        '<div class="hero-kicker">共盈议事 · 信息生态</div>' +
        '<h1>规则由参与者共同讨论</h1>' +
        '<p>公开提案、公开讨论、公开结果。贡献多少不增加表决票数——社区基本表决一人一票。</p>' +
        '<div class="hero-stats">' +
          '<div><b>' + discussing + '</b><span>讨论中</span></div>' +
          '<div><b>' + voting + '</b><span>表决中</span></div>' +
          '<div><b>' + decided + '</b><span>已通过</span></div>' +
          '<div><b>' + state.activeParticipants + '</b><span>近 30 日实质参与</span></div>' +
        '</div>' +
      '</section>' +
      '<div class="notice">试运行说明：正式身份系统建立前，线上表决仅作社区意见与试运行记录，不作为法定组织表决或重大经济决策的唯一依据。</div>' +
      chips +
      '<div class="list">' + (cards || '<p class="empty">这个类别下还没有提案。</p>') + '</div>' +
      '</main>';
  }

  function chip(key, label) {
    var active = ui.filter === key ? ' active' : '';
    return '<button class="chip' + active + '" data-action="filter" data-filter="' + key + '">' + esc(label) + '</button>';
  }

  /* ---------- 提案详情 ---------- */

  function renderDetail() {
    var p = findProposal(ui.id);
    if (!p) return '<main class="page"><p class="empty">提案不存在。</p></main>';
    var st = statusOf(p);
    var cat = CATS[p.category];
    var comments = state.comments[p.id] || [];
    var myVote = state.myVotes[p.id] || null;

    var outcomeBanner = '';
    if (p.phase === 'closed') {
      var meta = STATUS[st];
      var msg = '';
      if (st === 'passed') msg = '按试运行规则达到门槛，记为社区试运行通过；后续由维护者转为可追踪任务并公开复盘。';
      else if (st === 'not_passed') msg = '参与人数达到门槛，但未获得足够赞成票，本次未通过；提案人可修订后重新提交。';
      else msg = '未达到参与或赞成门槛，仅记录意见，不宣称通过。';
      outcomeBanner = '<div class="outcome outcome-' + meta.cls + '"><strong>' + esc(meta.label) + '</strong><p>' + esc(msg) + '</p></div>';
    }

    var votePanel = renderVotePanel(p, myVote);

    var commentHtml = comments.map(function (c) {
      return '<div class="comment"><div class="comment-head"><b>' + esc(c.author) + '</b><span>' + esc(kit.fmtDate(c.at)) + '</span></div>' +
        '<p>' + esc(c.text) + '</p></div>';
    }).join('') || '<p class="empty">还没有讨论，来说第一句。</p>';

    return '<main class="page detail">' +
      '<button class="back-btn" data-action="nav" data-page="home">← 返回提案列表</button>' +
      '<div class="card detail-card">' +
        '<div class="card-top">' + statusPill(p) + '<span class="cat-tag">' + esc(cat.label) + '</span>' +
        '<span class="deadline">' + esc(deadlineText(p)) + '</span></div>' +
        '<h1>' + esc(p.title) + '</h1>' +
        '<p class="byline">提案人 ' + esc(p.author) + ' · ' + esc(kit.fmtDate(p.createdAt)) + '</p>' +
        '<p class="cat-desc">' + esc(cat.desc) + '</p>' +
        section('要解决的问题', p.problem) +
        section('目标与方案', p.solution) +
        section('影响、风险与对策', p.risk) +
        section('如何判断效果、何时复盘', p.review) +
      '</div>' +
      outcomeBanner +
      votePanel +
      '<section class="card block">' +
        '<h2 class="block-title">讨论（' + comments.length + '）</h2>' +
        '<div class="comments">' + commentHtml + '</div>' +
        '<div class="comment-form">' +
          '<textarea id="comment-input" rows="2" maxlength="240" placeholder="说说你的理由：支持、反对，或者一个被忽略的风险"></textarea>' +
          '<button class="btn btn-primary btn-sm" data-action="comment" data-id="' + p.id + '">发表讨论（贡献 +1 预演）</button>' +
        '</div>' +
      '</section>' +
      '</main>';
  }

  function section(title, text) {
    return '<div class="field"><h4>' + esc(title) + '</h4><p>' + esc(text) + '</p></div>';
  }

  function renderVotePanel(p, myVote) {
    if (p.category === 'tech') {
      return '<section class="card block"><h2 class="block-title">评审方式</h2>' +
        '<p class="muted">属可逆技术选择，由维护者评审决定，不进入社区表决。你可以在下方讨论区提出技术意见。</p></section>';
    }
    if (p.category === 'params') {
      var t0 = tally(p);
      return '<section class="card block"><h2 class="block-title">意见征集（非决议）</h2>' +
        '<p class="muted">分配参数不能靠投票决定：须先出公平性报告，经公开讨论并由正式组织依章程决定。这里的表态只作为意见汇总。</p>' +
        (p.phase === 'closed' ? '' : voteButtons(p, myVote)) +
        (p.phase === 'discuss' ? '' : progressRows(p, t0)) +
        (p.phase === 'vote' ? '<button class="btn btn-ghost btn-sm" data-action="close" data-id="' + p.id + '">演示：模拟截止并汇总意见</button>' : '') +
        '</section>';
    }
    if (p.phase === 'discuss') {
      return '<section class="card block"><h2 class="block-title">讨论阶段</h2>' +
        '<p class="muted">普通提案至少公开讨论 7 个自然日，涉及社区规则至少 14 天。讨论结束后由维护者确认是否进入表决。</p>' +
        '<button class="btn btn-ghost btn-sm" data-action="start-vote" data-id="' + p.id + '">演示：模拟维护者初审通过 → 进入表决</button>' +
        '</section>';
    }
    var t = tally(p);
    var html = '<section class="card block"><h2 class="block-title">' + (p.phase === 'vote' ? '表决中' : '表决结果') + '</h2>' +
      '<p class="muted">' + (p.category === 'rule' ? '社区规则：有效票 2/3 赞成，且赞成不少于 7 票。' : '普通决议：有效票简单多数，且赞成不少于 5 票。') +
      ' 参与人数须不少于近 30 日实质参与者的 20%（当前 ' + t.minVoters + ' 人）。一人一票，可改票，弃权不计入赞成或反对。</p>';
    if (p.phase === 'vote') {
      html += voteButtons(p, myVote) + progressRows(p, t) +
        '<button class="btn btn-ghost btn-sm" data-action="close" data-id="' + p.id + '">演示：模拟截止计票</button>';
    } else {
      html += voteBar(p) + progressRows(p, t);
    }
    return html + '</section>';
  }

  function voteButtons(p, myVote) {
    var opts = [
      { key: 'for', label: '赞成' },
      { key: 'against', label: '反对' },
      { key: 'abstain', label: '弃权' }
    ];
    return '<div class="vote-row">' + opts.map(function (o) {
      var on = myVote === o.key ? ' on on-' + o.key : '';
      return '<button class="vote-btn' + on + '" data-action="vote" data-id="' + p.id + '" data-vote="' + o.key + '">' +
        o.label + (myVote === o.key ? ' ✓' : '') + '</button>';
    }).join('') + '</div>';
  }

  function progressRows(p, t) {
    var ratioPct = Math.round(t.ratio * 100);
    var needPct = Math.round(t.ratioNeeded * 100);
    return '<div class="progress">' +
      row('赞成票', p.votes['for'] + ' / 至少 ' + t.minFor, t.forOk) +
      row('参与人数', t.total + ' / 至少 ' + t.minVoters, t.votersOk) +
      row('赞成率（有效票）', ratioPct + '% / 需要 ' + needPct + '%', t.ratioOk) +
      '</div>';
  }

  function row(label, value, ok) {
    return '<div class="prog-row"><span>' + esc(label) + '</span><b class="' + (ok ? 'ok' : '') + '">' +
      esc(value) + ' ' + (ok ? '✓' : '') + '</b></div>';
  }

  /* ---------- 发起提案 ---------- */

  function renderCreate() {
    var opts = Object.keys(CATS).map(function (k) {
      return '<option value="' + k + '">' + esc(CATS[k].label) + ' — ' + esc(CATS[k].desc) + '</option>';
    }).join('');
    return '<main class="page">' +
      '<div class="page-head"><h1>发起提案</h1><p>提案应包含：问题与现状、目标与方案、影响与风险、如何复盘。发起后进入讨论阶段（贡献 +3 预演）。</p></div>' +
      '<form class="card form" id="proposal-form">' +
        '<label>标题<input id="f-title" maxlength="60" placeholder="一句话说清要解决什么" required></label>' +
        '<label>类别<select id="f-cat">' + opts + '</select></label>' +
        '<label>要解决的问题<textarea id="f-problem" rows="3" maxlength="400" placeholder="现状是什么、证据是什么" required></textarea></label>' +
        '<label>目标与至少一个可比较方案<textarea id="f-solution" rows="3" maxlength="400" placeholder="想达到什么、有哪几种做法" required></textarea></label>' +
        '<label>影响对象、风险与对策<textarea id="f-risk" rows="2" maxlength="300" placeholder="谁受影响、可能出什么问题、怎么兜底" required></textarea></label>' +
        '<label>如何判断效果、何时复盘<textarea id="f-review" rows="2" maxlength="300" placeholder="看哪几个数、多久复盘一次" required></textarea></label>' +
        '<button class="btn btn-primary" type="submit">提交提案</button>' +
        '<p class="muted small">提交即表示：提案不越过项目红线（不发币、不搞多级分销、不设资金池、不碰税务红线）；涉及分配参数、成员权利、真实资金的提案只作建议，须经合规评估。</p>' +
      '</form>' +
      '</main>';
  }

  /* ---------- 我的 ---------- */

  function renderMe() {
    var myIds = Object.keys(state.myVotes);
    var myVotesHtml = myIds.map(function (id) {
      var p = findProposal(id);
      if (!p) return '';
      var label = { 'for': '赞成', against: '反对', abstain: '弃权' }[state.myVotes[id]];
      return '<div class="mini-row" data-action="open" data-id="' + p.id + '"><span>' + esc(p.title) + '</span><em>' + esc(label) + '</em></div>';
    }).join('') || '<p class="empty">还没有参与过表决。</p>';

    var mine = state.proposals.filter(function (p) { return p.author === state.nickname; });
    var mineHtml = mine.map(function (p) {
      return '<div class="mini-row" data-action="open" data-id="' + p.id + '"><span>' + esc(p.title) + '</span><em>' + esc(STATUS[statusOf(p)].label) + '</em></div>';
    }).join('') || '<p class="empty">你还没有发起过提案。</p>';

    var contribHtml = state.contrib.map(function (c) {
      return '<div class="mini-row"><span>' + esc(c.text) + '</span><em>+' + c.delta + ' · ' + esc(kit.fmtDate(c.at)) + '</em></div>';
    }).join('') || '<p class="empty">参与提案、表决或讨论后会在这里留下记录。</p>';

    return '<main class="page">' +
      '<div class="page-head"><h1>我的</h1><p>贡献分是参与记录，不是金额、不可交易、不承诺收益。</p></div>' +
      '<section class="card block">' +
        '<div class="me-row"><div><span class="muted small">昵称</span><b>' + esc(state.nickname) + '</b></div>' +
        '<button class="btn btn-ghost btn-sm" data-action="edit-nick">修改</button></div>' +
        '<div class="score-row"><div><b>' + state.score + '</b><span>贡献分（预演，非金额）</span></div>' +
        '<div class="muted small">发起提案 +3 · 参与表决 +1 · 发表讨论 +1</div></div>' +
      '</section>' +
      '<section class="card block">' +
        '<h2 class="block-title">使用者即所有者（规划中）</h2>' +
        '<p class="muted small">平台由使用它的人共同拥有：每位实名使用者与参与共建者各获一份等额成员资格，不可转让、不可交易、不承诺收益；一人一票参与治理，贡献记录决定贡献分账资格（可能为零）。</p>' +
      '</section>' +
      '<section class="card block"><h2 class="block-title">我参与过的表决</h2>' + myVotesHtml + '</section>' +
      '<section class="card block"><h2 class="block-title">我发起的提案</h2>' + mineHtml + '</section>' +
      '<section class="card block"><h2 class="block-title">贡献记录</h2>' + contribHtml + '</section>' +
      '<button class="btn btn-danger-ghost" data-action="reset">重置演示数据</button>' +
      '</main>';
  }

  /* ---------- 规则 ---------- */

  function renderRules() {
    return '<main class="page">' +
      '<div class="page-head"><h1>议事规则</h1><p>口径来自《共建者公约与提案决策规则》（公开讨论稿），此处为便于阅读的摘要，冲突时以原文为准。</p></div>' +
      '<section class="card block"><h2 class="block-title">决策分层</h2>' +
        '<div class="rule-table">' +
          ruleRow('技术实现', '维护者评审决定；涉及架构或用户数据的重大影响先公开征求意见') +
          ruleRow('产品方向', '公开提案与讨论；通过后由维护者确认可行性并纳入路线图，不采纳须公开理由') +
          ruleRow('社区规则 / 维护者任免', '公开提案与表决，一人一票') +
          ruleRow('分配参数 / 成员权利 / 真实资金 / 税务', '社区只提建议；须先合规评估，由正式组织依章程决定') +
        '</div></section>' +
      '<section class="card block"><h2 class="block-title">表决门槛（试运行）</h2>' +
        '<ul class="rule-bullets">' +
          '<li>一人一票；贡献数量、贡献值不增加表决票数；</li>' +
          '<li>普通决议：有效票简单多数，赞成不少于 5 票，参与人数不少于近 30 日实质参与者的 20%；</li>' +
          '<li>公约修订、维护者任期或申诉规则：有效票 2/3 赞成，且赞成不少于 7 票；</li>' +
          '<li>不足门槛时只记录意见，不宣称通过；弃权不计入赞成或反对；</li>' +
          '<li>正式身份系统建立前，线上投票均为社区试运行记录，不作为法定表决依据。</li>' +
        '</ul></section>' +
      '<section class="card block"><h2 class="block-title">平台归谁：使用者即所有者</h2>' +
        '<ul class="rule-bullets">' +
          '<li>平台由使用它的人共同拥有，不是由少数出资者拥有；</li>' +
          '<li>每位实名使用者与参与共建者各获一份等额成员资格（规划中），一人一票，不按出资或贡献加权票数；</li>' +
          '<li>成员资格不可转让、不可交易、不承诺收益，不构成证券或出资凭证；</li>' +
          '<li>贡献记录决定贡献分账资格：来自当期真实收入、按贡献计算，可能为零。</li>' +
        '</ul></section>' +
      '<section class="card block"><h2 class="block-title">讨论秩序</h2>' +
        '<p class="muted">讨论问题和方案，不攻击个人、企业或群体；禁止刷票、刷贡献、冒名与泄露隐私；处置按提醒 → 限制 → 暂停 → 移除，可申诉。</p></section>' +
      '<section class="card block"><h2 class="block-title">本原型不做什么</h2>' +
        '<p class="muted">不涉及支付与资金、不做实名认证、不保存敏感个人信息、不产生任何法定表决效力；所有数据仅保存在本机浏览器。</p></section>' +
      '</main>';
  }

  function ruleRow(k, v) {
    return '<div class="rule-row"><b>' + esc(k) + '</b><span>' + esc(v) + '</span></div>';
  }

  /* ---------- 交互 ---------- */

  function handleAction(action, el) {
    var id = el.getAttribute('data-id');
    if (action === 'nav') {
      ui.page = el.getAttribute('data-page');
      ui.id = null;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'filter') {
      ui.filter = el.getAttribute('data-filter');
      render();
      return;
    }
    if (action === 'open') {
      ui.page = 'detail';
      ui.id = id;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'vote') {
      castVote(id, el.getAttribute('data-vote'));
      return;
    }
    if (action === 'close') {
      closeVote(id);
      return;
    }
    if (action === 'start-vote') {
      var p = findProposal(id);
      if (!p) return;
      p.phase = 'vote';
      p.deadline = Date.now() + 7 * DAY;
      save();
      kit.toast('已进入表决阶段（演示）');
      render();
      return;
    }
    if (action === 'comment') {
      var input = document.getElementById('comment-input');
      var text = input ? input.value.trim() : '';
      if (text.length < 2) { kit.toast('请至少写 2 个字'); return; }
      if (!state.comments[id]) state.comments[id] = [];
      state.comments[id].push({ author: state.nickname, text: text.slice(0, 240), at: Date.now() });
      addContrib('在提案下发表讨论', 1);
      save();
      kit.toast('已发表，贡献 +1（预演）');
      render();
      return;
    }
    if (action === 'edit-nick') {
      var name = window.prompt ? window.prompt('修改昵称（不要求真实姓名）', state.nickname) : null;
      if (name && name.trim()) {
        state.nickname = name.trim().slice(0, 16);
        save();
        render();
      }
      return;
    }
    if (action === 'reset') {
      if (window.confirm && !window.confirm('重置后本机所有提案、表决与贡献记录将恢复为演示数据，确定吗？')) return;
      state = buildInitial();
      save();
      ui.page = 'home';
      ui.id = null;
      ui.filter = 'all';
      kit.toast('已重置为演示数据');
      render();
    }
  }

  function castVote(id, vote) {
    var p = findProposal(id);
    if (!p || p.phase !== 'vote') return;
    var prev = state.myVotes[id];
    if (prev === vote) { kit.toast('你已经投过这一票'); return; }
    if (prev) p.votes[prev] -= 1;
    p.votes[vote] += 1;
    state.myVotes[id] = vote;
    addContrib('参与表决：' + p.title.slice(0, 14) + (p.title.length > 14 ? '…' : ''), 1);
    save();
    kit.toast('已记录：' + ({ 'for': '赞成', against: '反对', abstain: '弃权' }[vote]) + '（可改票，贡献 +1 预演）');
    render();
  }

  function closeVote(id) {
    var p = findProposal(id);
    if (!p || p.phase !== 'vote') return;
    p.phase = 'closed';
    if (p.category === 'params') {
      p.outcome = 'opinion';
    } else {
      var t = tally(p);
      if (!t.votersOk) p.outcome = 'opinion';
      else p.outcome = t.met ? 'passed' : 'not_passed';
    }
    save();
    kit.toast('已模拟截止并计票');
    render();
  }

  function handleSubmit(e) {
    var form = e.target;
    if (!form || form.id !== 'proposal-form') return;
    e.preventDefault();
    var title = document.getElementById('f-title').value.trim();
    var cat = document.getElementById('f-cat').value;
    var problem = document.getElementById('f-problem').value.trim();
    var solution = document.getElementById('f-solution').value.trim();
    var risk = document.getElementById('f-risk').value.trim();
    var review = document.getElementById('f-review').value.trim();
    if (!title || !problem || !solution || !risk || !review) {
      kit.toast('请把五栏都填写完整');
      return;
    }
    var now = Date.now();
    var p = {
      id: 'u' + now,
      title: title.slice(0, 60),
      category: cat,
      author: state.nickname,
      phase: 'discuss',
      outcome: null,
      votes: { 'for': 0, against: 0, abstain: 0 },
      problem: problem.slice(0, 400),
      solution: solution.slice(0, 400),
      risk: risk.slice(0, 300),
      review: review.slice(0, 300),
      createdAt: now,
      deadline: now + (cat === 'rule' ? 14 : 7) * DAY
    };
    state.proposals.unshift(p);
    state.comments[p.id] = [];
    addContrib('发起提案：' + p.title.slice(0, 14) + (p.title.length > 14 ? '…' : ''), 3);
    save();
    ui.page = 'detail';
    ui.id = p.id;
    kit.toast('提案已发起，进入讨论阶段（贡献 +3 预演）');
    render();
  }

  function init() {
    state = load();
    var root = document.getElementById('app');
    root.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!el) return;
      handleAction(el.getAttribute('data-action'), el);
    });
    document.addEventListener('submit', handleSubmit);
    render();
  }

  if (typeof document !== 'undefined') init();
})();
