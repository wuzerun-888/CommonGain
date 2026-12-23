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

  /* 治理决策精度（docs/architecture/治理决策精度设计.md）：
   * 投票定取舍，证据定事实，记分定发言权。类别决定轨道，轨道决定必填字段与表决口径。 */
  var KIND_BY_CAT = { product: 'mixed', rule: 'value', tech: 'fact', params: 'value' };
  var TRACKS = {
    fact: { label: '求真轨', note: '证据定事实', desc: '不按票数定对错：须给出可证伪指标与复算方式，由数据与复现检验。' },
    value: { label: '求同轨', note: '投票定取舍', desc: '没有唯一答案：受影响者一人一票决定要不要做；重大事项须超多数与冷静期。' },
    mixed: { label: '先求真再求同', note: '先算再投', desc: '先给出可证伪指标与测算，再投票选方向。' }
  };
  var OBJ_RATE = 0.05; // 实质性异议门槛：有效参与者 5%（至少 1 人）

  var STATUS = {
    discuss: { label: '讨论中', cls: 'discuss' },
    vote: { label: '表决中', cls: 'vote' },
    passed: { label: '已通过', cls: 'passed' },
    not_passed: { label: '未通过', cls: 'rejected' },
    opinion: { label: '仅意见征集', cls: 'opinion' },
    review: { label: '试点复核', cls: 'review' }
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
        deadline: now + p.deadlineDaysFromNow * DAY,
        kind: p.kind || KIND_BY_CAT[p.category] || 'value',
        metric: p.metric || '',
        scope: p.scope || '',
        rollback: p.rollback || '',
        trialDays: p.trialDays || 0,
        trialEndsAt: p.trialEndsAfterDays != null ? now + p.trialEndsAfterDays * DAY : null,
        sunset: !!p.sunset,
        minorityOpinions: (p.minorityOpinions || []).map(function (o) {
          return { id: o.id, author: o.author, text: o.text, at: now - (o.daysAgo || 0) * DAY, endorses: (o.endorses || []).slice() };
        }),
        responses: (p.responses || []).map(function (r) {
          return { opinionId: r.opinionId, responder: r.responder, text: r.text, at: now - (r.daysAgo || 0) * DAY };
        }),
        forecasts: (p.forecasts || []).map(function (f, i) {
          return { id: f.id || (p.id + '-f' + (i + 1)), actor: f.actor, claim: f.claim, at: now - (f.daysAgo || 0) * DAY };
        })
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

  function normalizeProposal(p) {
    if (!TRACKS[p.kind]) p.kind = KIND_BY_CAT[p.category] || 'value';
    if (!Array.isArray(p.minorityOpinions)) p.minorityOpinions = [];
    if (!Array.isArray(p.responses)) p.responses = [];
    if (!Array.isArray(p.forecasts)) p.forecasts = [];
    if (p.metric == null) p.metric = '';
    if (p.scope == null) p.scope = '';
    if (p.rollback == null) p.rollback = '';
    if (p.trialDays == null) p.trialDays = 0;
    if (p.trialEndsAt === undefined) p.trialEndsAt = null;
    if (p.sunset === undefined) p.sunset = false;
    return p;
  }

  function load() {
    var saved = store.read('state', null);
    if (saved && Array.isArray(saved.proposals)) {
      saved.proposals.forEach(normalizeProposal);
      return saved;
    }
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
    if (p.outcome === 'passed' && p.trialEndsAt && Date.now() >= p.trialEndsAt) return 'review';
    return p.outcome || 'opinion';
  }

  /* ---------- 治理分轨、异议门槛与试点（确定性口径） ---------- */

  function kindOf(p) {
    return p && TRACKS[p.kind] ? p.kind : (KIND_BY_CAT[p && p.category] || 'value');
  }

  function trackLabel(p) { return TRACKS[kindOf(p)].label; }

  function defaultTrialDays(cat) { return cat === 'rule' ? 60 : 30; }

  function needsMetric(p) { var k = kindOf(p); return k === 'fact' || k === 'mixed'; }

  function needsScope(p) { return kindOf(p) === 'value'; }

  function objectionThreshold() {
    return Math.max(1, Math.ceil((state.activeParticipants || 0) * OBJ_RATE));
  }

  function hasResponse(p, oid) {
    return (p.responses || []).some(function (r) { return r.opinionId === oid; });
  }

  function pendingObjections(p) {
    var th = objectionThreshold();
    return (p.minorityOpinions || []).filter(function (o) {
      return (o.endorses || []).length >= th && !hasResponse(p, o.id);
    });
  }

  function voteBlocked(p) {
    if (p.category === 'params' || p.category === 'tech') return false;
    return pendingObjections(p).length > 0;
  }

  function trialLeftDays(p) {
    return p.trialEndsAt ? Math.ceil((p.trialEndsAt - Date.now()) / DAY) : null;
  }

  function trialBadge(p) {
    if (!p.trialEndsAt) return '';
    var left = trialLeftDays(p);
    if (left <= 0) return '<span class="trial-tag trial-expired">试点已到期 · 待复核</span>';
    return '<span class="trial-tag">试点剩余 ' + left + ' 天</span>';
  }

  function pilotHtml(p) {
    if (p.phase === 'closed' && p.outcome === 'passed' && p.trialEndsAt) {
      var left = trialLeftDays(p);
      var head = left > 0
        ? '试点中：至 ' + kit.fmtDate(p.trialEndsAt) + '，剩余 ' + left + ' 天；到期自动失效，延续须重新确认。'
        : '试点已于 ' + kit.fmtDate(p.trialEndsAt) + ' 到期，自动转入复核；继续须重新确认，不达标即回滚。';
      return '<div class="field pilot-field' + (left > 0 ? '' : ' pilot-expired') + '"><h4>试点与日落</h4><p>' + esc(head) + '</p></div>';
    }
    if (p.trialDays) {
      return '<div class="field"><h4>试点与日落</h4><p>通过后先试点 ' + p.trialDays + ' 天（到期自动失效，延续须重新确认）。</p></div>';
    }
    return '';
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
  function val(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }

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
      var isVotable = p.phase === 'vote';
      var kind = kindOf(p);
      return '<article class="card proposal-card" data-action="open" data-id="' + p.id + '">' +
        '<div class="card-top">' + statusPill(p) +
        '<span class="cat-tag">' + esc(CATS[p.category].label) + '</span>' +
        '<span class="deadline">' + esc(deadlineText(p)) + '</span></div>' +
        '<div class="tag-row"><span class="track-tag track-' + kind + '">' + esc(TRACKS[kind].label) + '</span>' +
          (voteBlocked(p) ? '<span class="warn-tag">异议待回应</span>' : '') + trialBadge(p) + '</div>' +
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
      else if (st === 'review') msg = '试点到期，自动转入复核；继续须重新确认，不达标则回滚。';
      else msg = '未达到参与或赞成门槛，仅记录意见，不宣称通过。';
      outcomeBanner = '<div class="outcome outcome-' + meta.cls + '"><strong>' + esc(meta.label) + '</strong><p>' + esc(msg) + '</p></div>';
    }

    var votePanel = renderVotePanel(p, myVote);

    var commentHtml = comments.map(function (c) {
      return '<div class="comment"><div class="comment-head"><b>' + esc(c.author) + '</b><span>' + esc(kit.fmtDate(c.at)) + '</span></div>' +
        '<p>' + esc(c.text) + '</p></div>';
    }).join('') || '<p class="empty">还没有讨论，来说第一句。</p>';

    var kind = kindOf(p);
    return '<main class="page detail">' +
      '<button class="back-btn" data-action="nav" data-page="home">← 返回提案列表</button>' +
      '<div class="card detail-card">' +
        '<div class="card-top">' + statusPill(p) + '<span class="cat-tag">' + esc(cat.label) + '</span>' +
        '<span class="deadline">' + esc(deadlineText(p)) + '</span></div>' +
        '<div class="tag-row"><span class="track-tag track-' + kind + '">' + esc(TRACKS[kind].label) + '</span>' +
          '<span class="track-note">' + esc(TRACKS[kind].note) + '</span>' + trialBadge(p) + '</div>' +
        '<h1>' + esc(p.title) + '</h1>' +
        '<p class="byline">提案人 ' + esc(p.author) + ' · ' + esc(kit.fmtDate(p.createdAt)) + '</p>' +
        '<p class="cat-desc">' + esc(TRACKS[kind].desc) + '</p>' +
        section('要解决的问题', p.problem) +
        section('目标与方案', p.solution) +
        section('影响、风险与对策', p.risk) +
        section('如何判断效果、何时复盘', p.review) +
        fieldBox('可证伪指标与复算方式' + (needsMetric(p) ? '（本轨道必填）' : ''), p.metric, needsMetric(p) ? '未填写：只能作为讨论，不进入表决。' : '未填写（可选）。') +
        (needsScope(p) || p.scope ? fieldBox('受影响范围与替代选项' + (needsScope(p) ? '（本轨道必填）' : ''), p.scope, '未填写：求同轨须说明谁受影响、有哪些替代选项。') : '') +
        fieldBox('回滚触发条件', p.rollback, '未填写：默认按「复核不达标即回滚并重新公开讨论」。') +
        pilotHtml(p) +
      '</div>' +
      outcomeBanner +
      votePanel +
      renderObjections(p) +
      renderForecasts(p) +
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

  function fieldBox(title, text, emptyHint) {
    return '<div class="field"><h4>' + esc(title) + '</h4><p' + (text ? '' : ' class="muted"') + '>' + esc(text || emptyHint) + '</p></div>';
  }

  function renderObjections(p) {
    var th = objectionThreshold();
    var list = (p.minorityOpinions || []).map(function (o) {
      var endorses = o.endorses || [];
      var met = endorses.length >= th;
      var answered = hasResponse(p, o.id);
      var mine = endorses.indexOf(state.nickname) >= 0;
      var resps = (p.responses || []).filter(function (r) { return r.opinionId === o.id; });
      var respHtml = resps.map(function (r) {
        return '<div class="objection-resp"><b>提案人回应 · ' + esc(r.responder) + '</b><p>' + esc(r.text) + '</p><span>' + esc(kit.fmtDate(r.at)) + '</span></div>';
      }).join('');
      var stateTag = answered ? '<em class="obj-state done">已回应</em>' : (met ? '<em class="obj-state pending">已达标 · 待回应</em>' : '<em class="obj-state">未达门槛</em>');
      var endorseBtn = (!answered && !mine)
        ? '<button class="btn btn-ghost btn-xs" data-action="endorse-objection" data-id="' + p.id + '" data-oid="' + o.id + '">附议</button>'
        : '';
      var respForm = (met && !answered && p.phase !== 'closed')
        ? '<div class="objection-resp-form"><textarea id="resp-' + o.id + '" rows="2" maxlength="200" placeholder="逐条回应：接受哪部分、为什么不接受、依据是什么"></textarea>' +
          '<button class="btn btn-primary btn-xs" data-action="respond-objection" data-id="' + p.id + '" data-oid="' + o.id + '">提案人回应（贡献 +1 预演）</button></div>'
        : '';
      return '<div class="objection-row' + (met && !answered ? ' is-pending' : '') + '">' +
        '<div class="objection-head"><b>' + esc(o.author) + '</b>' + stateTag +
          '<span class="obj-endorse">附议 ' + endorses.length + ' / 门槛 ' + th + '</span>' + endorseBtn + '</div>' +
        '<p>' + esc(o.text) + '</p>' + respHtml + respForm + '</div>';
    }).join('') || '<p class="empty">还没有人提出异议。少数派意见与回应会一并留档，不因表决结果删除。</p>';

    var form = p.phase === 'closed'
      ? '<p class="muted small">提案已截止，异议与回应继续留档可查。</p>'
      : '<div class="comment-form">' +
        '<textarea id="objection-input" rows="2" maxlength="200" placeholder="提出实质性异议：具体理由与依据（达到门槛且未回应前，不得表决）"></textarea>' +
        '<button class="btn btn-ghost btn-sm" data-action="add-objection" data-id="' + p.id + '">提出异议（贡献 +1 预演）</button></div>';

    return '<section class="card block"><h2 class="block-title">少数派意见与回应（' + (p.minorityOpinions || []).length + '）</h2>' +
      '<p class="muted small">实质性异议门槛：有效参与者 5%（当前 ' + state.activeParticipants + ' 人 → 至少 ' + th + ' 人附议）。达到门槛的异议，提案人须逐条回应；未回应前不得进入或继续表决。异议不因结果被删除，也不因提出异议被处罚。</p>' +
      '<div class="objection-list">' + list + '</div>' + form + '</section>';
  }

  function renderForecasts(p) {
    var list = (p.forecasts || []).map(function (f) {
      return '<li><b>' + esc(f.actor) + '</b><span>' + esc(f.claim) + '</span><em>' + esc(kit.fmtDate(f.at)) + '</em></li>';
    }).join('') || '<li class="muted">还没有人事前登记判断。</li>';
    var form = p.phase === 'closed' ? '' :
      '<div class="comment-form">' +
        '<textarea id="forecast-input" rows="2" maxlength="120" placeholder="事前写下可证伪的判断，例如：试点 30 天内 X 指标低于 Y"></textarea>' +
        '<button class="btn btn-ghost btn-sm" data-action="add-forecast" data-id="' + p.id + '">登记判断（贡献 +1 预演）</button></div>';
    return '<section class="card block"><h2 class="block-title">事前判断登记（记分定发言权，不加票）</h2>' +
      '<p class="muted small">到期按公开指标校准，命中率与校准度只兑换「被咨询、优先发言、复核候选」的机会，绝不增加表决票；不参与记分也不影响分账资格。</p>' +
      '<ul class="forecast-list">' + list + '</ul>' + form + '</section>';
  }

  function blockNotice(p) {
    if (!voteBlocked(p)) return '';
    return '<div class="objection-block">存在 ' + pendingObjections(p).length + ' 项未回应的门槛异议，提案人须先逐条回应，才能' +
      (p.phase === 'vote' ? '继续表决' : '进入表决') + '。</div>';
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
    var blocked = voteBlocked(p);
    if (p.phase === 'discuss') {
      var ready = !needsMetric(p) || !!p.metric;
      var readyScope = !needsScope(p) || !!p.scope;
      return '<section class="card block"><h2 class="block-title">讨论阶段</h2>' +
        '<p class="muted">普通提案至少公开讨论 7 个自然日，涉及社区规则至少 14 天。讨论结束后由维护者确认是否进入表决。</p>' +
        blockNotice(p) +
        (!ready ? '<div class="objection-block">缺少可证伪指标与复算方式：只能继续讨论，不进入表决。</div>' : '') +
        (!readyScope ? '<div class="objection-block">缺少受影响范围与替代选项：须补充后再进入表决。</div>' : '') +
        '<button class="btn btn-ghost btn-sm" data-action="start-vote" data-id="' + p.id + '">演示：模拟维护者初审通过 → 进入表决</button>' +
        '</section>';
    }
    var t = tally(p);
    var html = '<section class="card block"><h2 class="block-title">' + (p.phase === 'vote' ? '表决中' : '表决结果') + '</h2>' +
      '<p class="muted">' + (p.category === 'rule' ? '社区规则：有效票 2/3 赞成，且赞成不少于 7 票。' : '普通决议：有效票简单多数，且赞成不少于 5 票。') +
      ' 参与人数须不少于近 30 日实质参与者的 20%（当前 ' + t.minVoters + ' 人）。一人一票，可改票，弃权不计入赞成或反对。</p>' +
      blockNotice(p);
    if (p.phase === 'vote') {
      html += voteButtons(p, myVote, blocked) + progressRows(p, t) +
        '<button class="btn btn-ghost btn-sm' + (blocked ? ' is-disabled' : '') + '"' + (blocked ? ' disabled' : '') + ' data-action="close" data-id="' + p.id + '">演示：模拟截止计票</button>';
    } else {
      html += voteBar(p) + progressRows(p, t);
    }
    return html + '</section>';
  }

  function voteButtons(p, myVote, disabled) {
    var opts = [
      { key: 'for', label: '赞成' },
      { key: 'against', label: '反对' },
      { key: 'abstain', label: '弃权' }
    ];
    return '<div class="vote-row">' + opts.map(function (o) {
      var on = myVote === o.key ? ' on on-' + o.key : '';
      return '<button class="vote-btn' + on + (disabled ? ' is-disabled' : '') + '"' + (disabled ? ' disabled' : '') +
        ' data-action="vote" data-id="' + p.id + '" data-vote="' + o.key + '">' +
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
      '<div class="page-head"><h1>发起提案</h1><p>提案应包含：问题与现状、目标与方案、影响与风险、如何复盘，以及本轨道必填的分轨字段。发起后进入讨论阶段（贡献 +3 预演）。</p></div>' +
      '<form class="card form" id="proposal-form">' +
        '<label>标题<input id="f-title" maxlength="60" placeholder="一句话说清要解决什么" required></label>' +
        '<label>类别（决定轨道）<select id="f-cat">' + opts + '</select></label>' +
        '<p class="muted small">轨道：产品方向 = 先求真再求同；社区规则 / 分配参数 = 求同轨（投票定取舍）；技术实现 = 求真轨（证据定事实）。</p>' +
        '<label>要解决的问题<textarea id="f-problem" rows="3" maxlength="400" placeholder="现状是什么、证据是什么" required></textarea></label>' +
        '<label>目标与至少一个可比较方案<textarea id="f-solution" rows="3" maxlength="400" placeholder="想达到什么、有哪几种做法" required></textarea></label>' +
        '<label>影响对象、风险与对策<textarea id="f-risk" rows="2" maxlength="300" placeholder="谁受影响、可能出什么问题、怎么兜底" required></textarea></label>' +
        '<label>如何判断效果、何时复盘<textarea id="f-review" rows="2" maxlength="300" placeholder="看哪几个数、多久复盘一次" required></textarea></label>' +
        '<label>可证伪指标与复算方式（事实类 / 混合类必填）<textarea id="f-metric" rows="2" maxlength="300" placeholder="例如：试点 30 天内 Y 指标低于 X，数据从哪来、怎么复算"></textarea></label>' +
        '<label>受影响范围与替代选项（价值类必填）<textarea id="f-scope" rows="2" maxlength="300" placeholder="谁会受影响、有哪些替代选项、是否触及权利底线"></textarea></label>' +
        '<label>试点天数（通过后到期自动失效；留空默认 30 天，规则类 60 天）<input id="f-trial" type="number" min="1" max="365" placeholder="30"></label>' +
        '<label>回滚触发条件<textarea id="f-rollback" rows="2" maxlength="200" placeholder="什么情况下自动回滚或转入复核"></textarea></label>' +
        '<button class="btn btn-primary" type="submit">提交提案</button>' +
        '<p class="muted small">提交即表示：提案不越过项目红线（不发币、不搞多级分销、不设资金池、不碰税务红线）；涉及分配参数、成员权利、真实资金的提案只作建议，须经合规评估。事实类 / 混合类缺可证伪指标只能讨论，不进入表决。</p>' +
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
      '<section class="card block"><h2 class="block-title">决策分轨：投票定取舍，证据定事实，记分定发言权</h2>' +
        '<div class="rule-table">' +
          ruleRow('求真轨（事实 / 技术）', '不按票数定对错：先给可证伪指标与复算方式，靠数据与复现检验；缺指标只能讨论，不进入表决') +
          ruleRow('求同轨（价值 / 分配 / 规则）', '一人一票决定要不要做；须写清受影响范围与替代选项；重大事项叠加超多数与冷静期') +
          ruleRow('先求真再求同（混合）', '先确定事实、代价与选项集，再投票选方向；不允许用投票宣称某个事实成立') +
          ruleRow('判断记分（不加票）', '事前登记判断、事后校准；分数只兑换被咨询、优先发言与复核候选，绝不增加表决票') +
        '</div></section>' +
      '<section class="card block"><h2 class="block-title">少数派意见与可逆试点</h2>' +
        '<ul class="rule-bullets">' +
          '<li>实质性异议门槛：有效参与者 5% 或 3 名实名成员附议；达到门槛的异议，提案人须逐条回应，未回应前不得进入或继续表决；</li>' +
          '<li>少数意见书随决议留档、公开可查，不因表决失败删除；善意异议即使事后被证明有误也不处罚；</li>' +
          '<li>通过的提案先进入试点期（默认 30 天、规则类 60 天），到期自动失效，延续须重新确认；</li>' +
          '<li>试点设回滚触发条件；到期未延续自动转入「试点复核」，不达标即回滚。一次判断错误的代价，被压到一个试点周期。</li>' +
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
      if (voteBlocked(p)) { kit.toast('存在未回应的门槛异议，须先逐条回应后才能进入表决'); return; }
      if (needsMetric(p) && !p.metric) { kit.toast('缺少可证伪指标与复算方式，只能继续讨论'); return; }
      if (needsScope(p) && !p.scope) { kit.toast('缺少受影响范围与替代选项，须补充后再进入表决'); return; }
      p.phase = 'vote';
      p.deadline = Date.now() + 7 * DAY;
      save();
      kit.toast('已进入表决阶段（演示）');
      render();
      return;
    }
    if (action === 'add-objection') { addObjection(id); return; }
    if (action === 'endorse-objection') { endorseObjection(id, el.getAttribute('data-oid')); return; }
    if (action === 'respond-objection') { respondObjection(id, el.getAttribute('data-oid')); return; }
    if (action === 'add-forecast') { addForecast(id); return; }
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
    if (voteBlocked(p)) { kit.toast('存在未回应的门槛异议，须先回应后才能继续表决'); return; }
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
    if (voteBlocked(p)) { kit.toast('存在未回应的门槛异议，须先回应后才能计票'); return; }
    p.phase = 'closed';
    if (p.category === 'params') {
      p.outcome = 'opinion';
    } else {
      var t = tally(p);
      if (!t.votersOk) p.outcome = 'opinion';
      else p.outcome = t.met ? 'passed' : 'not_passed';
      if (p.outcome === 'passed') startPilot(p);
    }
    save();
    kit.toast('已模拟截止并计票');
    render();
  }

  function startPilot(p) {
    var days = p.trialDays || defaultTrialDays(p.category);
    p.trialDays = days;
    p.trialEndsAt = Date.now() + days * DAY;
    p.sunset = true;
    if (!p.rollback) p.rollback = '复核不达标即回滚并重新公开讨论';
  }

  function addObjection(id) {
    var p = findProposal(id);
    if (!p || p.phase === 'closed') return;
    var text = val('objection-input');
    if (text.length < 6) { kit.toast('异议请至少写 6 个字，说清具体理由与依据'); return; }
    p.minorityOpinions.push({ id: p.id + '-o' + Date.now(), author: state.nickname, text: text.slice(0, 200), at: Date.now(), endorses: [state.nickname] });
    addContrib('提出实质性异议：' + p.title.slice(0, 12), 1);
    save();
    kit.toast('异议已记录（贡献 +1 预演）');
    render();
  }

  function endorseObjection(id, oid) {
    var p = findProposal(id);
    if (!p) return;
    var o = null;
    p.minorityOpinions.forEach(function (x) { if (x.id === oid) o = x; });
    if (!o) return;
    if (o.endorses.indexOf(state.nickname) >= 0) { kit.toast('你已经附议过了'); return; }
    if (hasResponse(p, oid)) { kit.toast('提案人已回应，无需再附议'); return; }
    o.endorses.push(state.nickname);
    addContrib('附议实质性异议', 1);
    save();
    kit.toast('已附议（' + o.endorses.length + ' / 门槛 ' + objectionThreshold() + '，贡献 +1 预演）');
    render();
  }

  function respondObjection(id, oid) {
    var p = findProposal(id);
    if (!p) return;
    if (hasResponse(p, oid)) { kit.toast('这条异议已经回应过了'); return; }
    var text = val('resp-' + oid);
    if (text.length < 2) { kit.toast('回应请至少写 2 个字：接受哪部分、为什么不接受、依据是什么'); return; }
    p.responses.push({ opinionId: oid, responder: state.nickname, text: text.slice(0, 200), at: Date.now() });
    addContrib('回应门槛异议', 1);
    save();
    kit.toast('已逐条回应异议（贡献 +1 预演）');
    render();
  }

  function addForecast(id) {
    var p = findProposal(id);
    if (!p || p.phase === 'closed') return;
    var text = val('forecast-input');
    if (text.length < 6) { kit.toast('判断请至少写 6 个字，写成可被证伪的形式'); return; }
    p.forecasts.push({ id: p.id + '-f' + Date.now(), actor: state.nickname, claim: text.slice(0, 120), at: Date.now() });
    addContrib('登记事前判断', 1);
    save();
    kit.toast('判断已登记：只用于事后校准，不加票（贡献 +1 预演）');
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
    var metric = (document.getElementById('f-metric') || {}).value || '';
    var scope = (document.getElementById('f-scope') || {}).value || '';
    var rollback = (document.getElementById('f-rollback') || {}).value || '';
    var trialRaw = (document.getElementById('f-trial') || {}).value || '';
    metric = String(metric).trim(); scope = String(scope).trim(); rollback = String(rollback).trim();
    trialRaw = String(trialRaw).trim();
    if (!title || !problem || !solution || !risk || !review) {
      kit.toast('请把五栏都填写完整');
      return;
    }
    var kind = KIND_BY_CAT[cat] || 'value';
    if ((kind === 'fact' || kind === 'mixed') && !metric) {
      kit.toast('求真轨 / 先求真再求同的提案须先填可证伪指标与复算方式，缺失只能讨论、不得发布');
      return;
    }
    if (kind === 'value' && !scope) {
      kit.toast('求同轨提案须填写受影响范围与替代选项');
      return;
    }
    var trialDays = defaultTrialDays(cat);
    if (trialRaw) {
      trialDays = parseInt(trialRaw, 10);
      if (isNaN(trialDays) || trialDays < 1 || trialDays > 365) { kit.toast('试点天数请填 1–365 之间的整数'); return; }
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
      kind: kind,
      metric: metric.slice(0, 300),
      scope: scope.slice(0, 300),
      rollback: rollback.slice(0, 200),
      trialDays: trialDays,
      trialEndsAt: null,
      sunset: false,
      minorityOpinions: [],
      responses: [],
      forecasts: [],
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
