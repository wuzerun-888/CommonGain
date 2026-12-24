/* 共盈 · 统一 APP 公开版（零依赖，数据仅存本机 localStorage）
 * v3.0：一个 APP = 电商生态 + 信息生态；四个场景原型（生活/沟通/议事/账本）作为模块聚合在此。
 * 一个账户累计贡献，一份等额成员资格（规划中）；所有金额为预演（税前），不承诺收益。
 */
(function () {
  'use strict';

  var cfg = window.CG_APP_CONFIG;
  var kit = window.CGAppKit;
  var CG = window.CommonGain;
  var media = window.CGMediaStore || null;
  var CloudClient = window.CGCloud || null;
  var store = kit.createStore(cfg.storagePrefix);

  var APP_SEED = window.CG_APP_SEED || {};
  var LIFE_SEED = APP_SEED.life || { categories: [], shops: [], experiences: [], quickTags: [] };
  var CHAT_SEED = APP_SEED.chat || { contacts: [], pending: [], suggested: [], chats: [], moments: [] };
  var COUNCIL_SEED = APP_SEED.council || { activeParticipants: 0, proposals: [], comments: {} };
  var LEDGER_SEED = APP_SEED.ledger || { defaultGross: 50000, members: [], contributions: [] };

  var MIN = 60000;
  var DAY = 86400000;
  var AVATAR_COLORS = ['#1f7a5c', '#3a6ea5', '#b8622f', '#7a5aa6', '#2f8a8a', '#a64d6b', '#5b7a2f'];
  var TAX_LABELS = {
    commission: '交易佣金', data: '数据授权', relation: '关系链', content: '内容变现',
    governance: '治理分账（争议税目）', time: '时间贡献', ops: '运营贡献', verification: '验证分账（争议税目）'
  };
  var CATS = {
    product: { label: '产品方向', desc: '公开提案与讨论；通过后由维护者确认可行性并纳入路线图。' },
    rule: { label: '社区规则', desc: '公开提案与表决，一人一票；须有效票 2/3 赞成且赞成不少于 7 票。' },
    tech: { label: '技术实现', desc: '可逆技术选择，由维护者评审决定，不进入表决。' },
    params: { label: '分配参数', desc: '仅意见征集：分配参数须先出公平性报告，由正式组织依章程决定，投票不产生决议。' }
  };
  var KIND_BY_CAT = { product: 'mixed', rule: 'value', tech: 'fact', params: 'value' };
  var TRACKS = {
    fact: { label: '求真轨', note: '证据定事实', desc: '不按票数定对错：须给出可证伪指标与复算方式，由数据与复现检验。' },
    value: { label: '求同轨', note: '投票定取舍', desc: '没有唯一答案：受影响者一人一票决定要不要做；重大事项须超多数与冷静期。' },
    mixed: { label: '先求真再求同', note: '先算再投', desc: '先给出可证伪指标与测算，再投票选方向。' }
  };
  var OBJ_RATE = 0.05;
  var STATUS = {
    discuss: { label: '讨论中', cls: 'discuss' },
    vote: { label: '表决中', cls: 'vote' },
    passed: { label: '已通过', cls: 'passed' },
    not_passed: { label: '未通过', cls: 'rejected' },
    opinion: { label: '仅意见征集', cls: 'opinion' },
    review: { label: '试点复核', cls: 'review' }
  };

  var RECALL_MS = 120000;
  var IMG_MAX = 1536 * 1024;
  var BACKUP_MAX = 6 * 1024 * 1024;
  var ALIAS = { azhen: '阿珍', afu: '阿福', xiaoyu: '小雨' };
  var IDENTITY_IDS = ['me', 'ahe', 'linjian', 'shitou'];
  var ui = { page: 'home', id: null, chatTab: 'chats', lifeFilter: '全部', lifeSort: 'latest', councilFilter: 'all', replyTo: null, panel: null };
  var state = null;
  var actor = null;
  var syncChannel = null;
  var lastQuotaWarn = 0;
  var cloud = { client: null, status: 'offline', user: null, member: null, baseUrl: '', token: '', deviceId: '', es: null, error: '' };

  function esc(s) { return kit.esc(s); }
  function val(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }

  /* ---------- 状态 ---------- */

  function defaultMarket() {
    return { merchants: [], products: [], orders: [], sold: [], myMerchant: null, myProducts: [], blocks: [], reports: [], payments: {}, paymentInfo: null, loaded: false };
  }

  function buildInitial() {
    var now = Date.now();
    var lifeExps = LIFE_SEED.experiences.map(function (e) {
      return {
        id: e.id, shopId: e.shopId, author: e.author, text: e.text,
        tags: (e.tags || []).slice(), verified: e.verified !== false,
        baseUseful: e.baseUseful || 0, ts: now - (e.hoursAgo || 0) * 3600000
      };
    });
    var chats = CHAT_SEED.chats.map(function (c) {
      return {
        id: c.id, type: c.type, peer: c.peer || null, name: c.name || null,
        members: (c.members || []).slice(), notice: c.notice || '',
        updatedAt: now - c.minutesAgo * MIN,
        messages: c.messages.map(function (m, i) {
          var total = c.messages.length;
          var readCount = total - (c.unread || 0);
          var readBy = [m.from];
          if (m.from === 'me') readBy.push('me');
          if (i < readCount) {
            if (m.from !== 'me') readBy.push('me');
            else if (c.type === 'direct' && c.peer) readBy.push(c.peer);
            else readBy = readBy.concat(c.members || []);
          }
          return { id: c.id + '-m' + i, from: m.from, text: m.text, at: now - m.minutesAgo * MIN, readBy: readBy, type: 'text' };
        })
      };
    });
    var moments = CHAT_SEED.moments.map(function (m) {
      return {
        id: m.id, author: m.author, text: m.text, at: now - m.minutesAgo * MIN,
        likes: m.likes.slice(),
        comments: m.comments.map(function (cm, i) {
          return { id: m.id + '-c' + i, author: cm.author, text: cm.text, at: now - cm.minutesAgo * MIN };
        })
      };
    });
    var proposals = COUNCIL_SEED.proposals.map(function (p) {
      return {
        id: p.id, title: p.title, category: p.category, author: p.author, phase: p.phase, outcome: p.outcome,
        votes: { 'for': p.votes['for'], against: p.votes.against, abstain: p.votes.abstain },
        problem: p.problem, solution: p.solution, risk: p.risk, review: p.review,
        createdAt: now - p.createdAtDaysAgo * DAY, deadline: now + p.deadlineDaysFromNow * DAY,
        kind: p.kind || KIND_BY_CAT[p.category] || 'value',
        metric: p.metric || '', scope: p.scope || '', rollback: p.rollback || '',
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
    });
    var comments = {};
    Object.keys(COUNCIL_SEED.comments).forEach(function (id) {
      comments[id] = COUNCIL_SEED.comments[id].map(function (c) {
        return { author: c.author, text: c.text, at: now - c.daysAgo * DAY };
      });
    });
    return {
      nickname: '共建者-0421',
      memberNo: 'CG-000421',
      joinedAt: now,
      score: 0,
      contrib: [],
      life: { experiences: lifeExps, useful: [] },
      chat: {
        names: {},
        contacts: CHAT_SEED.contacts.map(function (c) { return { id: c.id, name: c.name, note: c.note, tag: c.tag }; }),
        pending: CHAT_SEED.pending.map(function (p) { return { id: p.id, name: p.name, reason: p.reason }; }),
        suggested: CHAT_SEED.suggested.map(function (s) { return { id: s.id, name: s.name, note: s.note, tag: s.tag }; }),
        chats: chats, moments: moments
      },
      council: {
        proposals: proposals, comments: comments, myVotes: {},
        activeParticipants: COUNCIL_SEED.activeParticipants || 0
      },
      ledger: { gross: LEDGER_SEED.defaultGross || 50000, scenario: 'normal' },
      market: defaultMarket()
    };
  }

  function load() {
    var saved = store.read('state', null);
    if (saved && saved.life && saved.chat && saved.council && saved.ledger) {
      if (Array.isArray(saved.council.proposals)) saved.council.proposals.forEach(normalizeProposal);
      if (!saved.chat.names) saved.chat.names = {};
      if (!saved.market) saved.market = defaultMarket();
      else if (!saved.market.payments) saved.market.payments = {};
      votesByActor();
      return saved;
    }
    var init = buildInitial();
    store.write('state', init);
    return init;
  }

  function warnStorageFull() {
    var now = Date.now();
    if (now - lastQuotaWarn < 8000) return;
    lastQuotaWarn = now;
    kit.toast('本机存储空间不足，刚才的改动没有保存。请到「我的 → 导出备份」后清理或重置数据。');
  }

  function save() {
    var ok = store.write('state', state);
    if (!ok) warnStorageFull();
    try { if (syncChannel) syncChannel.postMessage({ t: 'state', at: Date.now() }); } catch (e) { /* 忽略 */ }
  }

  function onRemoteChange() {
    if (!state) return;
    var saved = store.read('state', null);
    if (!saved || !saved.chat) return;
    state = saved;
    var ae = typeof document !== 'undefined' ? document.activeElement : null;
    if (ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName || '')) return;
    render();
  }

  function initSync() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        syncChannel = new BroadcastChannel('cg_chat_sync_' + cfg.storagePrefix);
        syncChannel.onmessage = function () { onRemoteChange(); };
      } catch (e) { syncChannel = null; }
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', function (e) {
        if (!e || !e.key || e.key === store.keyOf('state')) onRemoteChange();
      });
    }
  }

  function addContrib(text, delta, mod) {
    state.score += delta;
    state.contrib.unshift({ text: text, delta: delta, mod: mod || 'app', at: Date.now() });
    if (state.contrib.length > 80) state.contrib.length = 80;
  }

  /* ---------- 生活模块数据 ---------- */

  function shopById(id) {
    for (var i = 0; i < LIFE_SEED.shops.length; i++) if (LIFE_SEED.shops[i].id === id) return LIFE_SEED.shops[i];
    return null;
  }
  function expById(id) {
    var list = state.life.experiences;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function usefulCount(e) {
    return (e.baseUseful || 0) + (state.life.useful.indexOf(e.id) >= 0 ? 1 : 0);
  }

  /* ---------- 沟通模块数据 ---------- */

  function findContact(id) {
    for (var i = 0; i < state.chat.contacts.length; i++) if (state.chat.contacts[i].id === id) return state.chat.contacts[i];
    return null;
  }
  function findChat(id) {
    for (var i = 0; i < state.chat.chats.length; i++) if (state.chat.chats[i].id === id) return state.chat.chats[i];
    return null;
  }
  function findMoment(id) {
    for (var i = 0; i < state.chat.moments.length; i++) if (state.chat.moments[i].id === id) return state.chat.moments[i];
    return null;
  }
  function readActor() {
    try {
      if (typeof sessionStorage !== 'undefined') {
        var v = sessionStorage.getItem(cfg.storagePrefix + 'actor');
        if (v) return v;
      }
    } catch (e) { /* 忽略 */ }
    return 'me';
  }
  function currentActor() {
    if (actor == null) actor = readActor();
    return actor;
  }
  function setActor(id) {
    actor = id;
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(cfg.storagePrefix + 'actor', id);
    } catch (e) { /* 忽略 */ }
  }
  function nameOf(id) {
    if (id === 'me') return state.nickname;
    if (state.chat.names && state.chat.names[id]) return state.chat.names[id];
    var c = findContact(id);
    if (c) return c.name;
    var i;
    for (i = 0; i < state.chat.suggested.length; i++) if (state.chat.suggested[i].id === id) return state.chat.suggested[i].name;
    for (i = 0; i < state.chat.pending.length; i++) if (state.chat.pending[i].id === id) return state.chat.pending[i].name;
    return ALIAS[id] || id;
  }
  function identities() {
    return IDENTITY_IDS.map(function (id) {
      if (id === 'me') return { id: 'me', name: state.nickname, note: '主身份 · 本机使用者' };
      var c = findContact(id);
      return { id: id, name: c ? c.name : (ALIAS[id] || id), note: c ? (c.note + ' · ' + c.tag) : '演示身份（虚构）' };
    });
  }
  function chatTitle(c) {
    if (c.type === 'group') return c.name;
    return nameOf(c.peer);
  }
  function inChat(c, id) {
    if (id === 'me') return true;
    if (c.type === 'direct') return c.peer === id;
    return c.members.indexOf(id) >= 0;
  }
  function visibleChats() {
    var a = currentActor();
    var online = isOnline();
    return state.chat.chats.filter(function (c) {
      if (online ? !c.cloud : c.cloud) return false;
      return inChat(c, a);
    });
  }
  function unreadFor(c, a) {
    var n = 0;
    if (c.cloud) {
      var cursor = (c.reads && c.reads[myUserId()]) || 0;
      c.messages.forEach(function (m) { if (m.from !== 'me' && (m.seq || 0) > cursor) n += 1; });
      return n;
    }
    c.messages.forEach(function (m) {
      if (m.from !== a && (!m.readBy || m.readBy.indexOf(a) < 0)) n += 1;
    });
    return n;
  }
  function unreadTotal() {
    var a = currentActor();
    return visibleChats().reduce(function (s, c) { return s + unreadFor(c, a); }, 0);
  }
  function snippet(m) {
    if (!m) return '';
    if (m.recalled) return '已撤回';
    if (m.type === 'image') return '[图片]';
    if (m.type === 'chain') return '[接龙] ' + m.title;
    if (m.type === 'poll') return '[投票] ' + m.question;
    return String(m.text || '').slice(0, 40);
  }
  function previewOf(c) {
    var m = c.messages.length ? c.messages[c.messages.length - 1] : null;
    if (!m) return '还没有消息';
    var a = currentActor();
    var who = m.from === a ? '我：' : (c.type === 'group' ? nameOf(m.from) + '：' : '');
    if (m.recalled) return who + '撤回了一条消息';
    return who + snippet(m);
  }
  function findMsgById(id) {
    for (var i = 0; i < state.chat.chats.length; i++) {
      var list = state.chat.chats[i].messages;
      for (var j = 0; j < list.length; j++) if (list[j].id === id) return { chat: state.chat.chats[i], msg: list[j] };
    }
    return null;
  }
  function findMsgIn(c, id) {
    for (var i = 0; i < c.messages.length; i++) if (c.messages[i].id === id) return c.messages[i];
    return null;
  }
  function markRead(c) {
    if (c.cloud) {
      var myId = myUserId();
      if (!c.reads) c.reads = {};
      if ((c.reads[myId] || 0) < (c.lastSeq || 0)) c.reads[myId] = c.lastSeq || 0;
      if (isOnline() && cloud.client) {
        cloud.client.markRead(c.id, c.lastSeq || 0).catch(function () { /* 离线时下次打开再同步 */ });
      }
      return;
    }
    var a = currentActor();
    c.messages.forEach(function (m) {
      if (!m.readBy) m.readBy = [];
      if (m.readBy.indexOf(m.from) < 0) m.readBy.push(m.from);
      if (m.from !== a && m.readBy.indexOf(a) < 0) m.readBy.push(a);
      if (m.from === a && m.readBy.indexOf(a) < 0) m.readBy.push(a);
    });
  }

  /* ---------- 议事模块数据 ---------- */

  function findProposal(id) {
    for (var i = 0; i < state.council.proposals.length; i++) if (state.council.proposals[i].id === id) return state.council.proposals[i];
    return null;
  }
  /* 表决按身份记账：state.council.myVotes = { actorId: { proposalId: 'for'|'against'|'abstain' } }
   （旧数据为平铺的 { proposalId: vote }，读取时自动迁移到 me 名下） */
  function votesByActor() {
    var mv = state.council.myVotes;
    if (!mv || typeof mv !== 'object') { state.council.myVotes = {}; return state.council.myVotes; }
    var keys = Object.keys(mv);
    var legacy = keys.some(function (k) { return typeof mv[k] === 'string'; });
    if (legacy) {
      var wrapped = { me: {} };
      keys.forEach(function (k) {
        if (typeof mv[k] === 'string') wrapped.me[k] = mv[k];
        else if (mv[k] && typeof mv[k] === 'object') wrapped[k] = mv[k];
      });
      state.council.myVotes = wrapped;
    }
    return state.council.myVotes;
  }
  function actorVotes(a) {
    var all = votesByActor();
    if (!all[a]) all[a] = {};
    return all[a];
  }
  function voteOf(p, a) {
    if (isOnline() && p && p.myVote !== undefined) return p.myVote || null;
    return actorVotes(a || currentActor())[p.id] || null;
  }

  function tally(p) {
    var v = p.votes;
    var valid = v['for'] + v.against;
    var total = valid + v.abstain;
    var isRule = p.category === 'rule';
    var ratioNeeded = isRule ? 2 / 3 : 0.5;
    var minFor = isRule ? 7 : 5;
    var minVoters = Math.ceil((state.council.activeParticipants || 0) * 0.2);
    var ratio = valid > 0 ? v['for'] / valid : 0;
    var ratioOk = valid > 0 && ratio >= ratioNeeded;
    var votersOk = total >= minVoters;
    var forOk = v['for'] >= minFor;
    return { valid: valid, total: total, ratio: ratio, ratioNeeded: ratioNeeded, minFor: minFor, minVoters: minVoters, ratioOk: ratioOk, votersOk: votersOk, forOk: forOk, met: ratioOk && votersOk && forOk };
  }
  function statusOf(p) {
    if (p.phase !== 'closed') return p.phase;
    if (p.outcome === 'passed' && p.trialEndsAt && Date.now() >= p.trialEndsAt) return 'review';
    return p.outcome || 'opinion';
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
  function kindOf(p) { return p && TRACKS[p.kind] ? p.kind : (KIND_BY_CAT[p && p.category] || 'value'); }
  function defaultTrialDays(cat) { return cat === 'rule' ? 60 : 30; }
  function needsMetric(p) { var k = kindOf(p); return k === 'fact' || k === 'mixed'; }
  function needsScope(p) { return kindOf(p) === 'value'; }
  function objectionThreshold() { return Math.max(1, Math.ceil((state.council.activeParticipants || 0) * OBJ_RATE)); }
  function hasResponse(p, oid) { return (p.responses || []).some(function (r) { return r.opinionId === oid; }); }
  function pendingObjections(p) {
    var th = objectionThreshold();
    return (p.minorityOpinions || []).filter(function (o) { return (o.endorses || []).length >= th && !hasResponse(p, o.id); });
  }
  function voteBlocked(p) {
    if (p.category === 'params' || p.category === 'tech') return false;
    return pendingObjections(p).length > 0;
  }
  function trialLeftDays(p) { return p.trialEndsAt ? Math.ceil((p.trialEndsAt - Date.now()) / DAY) : null; }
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
    if (p.trialDays) return '<div class="field"><h4>试点与日落</h4><p>通过后先试点 ' + p.trialDays + ' 天（到期自动失效，延续须重新确认）。</p></div>';
    return '';
  }
  function deadlineText(p) {
    if (p.phase === 'closed') return '已截止';
    var d = Math.ceil((p.deadline - Date.now()) / DAY);
    if (d <= 0) return '今天截止';
    return '剩余 ' + d + ' 天';
  }

  /* ---------- 账本模块计算（复用浏览器版算法库） ---------- */

  var memberMap = {};
  LEDGER_SEED.members.forEach(function (m) { memberMap[m.id] = m; });

  function buildContributions() {
    var now = Date.now();
    return LEDGER_SEED.contributions.map(function (c) {
      var value = c.value;
      if (state.ledger.scenario === 'super' && c.id === 'azhen') value = value * 10;
      var rec = { id: c.id, type: c.type, value: value, quality: 1, timestamp: now - c.daysAgo * DAY };
      if (c.verifiedBy) rec.verifiedBy = c.verifiedBy;
      return rec;
    });
  }
  function dominantType(memberId) {
    var best = null;
    LEDGER_SEED.contributions.forEach(function (c) {
      if (c.id !== memberId) return;
      if ((c.type === 'time' || c.type === 'ops') && !c.verifiedBy) return;
      var t = CG.CONTRIBUTION_TYPES[c.type];
      if (!t) return;
      var score = c.value * t.weight;
      if (!best || score > best.score) best = { type: c.type, score: score };
    });
    return best ? best.type : 'trade';
  }
  function computeLedger() {
    var contributions = buildContributions();
    var sim = CG.simulate({ monthlyRevenue: state.ledger.gross, merchantSaving: 0, contributions: contributions });
    var norm = CG.normalize(contributions);
    var scoreMap = norm.scores || {};
    var rows = sim.payouts.map(function (p) {
      var m = memberMap[p.id] || { name: p.id, role: '' };
      var dt = dominantType(p.id);
      return {
        id: p.id, name: m.name, role: m.role, score: scoreMap[p.id] || 0, weight: p.weight,
        guarantee: p.guarantee, merit: p.merit, amount: p.amount,
        withheld: p.withheldAmount || 0, net: p.netAmount != null ? p.netAmount : p.amount,
        capped: !!p.capped, taxLabel: TAX_LABELS[dt] || TAX_LABELS.commission
      };
    });
    var totalWithheld = rows.reduce(function (s, r) { return s + r.withheld; }, 0);
    var totalNet = rows.reduce(function (s, r) { return s + r.net; }, 0);
    return { sim: sim, rows: rows, totalWithheld: totalWithheld, totalNet: totalNet, fairness: sim.fairness || norm.report || {} };
  }

  /* ---------- 在线服务（P1）：设备 / 手机验证码登录、好友、会话缓存、SSE 实时同步 ----------
 * 在线时沟通模块走 services/im-gateway：本地 state.chat 只当缓存，本机演示会话被隐藏（退出在线后恢复）。
 * 未配置服务地址且非同源部署时，一切保持离线演示行为。 */

var CLOUD_KEY = 'cloud';
  var DEVICE_KEY = 'device';

  function cloudLoad() {
    var saved = store.read(CLOUD_KEY, null);
    if (saved && typeof saved === 'object') {
      cloud.baseUrl = String(saved.baseUrl || '');
      cloud.token = String(saved.token || '');
      cloud.user = saved.user || null;
      cloud.member = saved.member || null;
    }
    cloud.deviceId = store.read(DEVICE_KEY, '');
    if (!cloud.deviceId) {
      cloud.deviceId = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      store.write(DEVICE_KEY, cloud.deviceId);
    }
  }
  function cloudSave() {
    store.write(CLOUD_KEY, { baseUrl: cloud.baseUrl, token: cloud.token, user: cloud.user, member: cloud.member });
  }
  function isOnline() { return cloud.status === 'online' && !!cloud.token && !!cloud.user; }
  function myUserId() { return cloud.user ? cloud.user.userId : null; }
  /* 当前使用者在本机演示 / 在线服务里的身份键：在线时是服务端 userId，离线时是演示身份 id */
  function selfId() { return isOnline() ? (myUserId() || 'me') : currentActor(); }
  function newClientMsgId() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }

  function cloudErrText(e) {
    var msg = e && e.message ? e.message : '网络错误';
    if (e && e.status === 401) return '登录已失效，请重新登录';
    var map = {
      'already joined': '你已经接龙过了',
      'already voted': '你已经投给这个选项了',
      'message recalled': '这条消息已撤回',
      'recall window expired': '超过 2 分钟，不能撤回',
      'not a member': '你不在这个会话里',
      'option not found': '选项不存在',
      'unsupported action': '该操作不支持',
      'not found': '内容不存在',
      'forbidden': '没有权限',
      'blocked': '你们之间存在拉黑关系',
      'already applied': '你已有入驻申请在审核中或已通过'
    };
    return map[msg] || msg;
  }

  function hydrateMedia(root) {
    if (media && media.hydrate) media.hydrate(root);
  }

  function initServiceWorker() {
    try {
      if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
      if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol || '')) return;
      if (location.hostname === 'app.commongain.local') return; /* 原生壳自带离线资产，无需 SW */
      navigator.serviceWorker.register('./sw.js').catch(function () { /* 不支持时静默忽略 */ });
    } catch (e) { /* 忽略 */ }
  }

  function safeRender() {
    var ae = typeof document !== 'undefined' ? document.activeElement : null;
    if (ae && ae.tagName && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) return;
    render();
  }

  function initCloud() {
    cloudLoad();
    if (!CloudClient || typeof fetch === 'undefined') return;
    var httpPage = typeof location !== 'undefined' && /^https?:$/.test(location.protocol || '') && location.hostname !== 'app.commongain.local';
    if (!cloud.baseUrl && !httpPage) return; /* file:// 本地打开或原生壳默认离线 */
    cloudProbe(cloud.baseUrl || '', !!cloud.baseUrl);
  }

  function normalizeCloudUrl(u) {
    var s = String(u || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http' + '://' + s;
    return s.replace(/\/+$/, '');
  }

  function cloudProbe(url, explicit) {
    if (!CloudClient) { kit.toast('在线模块未加载'); return; }
    url = normalizeCloudUrl(url);
    cloud.client = CloudClient.createClient({ baseUrl: url });
    cloud.client.setToken(cloud.token || '');
    cloud.status = cloud.token ? 'connecting' : 'need-login';
    cloud.error = '';
    render();
    cloud.client.health().then(function (h) {
      if (!h || !h.ok) throw new Error('服务不可用');
      cloud.baseUrl = url || '';
      cloudSave();
      if (cloud.token) return cloudConnect();
      cloud.status = 'need-login';
      render();
    }).catch(function (e) {
      cloud.status = 'offline';
      cloud.client = null;
      cloud.token = cloud.token || '';
      if (explicit) { cloud.error = '连接失败：' + cloudErrText(e); kit.toast(cloud.error); }
      render();
    });
  }

  function cloudConnect() {
    if (!cloud.client) return Promise.reject(new Error('未连接'));
    cloud.client.setToken(cloud.token || '');
    cloud.status = 'connecting';
    render();
    return cloud.client.me().then(function (r) {
      cloud.user = r.user;
      cloud.member = r.member || cloud.member || null;
      cloudSave();
      state.nickname = cloud.user.name;
      return cloudSyncAll();
    }).then(function () {
      cloud.status = 'online';
      cloudSubscribe();
      save();
      render();
      kit.toast('已连接在线服务：' + cloud.user.name);
      return true;
    }).catch(function (e) {
      if (e && e.status === 401) {
        cloud.token = ''; cloud.user = null; cloud.status = 'need-login'; cloudSave();
        kit.toast('登录已失效，请重新登录');
      } else {
        cloud.status = 'offline';
        cloud.error = '连接失败：' + cloudErrText(e);
        kit.toast(cloud.error);
      }
      render();
      return false;
    });
  }

  function cloudLogout() {
    if (cloud.es) { try { cloud.es.close(); } catch (e) { /* 忽略 */ } }
    cloud.es = null; cloud.token = ''; cloud.user = null; cloud.member = null; cloud.status = 'offline'; cloud.error = '';
    restoreCouncilLocal();
    cloud.client = CloudClient ? CloudClient.createClient({ baseUrl: cloud.baseUrl }) : null;
    cloudSave();
    setActor('me');
    ui.page = 'me'; ui.id = null; ui.replyTo = null; ui.panel = null;
    kit.toast('已退出在线账号，回到本机离线演示');
    render();
  }

  function cloudDeviceLogin() {
    if (!cloud.client) { kit.toast('请先连接服务'); return; }
    cloud.client.authDevice({ deviceId: cloud.deviceId, name: state.nickname }).then(function (r) {
      cloud.token = r.token; cloudSave();
      return cloudConnect();
    }, function (e) { kit.toast('登录失败：' + cloudErrText(e)); });
  }

  function cloudSmsCode() {
    if (!cloud.client) { kit.toast('请先连接服务'); return; }
    var phone = val('cloud-phone');
    if (!/^1[3-9]\d{9}$/.test(phone)) { kit.toast('请输入正确的 11 位手机号'); return; }
    cloud.client.smsCode(phone).then(function (r) {
      kit.toast(r.devCode ? ('验证码已发送（本地开发模式：' + r.devCode + '）') : '验证码已发送，5 分钟内有效');
    }, function (e) { kit.toast('发送失败：' + cloudErrText(e)); });
  }

  function cloudSmsLogin() {
    if (!cloud.client) { kit.toast('请先连接服务'); return; }
    var phone = val('cloud-phone'), code = val('cloud-code');
    if (!/^1[3-9]\d{9}$/.test(phone)) { kit.toast('请输入正确的 11 位手机号'); return; }
    if (!/^\d{6}$/.test(code)) { kit.toast('请输入 6 位验证码'); return; }
    cloud.client.smsLogin({ phone: phone, code: code, name: state.nickname }).then(function (r) {
      cloud.token = r.token; cloudSave();
      return cloudConnect();
    }, function (e) { kit.toast('登录失败：' + cloudErrText(e)); });
  }

  function cloudMapFriend(f) {
    return { id: f.userId, name: f.name, note: '在线共建者', tag: '好友', online: true };
  }

  function cloudAddFriend() {
    if (!isOnline() || !cloud.client) { kit.toast('请先登录在线服务'); return; }
    var fid = val('cloud-friend-id');
    if (!fid) { kit.toast('请输入对方的用户 ID'); return; }
    cloud.client.addFriend(fid).then(function (r) {
      if (!state.chat.contacts.some(function (c) { return c.id === r.friend.userId; })) state.chat.contacts.push(cloudMapFriend(r.friend));
      cloudRebuildNames();
      save();
      kit.toast('已添加好友：' + r.friend.name);
      render();
    }, function (e) { kit.toast('添加失败：' + cloudErrText(e)); });
  }

  function cloudAddFriendById(fid) {
    if (!isOnline() || !cloud.client) { kit.toast('请先登录在线服务'); return; }
    cloud.client.addFriend(fid).then(function (r) {
      if (!state.chat.contacts.some(function (c) { return c.id === r.friend.userId; })) state.chat.contacts.push(cloudMapFriend(r.friend));
      cloudRebuildNames();
      save();
      kit.toast('已添加好友：' + r.friend.name);
      render();
    }, function (e) { kit.toast('添加失败：' + cloudErrText(e)); });
  }

  function cloudCreateGroup() {
    if (!isOnline() || !cloud.client) { kit.toast('请先登录在线服务'); return; }
    var name = val('cloud-group-name');
    if (name.length < 1) { kit.toast('请填写群名称'); return; }
    var ids = val('cloud-group-members').split(/[,，\s]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    cloud.client.createChat({ type: 'group', name: name.slice(0, 40), memberIds: ids }).then(function (r) {
      cloudMergeChat(r.chat);
      cloudRebuildNames();
      save();
      ui.page = 'chatroom'; ui.id = r.chat.chatId; ui.replyTo = null; ui.panel = null;
      kit.toast('群聊已创建');
      render();
    }, function (e) { kit.toast('创建失败：' + cloudErrText(e)); });
  }

  function cloudMergeChat(sc) {
    var myId = myUserId();
    var members = (sc.members || []).filter(function (id) { return id !== myId; });
    var chat = findChat(sc.chatId);
    if (!chat) { chat = { id: sc.chatId, messages: [], lastSeq: 0 }; state.chat.chats.push(chat); }
    chat.cloud = true;
    chat.type = sc.type === 'direct' ? 'direct' : 'group';
    chat.peer = sc.type === 'direct' ? (members[0] || null) : null;
    chat.name = sc.name || null;
    chat.members = members;
    chat.memberNames = sc.memberNames || chat.memberNames || {};
    chat.notice = sc.notice || '';
    chat.reads = sc.reads || chat.reads || {};
    if (sc.updatedAt && sc.updatedAt > (chat.updatedAt || 0)) chat.updatedAt = sc.updatedAt;
    return chat;
  }

  function cloudMapMessage(sm) {
    var myId = myUserId();
    var mine = sm.from === myId;
    return {
      id: (mine ? 'me' : sm.from) + ':' + sm.clientMsgId,
      clientMsgId: sm.clientMsgId,
      seq: sm.seq || 0,
      from: mine ? 'me' : sm.from,
      fromName: sm.fromName || '',
      type: sm.type || 'text',
      text: sm.text || '',
      image: sm.image || undefined,
      title: sm.title || undefined,
      note: sm.note || undefined,
      question: sm.question || undefined,
      options: sm.options || undefined,
      items: sm.items || undefined,
      recalled: !!sm.recalled,
      reply: null,
      at: sm.at || Date.now(),
      readBy: []
    };
  }

  function cloudMergeMessage(ch, sm) {
    if (!sm || !sm.clientMsgId) return;
    var m = cloudMapMessage(sm);
    if (sm.replyTo) {
      for (var i = 0; i < ch.messages.length; i++) {
        var t = ch.messages[i];
        if (t.clientMsgId === sm.replyTo || t.id === sm.replyTo) { m.reply = { id: t.id, from: t.from, text: snippet(t) }; break; }
      }
    }
    var found = -1;
    for (var j = 0; j < ch.messages.length; j++) if (ch.messages[j].id === m.id) { found = j; break; }
    if (found >= 0) ch.messages[found] = m; else ch.messages.push(m);
    ch.messages.sort(function (a, b) { return ((a.seq || 0) - (b.seq || 0)) || ((a.at || 0) - (b.at || 0)); });
    if (m.seq && m.seq > (ch.lastSeq || 0)) ch.lastSeq = m.seq;
    if (m.at > (ch.updatedAt || 0)) ch.updatedAt = m.at;
  }

  function cloudPullChat(ch) {
    if (!cloud.client || !ch.cloud) return Promise.resolve(ch);
    return cloud.client.sync(ch.id, ch.lastSeq || 0).then(function (r) {
      (r.messages || []).forEach(function (sm) { cloudMergeMessage(ch, sm); });
      return ch;
    }, function () { return ch; });
  }

  function cloudRebuildNames() {
    var names = state.chat.names || (state.chat.names = {});
    state.chat.chats.forEach(function (c) {
      if (!c.cloud || !c.memberNames) return;
      Object.keys(c.memberNames).forEach(function (id) { if (id !== myUserId()) names[id] = c.memberNames[id]; });
    });
    state.chat.contacts.forEach(function (c) { if (c.online) names[c.id] = c.name; });
  }

  function cloudSyncAll() {
    if (!cloud.client) return Promise.resolve();
    return cloud.client.friends().then(function (r) {
      var friends = (r.friends || []).map(cloudMapFriend);
      state.chat.contacts = state.chat.contacts.filter(function (c) { return !c.online; }).concat(friends);
      return cloud.client.chats();
    }).then(function (r) {
      (r.chats || []).forEach(cloudMergeChat);
      cloudRebuildNames();
      return Promise.all(state.chat.chats.filter(function (c) { return c.cloud; }).map(cloudPullChat));
    }).then(function () { cloudRebuildNames(); });
  }

  function cloudPullAll() {
    if (!cloud.client) return;
    cloud.client.friends().then(function (r) {
      var friends = (r.friends || []).map(cloudMapFriend);
      state.chat.contacts = state.chat.contacts.filter(function (c) { return !c.online; }).concat(friends);
    }).catch(function () { /* 稍后重试 */ });
    cloud.client.chats().then(function (r) {
      (r.chats || []).forEach(cloudMergeChat);
      cloudRebuildNames();
      return Promise.all(state.chat.chats.filter(function (c) { return c.cloud; }).map(cloudPullChat));
    }).then(function () {
      cloudRebuildNames();
      save();
      return Promise.all([cloudPullMarket(), cloudPullCouncil()]);
    }).then(function () { safeRender(); }).catch(function () { /* 断线时保留本机缓存 */ });
  }

  function cloudSubscribe() {
    if (!cloud.client) return;
    if (cloud.es) { try { cloud.es.close(); } catch (e) { /* 忽略 */ } }
    cloud.es = cloud.client.subscribe({
      onStatus: function (s) { cloud.stream = s; },
      onEvent: function (name, data) { cloudOnEvent(name, data); }
    });
  }

  function cloudOnEvent(name, data) {
    if (!data) return;
    if (name === 'ready') { cloudPullAll(); return; }
    if (name === 'chat_update') {
      var cu = data.chatId ? findChat(data.chatId) : null;
      if (cu && data.chat) {
        cu.notice = data.chat.notice || '';
        if (data.chat.updatedAt) cu.updatedAt = data.chat.updatedAt;
        save();
        safeRender();
      }
      return;
    }
    var c = data.chatId ? findChat(data.chatId) : null;
    if (!c) { cloudPullAll(); return; }
    if (data.message) cloudMergeMessage(c, data.message);
    save();
    safeRender();
  }

  /* ---------- 阶段 2：内容安全（拉黑 / 举报）与集市交易闭环 ---------- */

  function needOnline() {
    if (!isOnline() || !cloud.client) {
      kit.toast('该功能需要先连接在线服务并登录（我的 → 在线服务）');
      return false;
    }
    return true;
  }

  function yuanFmt(cents) { return '¥' + (Number(cents || 0) / 100).toFixed(2); }

  /* ---------- 议事在线化（P3）：服务端提案 / 讨论 / 一人一票 ---------- */

  function mapCloudProposal(p) {
    return normalizeProposal({
      id: p.proposalId, title: p.title, category: p.category, author: p.author, authorId: p.authorId || null,
      phase: p.phase, outcome: p.outcome || null,
      votes: p.votes || { 'for': 0, against: 0, abstain: 0 },
      problem: p.problem || '', solution: p.solution || '', risk: p.risk || '', review: p.review || '',
      kind: p.kind, metric: p.metric || '', scope: p.scope || '', rollback: p.rollback || '',
      trialDays: p.trialDays || 0, trialEndsAt: p.trialEndsAt || null, sunset: !!p.sunset,
      minorityOpinions: [], responses: [], forecasts: [],
      createdAt: p.createdAt, deadline: p.deadline,
      commentCount: p.commentCount || 0, myVote: p.myVote || null
    });
  }

  function restoreCouncilLocal() {
    var bak = state && state.council ? state.council._localBackup : null;
    if (!bak) return;
    state.council.proposals = bak.proposals || [];
    state.council.comments = bak.comments || {};
    state.council.myVotes = bak.myVotes || {};
    state.council.activeParticipants = bak.activeParticipants || 0;
    state.council._localBackup = null;
    state.council.opened = {};
    state.council.online = false;
    save();
  }

  function cloudPullCouncil() {
    if (!isOnline() || !cloud.client) return Promise.resolve();
    return cloud.client.proposals().then(function (r) {
      var c = state.council;
      if (!c._localBackup) c._localBackup = { proposals: c.proposals, comments: c.comments, myVotes: c.myVotes, activeParticipants: c.activeParticipants };
      var list = (r.proposals || []).map(mapCloudProposal);
      c.proposals = list;
      c.activeParticipants = r.activeParticipants || 0;
      c.online = true;
      c.opened = c.opened || {};
      var mine = {};
      list.forEach(function (p) { if (p.myVote) mine[p.id] = p.myVote; });
      c.myVotes = { me: mine };
      save();
      safeRender();
    }).catch(function () { /* 断线保留缓存 */ });
  }

  function cloudLoadProposal(id) {
    if (!isOnline() || !cloud.client) return Promise.resolve();
    return cloud.client.proposal(id).then(function (r) {
      var c = state.council;
      var p = mapCloudProposal(r.proposal);
      var idx = -1;
      for (var i = 0; i < c.proposals.length; i++) if (c.proposals[i].id === id) idx = i;
      if (idx >= 0) c.proposals[idx] = p; else c.proposals.unshift(p);
      c.comments[id] = (r.comments || []).map(function (cm) { return { id: cm.commentId, author: cm.author, text: cm.text, at: cm.at }; });
      c.activeParticipants = r.activeParticipants || c.activeParticipants;
      c.opened = c.opened || {};
      c.opened[id] = true;
      if (p.myVote) { c.myVotes.me = c.myVotes.me || {}; c.myVotes.me[id] = p.myVote; }
      save();
      safeRender();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudPullMarket() {
    if (!cloud.client || !isOnline()) return Promise.resolve();
    var c = cloud.client;
    return Promise.all([c.merchants(), c.products(), c.myMerchant(), c.myProducts(), c.orders(), c.soldOrders(), c.blocks(), c.reports()]).then(function (rs) {
      var mk = state.market = state.market || defaultMarket();
      mk.merchants = rs[0].merchants || [];
      mk.paymentInfo = rs[0].payment || null;
      mk.products = rs[1].products || [];
      mk.myMerchant = rs[2].merchant || null;
      mk.myProducts = rs[3].products || [];
      mk.orders = rs[4].orders || [];
      mk.sold = rs[5].orders || [];
      mk.blocks = rs[6].blocks || [];
      mk.reports = rs[7].reports || [];
      mk.loaded = true;
      save();
      safeRender();
    }).catch(function () { /* 断线时保留上次缓存 */ });
  }

  function reportMessage(msgId) {
    if (!needOnline()) return;
    var found = findMsgById(msgId);
    if (!found || !found.chat.cloud) { kit.toast('只能举报在线会话中的消息'); return; }
    var reason = window.prompt ? window.prompt('举报这条消息的原因（如：广告引流 / 辱骂 / 诈骗）', '不当内容') : null;
    if (!reason || !reason.trim()) return;
    cloud.client.report({ targetType: 'message', chatId: found.chat.id, clientMsgId: found.msg.clientMsgId, reason: reason.trim().slice(0, 40) }).then(function () {
      kit.toast('已提交举报，管理员会在审核后台人工查看');
      cloudPullMarket();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function reportProduct(productId) {
    if (!needOnline()) return;
    var reason = window.prompt ? window.prompt('举报这个商品的原因（如：虚假宣传 / 违禁品 / 价格欺诈）', '不当内容') : null;
    if (!reason || !reason.trim()) return;
    cloud.client.report({ targetType: 'product', targetId: productId, reason: reason.trim().slice(0, 40) }).then(function () {
      kit.toast('已提交举报，管理员会在审核后台人工查看');
      cloudPullMarket();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudBlock(userId) {
    if (!needOnline() || !userId) return;
    cloud.client.block(userId).then(function (r) {
      state.market.blocks = r.blocks || [];
      save();
      kit.toast('已拉黑：对方无法再给你发消息，你也无法给对方发消息');
      render();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudUnblock(userId) {
    if (!needOnline() || !userId) return;
    cloud.client.unblock(userId).then(function (r) {
      state.market.blocks = r.blocks || [];
      save();
      kit.toast('已解除拉黑');
      render();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function findOrder(orderId) {
    var mk = state.market || {};
    var all = (mk.orders || []).concat(mk.sold || []);
    for (var i = 0; i < all.length; i++) if (all[i].orderId === orderId) return all[i];
    return null;
  }

  function cloudPlaceOrder(productId) {
    if (!needOnline()) return;
    var qty = parseInt(val('order-qty') || '1', 10);
    if (!(qty >= 1 && qty <= 99)) { kit.toast('购买数量需为 1-99 的整数'); return; }
    var contact = { name: val('order-name'), phone: val('order-phone'), address: val('order-address') };
    var note = val('order-note');
    if (!contact.name) { kit.toast('请填写收货人姓名'); return; }
    if (!/^1[3-9]\d{9}$/.test(contact.phone)) { kit.toast('请填写正确的 11 位手机号'); return; }
    if (contact.address.length < 5) { kit.toast('请填写完整的收货地址（不少于 5 个字）'); return; }
    cloud.client.createOrder({ items: [{ productId: productId, qty: qty }], contact: contact, note: note }).then(function (r) {
      ui.page = 'orders';
      ui.id = r.order.orderId;
      kit.toast('下单成功，请在订单里完成支付');
      cloudPullMarket();
      save();
      render();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudPayOrder(orderId) {
    if (!needOnline()) return;
    cloud.client.payOrder(orderId).then(function (r) {
      var mk = state.market;
      mk.payments[orderId] = r.payment || null;
      cloudPullMarket();
      if (r.payment && r.payment.mode === 'redirect' && r.payment.payUrl) {
        kit.toast('已创建支付单，正在跳转支付通道…');
        if (typeof window !== 'undefined' && window.location) window.location.href = r.payment.payUrl;
        return;
      }
      kit.toast('已创建支付单（测试通道），请点「确认模拟支付」');
      safeRender();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudMockConfirm(orderId) {
    if (!needOnline()) return;
    var p = state.market.payments[orderId];
    var o = findOrder(orderId);
    var paymentId = (p && p.paymentId) || (o && o.payment && o.payment.paymentId);
    if (!paymentId) { kit.toast('请先点「去支付」创建支付单'); return; }
    cloud.client.mockConfirm(paymentId).then(function () {
      kit.toast('模拟支付成功（测试通道，未产生真实扣款）');
      cloudPullMarket();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudOrderAction(kind, orderId, okText) {
    if (!needOnline()) return;
    cloud.client[kind](orderId).then(function () {
      kit.toast(okText);
      cloudPullMarket();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudShipOrder(orderId) {
    if (!needOnline()) return;
    var tracking = val('ship-tracking-' + orderId);
    cloud.client.shipOrder(orderId, tracking).then(function () {
      kit.toast('已发货');
      cloudPullMarket();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudApplyMerchant() {
    if (!needOnline()) return;
    var catEl = document.getElementById('m-category');
    var payload = {
      name: val('m-name'), category: catEl ? String(catEl.value || '其他') : '其他', contact: val('m-contact'),
      description: val('m-desc'), license: val('m-license')
    };
    if (payload.name.length < 2) { kit.toast('商家名称至少 2 个字'); return; }
    if (payload.contact.length < 5) { kit.toast('请填写有效的联系方式（5-40 字）'); return; }
    cloud.client.applyMerchant(payload).then(function () {
      kit.toast('入驻申请已提交，等待管理员人工审核');
      cloudPullMarket();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudCreateProduct() {
    if (!needOnline()) return;
    var priceYuan = Number(val('p-price'));
    var priceCents = Math.round(priceYuan * 100);
    var stock = parseInt(val('p-stock') || '0', 10);
    if (!val('p-name')) { kit.toast('请填写商品名称'); return; }
    if (!(priceCents >= 1)) { kit.toast('请填写正确的价格（元，最多两位小数）'); return; }
    if (!(stock >= 0)) { kit.toast('库存需为不小于 0 的整数'); return; }
    cloud.client.createProduct({ name: val('p-name'), description: val('p-desc'), priceCents: priceCents, stock: stock, unit: val('p-unit') || '件' }).then(function () {
      kit.toast('商品已上架');
      cloudPullMarket();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  function cloudToggleProduct(productId) {
    if (!needOnline()) return;
    var p = (state.market.myProducts || []).filter(function (x) { return x.productId === productId; })[0];
    if (!p) return;
    cloud.client.updateProduct({ productId: productId, status: p.status === 'on' ? 'off' : 'on' }).then(function () {
      kit.toast(p.status === 'on' ? '已下架' : '已重新上架');
      cloudPullMarket();
    }).catch(function (e) { kit.toast(cloudErrText(e)); });
  }

  /* ---------- 备份导出 / 导入（P0） ---------- */

function buildBackup() {
    return { app: 'commongain', schema: 1, exportedAt: new Date().toISOString(), state: state };
  }

  function backupFileName() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return 'commongain-backup-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
  }

  function exportBackup() {
    var json = JSON.stringify(buildBackup(), null, 1);
    try {
      if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL || typeof document === 'undefined') throw new Error('no blob');
      var blob = new Blob([json], { type: 'application/json' });
      var a = document.createElement('a');
      var href = URL.createObjectURL(blob);
      a.href = href;
      a.download = backupFileName();
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(href); } catch (e) { /* 忽略 */ } }, 1000);
      kit.toast('备份已导出（' + backupFileName() + '）');
    } catch (e) {
      if (typeof window !== 'undefined' && window.prompt) window.prompt('当前环境不支持直接下载，请复制以下备份内容保存：', json);
      else kit.toast('当前环境不支持导出');
    }
  }

  function importBackupText(text) {
    var obj;
    try { obj = JSON.parse(String(text || '')); } catch (e) { kit.toast('备份文件不是有效的 JSON'); return false; }
    var st = obj && obj.app === 'commongain' ? obj.state : (obj && obj.life && obj.chat && obj.council && obj.ledger ? obj : null);
    if (!st || !st.life || !st.chat || !st.council || !st.ledger) { kit.toast('备份内容不完整，无法导入'); return false; }
    if (Array.isArray(st.council.proposals)) st.council.proposals.forEach(normalizeProposal);
    if (!st.chat.names) st.chat.names = {};
    if (!st.market) st.market = defaultMarket();
    state = st;
    votesByActor();
    save();
    ui.page = 'me'; ui.id = null; ui.replyTo = null; ui.panel = null;
    kit.toast('备份已导入（本机数据已恢复）');
    render();
    return true;
  }

  function handleBackupFile(file) {
    if (!file) return;
    if (file.size && file.size > BACKUP_MAX) { kit.toast('备份文件过大（上限 6MB）'); return; }
    if (typeof FileReader === 'undefined') { kit.toast('当前环境不支持读取文件'); return; }
    var reader = new FileReader();
    reader.onload = function () { importBackupText(String(reader.result || '')); };
    reader.onerror = function () { kit.toast('读取备份文件失败'); };
    if (typeof reader.readAsText === 'function') reader.readAsText(file);
    else kit.toast('当前环境不支持读取文件');
  }

  /* ---------- 通用渲染工具 ---------- */

  function money(n, digits) {
    var d = digits == null ? 2 : digits;
    var v = Number(n || 0);
    var parts = v.toFixed(d).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return '¥' + parts.join('.');
  }
  function pct(w) { return (Number(w || 0) * 100).toFixed(2) + '%'; }

  function avatar(name, size) {
    var ch = String(name || '?').charAt(0);
    var code = 0;
    for (var i = 0; i < String(name).length; i++) code += String(name).charCodeAt(i);
    var cls = size === 'lg' ? 'avatar avatar-lg' : (size === 'sm' ? 'avatar avatar-sm' : 'avatar');
    return '<span class="' + cls + '" style="background:' + AVATAR_COLORS[code % AVATAR_COLORS.length] + '" aria-hidden="true">' + esc(ch) + '</span>';
  }

  var NAV_ITEMS = [
    { key: 'home', label: '首页', icon: '⌂' },
    { key: 'life', label: '生活', icon: '◍' },
    { key: 'chat', label: '沟通', icon: '✉' },
    { key: 'council', label: '议事', icon: '☰' },
    { key: 'me', label: '我的', icon: '◉' }
  ];

  function topbar() {
    return '<header class="topbar">' +
      '<div class="brand"><span class="brand-mark">共</span>' + esc(cfg.name) + '</div>' +
      '<div class="top-meta"><span class="actor-badge" data-action="nav" data-page="me">当前身份：' + esc(isOnline() ? state.nickname : (nameOf(currentActor()) + (currentActor() === 'me' ? '' : '（演示身份）'))) + '</span>' +
      '<span class="proto-badge">' + (isOnline() ? '在线 · P1' : '原型 · 离线演示') + '</span></div>' +
      '</header>';
  }

  function nav() {
    var activeKey = ui.page;
    if (activeKey === 'publish') activeKey = 'life';
    else if (activeKey === 'chatroom' || activeKey === 'friend') activeKey = 'chat';
    else if (activeKey === 'proposal' || activeKey === 'proposal-new') activeKey = 'council';
    else if (activeKey === 'ledger') activeKey = 'home';
    else if (activeKey === 'rules' || activeKey === 'merchant' || activeKey === 'safety') activeKey = 'me';
    else if (activeKey === 'market' || activeKey === 'product' || activeKey === 'orders') activeKey = 'life';
    return '<nav class="bottom-nav">' + NAV_ITEMS.map(function (it) {
      var active = activeKey === it.key ? ' active' : '';
      var badge = '';
      if (it.key === 'chat' && unreadTotal() > 0) badge = '<i class="nav-dot">' + unreadTotal() + '</i>';
      if (it.key === 'council') {
        var live = state.council.proposals.filter(function (p) { return p.phase === 'vote'; }).length;
        if (live > 0) badge = '<i class="nav-dot">' + live + '</i>';
      }
      return '<button class="nav-item' + active + '" data-action="nav" data-page="' + it.key + '">' +
        '<span class="nav-icon">' + it.icon + '</span><span>' + it.label + '</span>' + badge + '</button>';
    }).join('') + '</nav>';
  }

  function render() {
    var root = document.getElementById('app');
    var body = '';
    if (ui.page === 'home') body = renderHome();
    else if (ui.page === 'life') body = renderLife();
    else if (ui.page === 'publish') body = renderPublish();
    else if (ui.page === 'chat') body = renderChat();
    else if (ui.page === 'chatroom') body = renderChatroom();
    else if (ui.page === 'friend') body = renderFriend();
    else if (ui.page === 'council') body = renderCouncil();
    else if (ui.page === 'proposal') body = renderProposal();
    else if (ui.page === 'proposal-new') body = renderProposalNew();
    else if (ui.page === 'ledger') body = renderLedger();
    else if (ui.page === 'market') body = renderMarket();
    else if (ui.page === 'product') body = renderProduct();
    else if (ui.page === 'orders') body = renderOrders();
    else if (ui.page === 'merchant') body = renderMerchant();
    else if (ui.page === 'safety') body = renderSafety();
    else if (ui.page === 'me') body = renderMe();
    else body = renderRules();
    root.innerHTML = topbar() + body + nav() + kit.complianceFooter(cfg.compliance);
    hydrateMedia(root);
  }

  function moduleCard(key, kicker, title, desc, stat, action, actionLabel) {
    return '<article class="mod-card" data-action="' + action + '" data-id="' + key + '" data-page="' + key + '">' +
      '<span class="mod-kicker">' + esc(kicker) + '</span>' +
      '<h3>' + esc(title) + '</h3>' +
      '<p>' + esc(desc) + '</p>' +
      '<div class="mod-foot"><b>' + esc(stat) + '</b><span>' + esc(actionLabel) + ' →</span></div>' +
      '</article>';
  }

  /* ---------- 首页 ---------- */

  function renderHome() {
    var unread = unreadTotal();
    var voting = state.council.proposals.filter(function (p) { return p.phase === 'vote'; }).length;
    var myExps = state.life.experiences.filter(function (e) { return e.author === state.nickname; }).length;
    var recent = state.contrib.slice(0, 4).map(function (c) {
      return '<div class="mini-row"><span>' + esc(c.text) + '</span><em>+' + c.delta + ' · ' + esc(kit.fmtDate(c.at)) + '</em></div>';
    }).join('') || '<p class="empty">还没有贡献记录：发一条体验、聊一句、投一票或发一条动态都会记在这里。</p>';

    return '<main class="page">' +
      '<section class="hero">' +
        '<div class="hero-kicker">一个 APP · 电商生态 + 信息生态</div>' +
        '<h1>你好，' + esc(state.nickname) + '</h1>' +
        '<p>在这里，使用者就是所有者：在线登录即得一份等额成员资格，贡献按规则分账。</p>' +
        '<div class="member-strip"><span class="member-dot"></span>等额成员资格 · 编号 ' + esc(isOnline() && cloud.member ? cloud.member.memberNo : state.memberNo) + ' · 不可交易、不承诺收益</div>' +
        '<div class="hero-stats">' +
          '<div><b>' + state.score + '</b><span>贡献分（预演）</span></div>' +
          '<div><b>' + state.chat.contacts.length + '</b><span>好友</span></div>' +
          '<div><b>' + myExps + '</b><span>我的体验</span></div>' +
          '<div><b>' + voting + '</b><span>表决中提案</span></div>' +
        '</div>' +
      '</section>' +
      '<section class="card block owner-card">' +
        '<div class="owner-head"><h2 class="block-title">我是所有者</h2><span class="muted small">使用者即所有者</span></div>' +
        '<div class="owner-grid">' +
          '<div><b>一人一份</b><span>实名即得等额成员资格，不靠出资、购买或拉人头</span></div>' +
          '<div><b>一人一票</b><span>规则由成员共同决定，分配参数不是写死的</span></div>' +
          '<div><b>按贡献分</b><span>只分当期真实收入 65 / 20 / 15，任何人权重 ≤ 3%</span></div>' +
        '</div>' +
        '<p class="muted small">不是什么：不是股票、证券或出资凭证 · 不可转让、不可交易、不可提现 · 不承诺收益 · 平台不设资金池</p>' +
        '<div class="btn-row"><button class="btn btn-primary btn-sm" data-action="nav" data-page="council">去投一票 →</button><button class="btn btn-ghost btn-sm" data-action="open-ledger">把账本自己算一遍 →</button></div>' +
      '</section>' +
      '<div class="section-head"><h2>四大模块</h2><span>一个账户累计贡献</span></div>' +
      '<div class="mod-grid">' +
        moduleCard('life', '电商生态', '生活', '身边小店的真实体验与有用验证；连接在线服务后可进入「共盈集市」看商品、下单（当前为测试支付通道或持牌网关接入）。', state.life.experiences.length + ' 条体验', 'nav', '进入') +
        moduleCard('chat', '信息生态', '沟通', '单聊、群聊、通讯录与广场动态。', unread > 0 ? unread + ' 条未读' : state.chat.contacts.length + ' 位好友', 'nav', '进入') +
        moduleCard('council', '协同治理', '议事', '规则由参与者共同讨论，一人一票。', voting + ' 项表决中', 'nav', '进入') +
        moduleCard('ledger', '信任基础设施', '透明账本', '每一笔分账，都能自己算一遍。', money(state.ledger.gross, 0) + ' 预演', 'open-ledger', '查看') +
      '</div>' +
      '<div class="notice">电商生态负责创造价值，信息生态负责连接与商量；分配合理化是做大蛋糕之后的结果，不是出发点。所有金额均为预演（税前），可能为零。</div>' +
      '<section class="card block"><h2 class="block-title">最近贡献</h2>' + recent + '</section>' +
      '</main>';
  }

  /* ---------- 生活模块 ---------- */

  function renderLife() {
    var list = state.life.experiences.slice();
    if (ui.lifeFilter !== '全部') {
      list = list.filter(function (e) { var s = shopById(e.shopId); return s && s.category === ui.lifeFilter; });
    }
    if (ui.lifeSort === 'useful') list.sort(function (a, b) { return usefulCount(b) - usefulCount(a) || b.ts - a.ts; });
    else list.sort(function (a, b) { return b.ts - a.ts; });

    var chips = LIFE_SEED.categories.map(function (c) {
      return '<button class="chip' + (ui.lifeFilter === c ? ' active' : '') + '" data-action="life-filter" data-filter="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');

    var cards = list.map(function (e) {
      var shop = shopById(e.shopId) || { name: '小店' };
      var done = state.life.useful.indexOf(e.id) >= 0;
      return '<article class="card exp-card">' +
        '<div class="exp-head"><b>' + esc(e.author) + '</b><span class="shop-tag">' + esc(shop.name) + '</span>' +
          '<time>' + esc(kit.fmtDate(e.ts)) + '</time></div>' +
        '<p class="exp-text">' + esc(e.text) + '</p>' +
        '<div class="exp-foot">' +
          '<div class="tag-row">' + (e.tags || []).map(function (t) { return '<span class="mini-tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
          '<button class="useful-btn' + (done ? ' done' : '') + '" data-action="useful" data-id="' + esc(e.id) + '">' +
            (done ? '已标记有用' : '有用') + ' · ' + usefulCount(e) + '</button>' +
        '</div>' +
        '</article>';
    }).join('') || '<p class="empty">这个类别下还没有体验。</p>';

    return '<main class="page">' +
      '<div class="page-head"><h1>生活</h1><p>身边小店，值得被看见：只记录真实到店或购买的体验，邻居点「有用」来验证。体验分享随时可用；商品与下单在「共盈集市」（需连接在线服务）。</p></div>' +
      '<div class="chip-row">' + chips + '</div>' +
      '<div class="chip-row sub">' +
        '<button class="chip' + (ui.lifeSort === 'latest' ? ' active' : '') + '" data-action="life-sort" data-sort="latest">最新</button>' +
        '<button class="chip' + (ui.lifeSort === 'useful' ? ' active' : '') + '" data-action="life-sort" data-sort="useful">最多有用</button>' +
        '<button class="btn btn-ghost btn-sm push-right" data-action="nav" data-page="market">进入共盈集市 →</button>' +
        '<button class="btn btn-primary btn-sm" data-action="nav" data-page="publish">分享真实体验</button>' +
      '</div>' +
      '<div class="list">' + cards + '</div>' +
      '</main>';
  }

  function renderPublish() {
    var opts = LIFE_SEED.shops.map(function (s) {
      return '<option value="' + s.id + '">' + esc(s.name) + ' · ' + esc(s.category) + '</option>';
    }).join('');
    return '<main class="page">' +
      '<button class="back-btn" data-action="nav" data-page="life">← 生活</button>' +
      '<div class="page-head"><h1>分享真实体验</h1><p>最多 240 字；请写清具体细节（去了什么时候、买了什么、价格如何），不夸大、不贬低。</p></div>' +
      '<section class="card block form">' +
        '<label>哪家小店<select id="f-shop">' + opts + '</select></label>' +
        '<label>体验内容<textarea id="f-exp-text" rows="4" maxlength="240" placeholder="例如：早上七点去的，青菜很新鲜，价格和菜场一样……"></textarea></label>' +
        '<button class="btn btn-primary" data-action="submit-exp">发布体验（贡献 +5 预演）</button>' +
        '<p class="muted small">发布即视为承诺真实到店或购买；经验分享不构成对商家的站台，发布后公开显示你的共建者昵称。</p>' +
      '</section>' +
      '</main>';
  }

  /* ---------- 沟通模块 ---------- */

  function renderChat() {
    var tabs = [
      { key: 'chats', label: '消息' },
      { key: 'moments', label: '广场' },
      { key: 'contacts', label: '通讯录' }
    ];
    var seg = '<div class="seg-row">' + tabs.map(function (t) {
      return '<button class="seg' + (ui.chatTab === t.key ? ' active' : '') + '" data-action="chat-tab" data-tab="' + t.key + '">' + t.label + '</button>';
    }).join('') + '</div>';
    var body = ui.chatTab === 'moments' ? chatMoments() : (ui.chatTab === 'contacts' ? chatContacts() : chatList());
    var blurb = isOnline()
      ? '已连接在线服务：会话与消息经自建服务器转发、跨设备实时同步（广场动态仍为本机演示）。无广告、无算法推荐、不拉人头。'
      : '共盈生态里的沟通与轻社交：离线演示模式下消息仅保存在本机，不会真正发给对方；到「我的 → 在线服务」连接服务器后可真实聊天。';
    return '<main class="page"><div class="page-head"><h1>沟通</h1><p>' + blurb + '</p></div>' + seg + body + '</main>';
  }

  function chatList() {
    var a = currentActor();
    var list = visibleChats().slice().sort(function (x, y) { return y.updatedAt - x.updatedAt; });
    var rows = list.map(function (c) {
      var title = chatTitle(c);
      var last = c.messages.length ? c.messages[c.messages.length - 1] : null;
      var unread = unreadFor(c, a);
      return '<article class="chat-row" data-action="open-chat" data-id="' + c.id + '">' + avatar(title) +
        '<div class="chat-main"><div class="chat-line"><b>' + esc(title) + '</b>' +
          (c.type === 'group' ? '<span class="mini-tag">群聊 · ' + (c.members.length + 1) + ' 人</span>' : '') +
          '<time>' + esc(kit.fmtDate(last ? last.at : c.updatedAt)) + '</time></div>' +
          '<div class="chat-line"><p class="chat-preview">' + esc(previewOf(c)) + '</p>' +
          (unread > 0 ? '<span class="unread">' + unread + '</span>' : '') + '</div></div></article>';
    }).join('');
    return '<div class="list">' + (rows || '<p class="empty">还没有会话。</p>') + '</div>';
  }

  function chatContacts() {
    if (isOnline()) {
      var onlineFriends = state.chat.contacts.filter(function (c) { return c.online; }).map(function (c) {
        return '<div class="contact-row" data-action="open-friend" data-id="' + esc(c.id) + '">' + avatar(c.name) +
          '<div class="contact-main"><b>' + esc(c.name) + '</b><p class="muted small">在线共建者 · ID ' + esc(c.id) + '</p></div>' +
          '<span class="chevron">›</span></div>';
      }).join('') || '<p class="empty">还没有好友。输入对方的用户 ID 添加好友（双方互加后即可私聊）。</p>';
      return '<section class="card block"><h2 class="block-title">添加好友（在线）</h2>' +
        '<div class="comment-form"><input id="cloud-friend-id" maxlength="64" placeholder="对方的用户 ID，例如 u-1a2b3c4d5e6f" autocomplete="off">' +
        '<button class="btn btn-primary btn-sm" data-action="cloud-add-friend">添加好友</button></div>' +
        '<p class="muted small">对方在「我的 → 在线服务」里能看到自己的用户 ID；互加好友后可在好友主页发起私聊。</p></section>' +
        '<section class="card block"><h2 class="block-title">发起群聊（在线）</h2>' +
        '<div class="comment-form"><input id="cloud-group-name" maxlength="40" placeholder="群名称，例如：周末核对价目表" autocomplete="off"></div>' +
        '<div class="comment-form"><input id="cloud-group-members" maxlength="400" placeholder="成员用户 ID，用逗号分隔（可留空，先建群再拉人）" autocomplete="off">' +
        '<button class="btn btn-primary btn-sm" data-action="cloud-create-group">创建群聊</button></div></section>' +
        '<section class="card block"><h2 class="block-title">我的好友（' + state.chat.contacts.filter(function (c) { return c.online; }).length + '）</h2>' + onlineFriends + '</section>';
    }
    var pending = state.chat.pending.map(function (p) {
      return '<div class="contact-row">' + avatar(p.name) +
        '<div class="contact-main"><b>' + esc(p.name) + '</b><p class="muted small">' + esc(p.reason) + '</p></div>' +
        '<button class="btn btn-primary btn-sm" data-action="accept" data-id="' + p.id + '">接受</button></div>';
    }).join('') || '<p class="empty">暂无新的好友申请。</p>';
    var suggested = state.chat.suggested.filter(function (s) { return !findContact(s.id); }).map(function (s) {
      return '<div class="contact-row">' + avatar(s.name) +
        '<div class="contact-main"><b>' + esc(s.name) + '</b><p class="muted small">' + esc(s.note) + ' · ' + esc(s.tag) + '</p></div>' +
        '<button class="btn btn-ghost btn-sm" data-action="add-friend" data-id="' + s.id + '">添加</button></div>';
    }).join('') || '<p class="empty">推荐列表里的人都已经是好友了。</p>';
    var friends = state.chat.contacts.filter(function (c) { return !c.online; }).map(function (c) {
      return '<div class="contact-row" data-action="open-friend" data-id="' + c.id + '">' + avatar(c.name) +
        '<div class="contact-main"><b>' + esc(c.name) + '</b><p class="muted small">' + esc(c.note) + ' · ' + esc(c.tag) + '</p></div>' +
        '<span class="chevron">›</span></div>';
    }).join('') || '<p class="empty">还没有好友。</p>';
    return '<section class="card block"><h2 class="block-title">新的朋友</h2>' + pending + '</section>' +
      '<section class="card block"><h2 class="block-title">推荐共建者</h2>' + suggested + '</section>' +
      '<section class="card block"><h2 class="block-title">我的好友（' + state.chat.contacts.filter(function (c) { return !c.online; }).length + '）</h2>' + friends + '</section>';
  }

  function chatMoments() {
    var list = state.chat.moments.slice().sort(function (a, b) { return b.at - a.at; });
    var cards = list.map(function (m) {
      var liked = m.likes.indexOf(state.nickname) >= 0;
      return '<article class="card moment">' +
        '<div class="moment-head">' + avatar(m.author, 'sm') + '<div><b>' + esc(m.author) + '</b><span class="muted small"> · ' + esc(kit.fmtDate(m.at)) + '</span></div></div>' +
        '<p class="moment-text">' + esc(m.text) + '</p>' +
        '<div class="moment-actions">' +
          '<button class="like-btn' + (liked ? ' on' : '') + '" data-action="like" data-id="' + m.id + '">' + (liked ? '♥ 已赞' : '♡ 赞') + ' ' + m.likes.length + '</button>' +
          '<span class="muted small">' + m.comments.length + ' 条评论</span>' +
        '</div>' +
        (m.likes.length ? '<div class="likes">♥ ' + m.likes.map(esc).join('、') + '</div>' : '') +
        m.comments.map(function (cm) { return '<div class="moment-comment"><b>' + esc(cm.author) + '：</b>' + esc(cm.text) + '</div>'; }).join('') +
        '<div class="comment-form"><input id="cmt-' + m.id + '" maxlength="120" placeholder="友善评论（广场动态仅本机演示）" autocomplete="off">' +
          '<button class="btn btn-ghost btn-sm" data-action="comment-moment" data-id="' + m.id + '">评论</button></div>' +
        '</article>';
    }).join('');
    return '<section class="card block composer-card"><textarea id="moment-input" rows="2" maxlength="300" placeholder="分享一条真实体验或近况（贡献 +1 预演）"></textarea>' +
      '<button class="btn btn-primary btn-sm" data-action="post-moment">发布动态</button></section>' +
      '<div class="moments">' + (cards || '<p class="empty">广场还没有动态。</p>') + '</div>';
  }

  function escapeReg(x) { return String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function highlightMentions(text) {
    var html = esc(text);
    var meName = nameOf(currentActor());
    if (!meName) return html;
    var re = new RegExp('@' + escapeReg(esc(meName)), 'g');
    return html.replace(re, '<span class="mention">@' + esc(meName) + '</span>');
  }
  function readReceipt(c, m, mine) {
    if (!mine) return '';
    if (c.type === 'direct') {
      var peerRead = c.cloud && c.reads && m.seq
        ? ((c.reads[c.peer] || 0) >= m.seq)
        : (m.readBy || []).indexOf(c.peer) >= 0;
      return '<span class="receipt' + (peerRead ? ' read' : '') + '">' + (peerRead ? '已读' : '未读') + '</span>';
    }
    var n = 0;
    if (c.cloud && c.reads && m.seq) {
      var my = myUserId();
      Object.keys(c.reads).forEach(function (uid) { if (uid !== my && (c.reads[uid] || 0) >= m.seq) n += 1; });
    } else {
      n = (m.readBy || []).filter(function (x) { return x !== m.from; }).length;
    }
    return '<span class="receipt' + (n > 0 ? ' read' : '') + '">' + (n > 0 ? '已读 ' + n + ' 人' : '未读') + '</span>';
  }
  function renderChain(m) {
    var a = selfId();
    var joined = (m.items || []).some(function (it) { return (it.userId || it.actor) === a; });
    var items = (m.items || []).map(function (it, i) {
      return '<li><b>' + (i + 1) + '. ' + esc(it.name) + '</b>' + (it.note ? ' · ' + esc(it.note) : '') + '</li>';
    }).join('');
    return '<div class="bubble bubble-tool">' +
      '<div class="tool-kicker">群接龙</div><b class="tool-title">' + esc(m.title) + '</b>' +
      '<ol class="chain-list">' + items + '</ol>' +
      '<button class="btn btn-sm ' + (joined ? 'btn-ghost' : 'btn-primary') + '" data-action="join-chain" data-id="' + esc(m.id) + '"' + (joined ? ' disabled' : '') + '>' +
        (joined ? '已接龙' : '我要接龙') + '</button></div>';
  }
  function renderPoll(m) {
    var a = selfId();
    var total = (m.options || []).reduce(function (s, o) { return s + o.votes.length; }, 0);
    var opts = (m.options || []).map(function (o) {
      var n = o.votes.length;
      var pct = total > 0 ? Math.round(n / total * 100) : 0;
      var mine = o.votes.indexOf(a) >= 0;
      return '<button class="poll-opt' + (mine ? ' mine' : '') + '" data-action="vote-poll" data-id="' + esc(m.id) + '" data-opt="' + esc(o.id) + '">' +
        '<span class="poll-label">' + esc(o.text) + (mine ? ' ✓' : '') + '</span>' +
        '<span class="poll-bar"><i style="width:' + pct + '%"></i></span>' +
        '<span class="poll-num">' + n + ' 票</span></button>';
    }).join('');
    return '<div class="bubble bubble-tool"><div class="tool-kicker">群投票</div>' +
      '<b class="tool-title">' + esc(m.question) + '</b><div class="poll-list">' + opts + '</div>' +
      '<span class="poll-foot">一人一票，可改票 · 共 ' + total + ' 票</span></div>';
  }
  function renderMessage(c, m) {
    var a = currentActor();
    var mine = m.from === a;
    var who = nameOf(m.from);
    var sender = (!mine && c.type === 'group') ? '<span class="sender">' + esc(who) + '</span>' : '';
    var body = '';
    if (m.recalled) {
      body = '<div class="bubble recalled">已撤回一条消息</div>';
    } else if (m.type === 'chain') {
      body = renderChain(m);
    } else if (m.type === 'poll') {
      body = renderPoll(m);
    } else {
      body = '<div class="bubble">';
      if (m.reply) body += '<div class="quote"><b>' + esc(nameOf(m.reply.from)) + '：</b>' + esc((m.reply.text || '').slice(0, 40)) + '</div>';
      if (m.type === 'image' && (m.image || m.mediaId)) body += '<img class="msg-img"' + (m.mediaId ? ' data-media-id="' + esc(m.mediaId) + '"' : ' src="' + esc(m.image) + '"') + ' alt="图片消息">';
      else body += '<span class="bubble-text">' + highlightMentions(m.text) + '</span>';
      body += '</div>';
    }
    var canRecall = mine && !m.recalled && (Date.now() - m.at <= RECALL_MS);
    var actions = '';
    if (!m.recalled) {
      actions = '<span class="msg-actions"><button class="msg-op" data-action="reply" data-id="' + esc(m.id) + '">引用</button>' +
        (canRecall ? '<button class="msg-op" data-action="recall" data-id="' + esc(m.id) + '">撤回</button>' : '') +
        (!mine && c.cloud ? '<button class="msg-op" data-action="report-msg" data-id="' + esc(m.id) + '">举报</button>' : '') + '</span>';
    }
    return '<div class="msg ' + (mine ? 'msg-me' : 'msg-other') + '">' + avatar(who, 'sm') +
      '<div class="msg-body">' + sender + body +
      '<div class="msg-meta"><time class="msg-time">' + esc(kit.fmtDate(m.at)) + '</time>' + readReceipt(c, m, mine) + actions + '</div></div></div>';
  }
  function renderPanel(c) {
    if (!c || !ui.panel) return '';
    if (ui.panel === 'notice') {
      return '<section class="card block panel-form"><h2 class="block-title">编辑群公告</h2>' +
        '<textarea id="notice-input" rows="3" maxlength="200" placeholder="群公告：说清主题与边界，不刷屏、不发广告">' + esc(c.notice || '') + '</textarea>' +
        '<div class="panel-actions"><button class="btn btn-primary btn-sm" data-action="submit-notice" data-id="' + c.id + '">保存公告</button>' +
        '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="">取消</button></div></section>';
    }
    if (ui.panel === 'chain') {
      return '<section class="card block panel-form"><h2 class="block-title">发起群接龙</h2>' +
        '<input id="chain-title" maxlength="40" placeholder="接龙主题，例如：周末一起去核对价目表" autocomplete="off">' +
        '<input id="chain-first" maxlength="40" placeholder="你的备注（可选），例如：我带相机" autocomplete="off">' +
        '<div class="panel-actions"><button class="btn btn-primary btn-sm" data-action="submit-chain" data-id="' + c.id + '">发起接龙</button>' +
        '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="">取消</button></div></section>';
    }
    if (ui.panel === 'poll') {
      return '<section class="card block panel-form"><h2 class="block-title">发起群投票</h2>' +
        '<input id="poll-question" maxlength="60" placeholder="投票问题，例如：周末几点集合？" autocomplete="off">' +
        '<input id="poll-options" maxlength="120" placeholder="选项用 / 分隔，例如：上午 9 点 / 下午 3 点（2-6 项）" autocomplete="off">' +
        '<div class="panel-actions"><button class="btn btn-primary btn-sm" data-action="submit-poll" data-id="' + c.id + '">发起投票</button>' +
        '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="">取消</button></div></section>';
    }
    return '';
  }
  function renderChatroom() {
    var c = findChat(ui.id);
    if (!c) return '<main class="page"><p class="empty">会话不存在。</p></main>';
    var title = chatTitle(c);
    var msgs = c.messages.map(function (m) { return renderMessage(c, m); }).join('');
    var notice = c.type === 'group' && c.notice ? '<div class="group-notice"><b>群公告</b><p>' + esc(c.notice) + '</p></div>' : '';
    var replyBar = '';
    if (ui.replyTo) {
      var tm = findMsgIn(c, ui.replyTo);
      if (tm) replyBar = '<div class="reply-bar"><span>引用 ' + esc(nameOf(tm.from)) + '：' + esc(snippet(tm)) + '</span>' +
        '<button class="msg-op" data-action="cancel-reply">取消</button></div>';
    }
    var mentionBar = '';
    if (c.type === 'group') {
      var ids = c.members.concat(['me']).filter(function (id) { return id !== currentActor(); });
      mentionBar = '<div class="mention-row"><span class="muted small">@</span>' + ids.map(function (id) {
        return '<button class="chip chip-sm" data-action="mention" data-id="' + esc(id) + '">' + esc(nameOf(id)) + '</button>';
      }).join('') + '</div>';
    }
    var tools = '<div class="compose-tools">' +
      (c.type === 'group'
        ? '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="' + (ui.panel === 'chain' ? '' : 'chain') + '">接龙</button>' +
          '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="' + (ui.panel === 'poll' ? '' : 'poll') + '">投票</button>' +
          '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="' + (ui.panel === 'notice' ? '' : 'notice') + '">群公告</button>'
        : '') +
      '<button class="btn btn-ghost btn-sm" data-action="pick-image">图片</button>' +
      '<input type="file" id="img-file" accept="image/*" class="hidden-file"></div>';
    return '<main class="page chat-page">' +
      '<div class="chat-head"><button class="back-btn" data-action="chat-tab" data-tab="chats">← 消息</button>' +
        '<div class="chat-title"><b>' + esc(title) + '</b><span class="muted small">' +
        (c.type === 'group' ? '群聊 · ' + (c.members.length + 1) + ' 人' : esc((findContact(c.peer) || {}).note || '')) + '</span></div>' +
        (c.type === 'group'
          ? '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="' + (ui.panel === 'notice' ? '' : 'notice') + '">公告</button>'
          : (findContact(c.peer) ? '<button class="btn btn-ghost btn-sm" data-action="open-friend" data-id="' + c.peer + '">主页</button>' : '')) +
        (c.cloud && c.type === 'direct' && c.peer && isOnline()
          ? '<button class="btn btn-ghost btn-sm" data-action="' + (isBlockedPeer(c.peer) ? 'unblock' : 'block-peer') + '" data-id="' + esc(c.peer) + '">' + (isBlockedPeer(c.peer) ? '已拉黑 · 解除' : '拉黑') + '</button>'
          : '') +
      '</div>' + notice + renderPanel(c) +
      '<div class="msgs">' + (msgs || '<p class="empty">还没有消息，说第一句吧。</p>') + '</div>' +
      '<div class="composer-wrap">' + replyBar + mentionBar + tools +
      '<div class="composer"><input id="msg-input" maxlength="200" placeholder="以 ' + esc(nameOf(currentActor())) + ' 的身份说点什么' + (c.cloud ? '（在线）' : '（仅本机演示）') + '" autocomplete="off">' +
        '<button class="btn btn-primary btn-sm" data-action="send" data-id="' + c.id + '">发送</button></div></div>' +
      '</main>';
  }

  function renderFriend() {
    var c = findContact(ui.id);
    if (!c) return '<main class="page"><p class="empty">这位共建者不存在或尚未添加为好友。</p></main>';
    var groups = state.chat.chats.filter(function (ch) { return ch.type === 'group' && ch.members.indexOf(c.id) >= 0; })
      .map(function (ch) { return '<li>' + esc(ch.name) + '</li>'; }).join('') || '<li class="muted">暂无共同群聊</li>';
    var posts = state.chat.moments.filter(function (m) { return m.author === c.name; }).map(function (m) {
      return '<div class="mini-post"><p>' + esc(m.text) + '</p><span class="muted small">' + esc(kit.fmtDate(m.at)) + ' · ♥ ' + m.likes.length + '</span></div>';
    }).join('') || '<p class="empty">还没有发布过动态。</p>';
    return '<main class="page"><button class="back-btn" data-action="chat-tab" data-tab="contacts">← 通讯录</button>' +
      '<section class="card block profile-card">' + avatar(c.name, 'lg') + '<h1>' + esc(c.name) + '</h1>' +
        '<p class="muted">' + esc(c.note) + ' · ' + esc(c.tag) + '</p>' +
        '<div class="profile-actions"><button class="btn btn-primary btn-sm" data-action="start-chat" data-id="' + c.id + '">发消息</button></div></section>' +
      '<section class="card block"><h2 class="block-title">共同群聊</h2><ul class="rule-bullets">' + groups + '</ul></section>' +
      '<section class="card block"><h2 class="block-title">TA 的动态</h2>' + posts + '</section></main>';
  }

  /* ---------- 议事模块 ---------- */

  function renderCouncil() {
    var list = state.council.proposals.slice().sort(function (a, b) {
      var order = { vote: 0, discuss: 1, closed: 2 };
      if (order[a.phase] !== order[b.phase]) return order[a.phase] - order[b.phase];
      return b.createdAt - a.createdAt;
    });
    if (ui.councilFilter !== 'all') list = list.filter(function (p) { return p.category === ui.councilFilter; });
    var chips = '<div class="chip-row"><button class="chip' + (ui.councilFilter === 'all' ? ' active' : '') + '" data-action="council-filter" data-filter="all">全部</button>' +
      Object.keys(CATS).map(function (k) {
        return '<button class="chip' + (ui.councilFilter === k ? ' active' : '') + '" data-action="council-filter" data-filter="' + k + '">' + esc(CATS[k].label) + '</button>';
      }).join('') + '</div>';
    var cards = list.map(function (p) {
      var meta = STATUS[statusOf(p)] || STATUS.discuss;
      var t = tally(p);
      var wf = Math.round(p.votes['for'] / Math.max(t.total, 1) * 100);
      var wa = Math.round(p.votes.against / Math.max(t.total, 1) * 100);
      var kind = kindOf(p);
      return '<article class="card proposal-card" data-action="open-proposal" data-id="' + p.id + '">' +
        '<div class="card-top"><span class="pill pill-' + meta.cls + '">' + esc(meta.label) + '</span>' +
          '<span class="cat-tag">' + esc(CATS[p.category].label) + '</span>' +
          '<span class="deadline">' + esc(deadlineText(p)) + '</span></div>' +
        '<div class="tag-row"><span class="track-tag track-' + kind + '">' + esc(TRACKS[kind].label) + '</span>' +
          (voteBlocked(p) ? '<span class="warn-tag">异议待回应</span>' : '') + trialBadge(p) + '</div>' +
        '<h3>' + esc(p.title) + '</h3>' +
        '<p class="byline">' + esc(p.author) + ' · ' + esc(kit.fmtDate(p.createdAt)) + ' · 讨论 ' + (isOnline() ? (p.commentCount || 0) : ((state.council.comments[p.id] || []).length)) + ' 条</p>' +
        (p.phase !== 'discuss' ? '<div class="bar"><i class="bar-for" style="width:' + wf + '%"></i><i class="bar-against" style="width:' + wa + '%"></i></div>' +
          '<div class="bar-legend"><span>赞成 ' + p.votes['for'] + '</span><span>反对 ' + p.votes.against + '</span><span>弃权 ' + p.votes.abstain + '</span></div>' : '') +
        '</article>';
    }).join('') || '<p class="empty">这个类别下还没有提案。</p>';

    return '<main class="page">' +
      '<div class="page-head"><h1>议事</h1><p>公开提案、公开讨论、一人一票；贡献多少不增加表决票数。投票定取舍，证据定事实，记分定发言权；试点到期自动失效。' + (isOnline() ? '当前参与成员 ' + (state.council.activeParticipants || 0) + ' 人。' : '') + '</p></div>' +
      (isOnline()
        ? '<div class="notice">在线模式：提案、讨论与表决由服务端统一记录；<b>一人一票</b>按账号唯一计票，同一账号重复投票只更新自己的选择。</div>'
        : '') +
      '<div class="chip-row">' + chips + '<button class="btn btn-primary btn-sm push-right" data-action="nav" data-page="proposal-new">发起提案</button></div>' +
      '<div class="list">' + cards + '</div>' +
      '</main>';
  }

  function renderProposal() {
    var p = findProposal(ui.id);
    if (!p) return '<main class="page"><p class="empty">提案不存在。</p></main>';
    var st = statusOf(p);
    var meta = STATUS[st] || STATUS.discuss;
    var cat = CATS[p.category];
    var t = tally(p);
    var myVote = voteOf(p);
    if (isOnline() && !(state.council.opened && state.council.opened[p.id])) {
      setTimeout(function () { cloudLoadProposal(p.id); }, 0);
      return '<main class="page detail"><button class="back-btn" data-action="nav" data-page="council">← 议事</button>' +
        '<div class="card detail-card"><h1>' + esc(p.title) + '</h1><p class="muted">正在从服务端加载提案与讨论…</p></div></main>';
    }
    var comments = state.council.comments[p.id] || [];
    var kind = kindOf(p);
    var blocked = voteBlocked(p);
    var commentHtml = comments.map(function (c) {
      return '<div class="comment"><div class="comment-head"><b>' + esc(c.author) + '</b><span>' + esc(kit.fmtDate(c.at)) + '</span></div><p>' + esc(c.text) + '</p></div>';
    }).join('') || '<p class="empty">还没有讨论，来说第一句。</p>';

    var blockNotice = blocked
      ? '<div class="objection-block">存在 ' + pendingObjections(p).length + ' 项未回应的门槛异议，提案人须先逐条回应，才能' +
        (p.phase === 'vote' ? '继续表决' : '进入表决') + '。</div>'
      : '';

    var votePanel = '';
    if (p.category === 'tech') {
      votePanel = '<section class="card block"><h2 class="block-title">评审方式</h2><p class="muted">属可逆技术选择，由维护者评审决定，不进入社区表决。你可以在下方讨论区提出技术意见。</p></section>';
    } else if (p.category === 'params') {
      votePanel = '<section class="card block"><h2 class="block-title">意见征集（非决议）</h2>' +
        '<p class="muted">分配参数不能靠投票决定：须先出公平性报告，经公开讨论并由正式组织依章程决定。这里的表态只作为意见汇总。</p>' +
        (p.phase === 'closed' ? '' : '<div class="vote-row">' + voteButtons(p, myVote) + '</div>') +
        '<p class="muted small">当前意见：赞成 ' + p.votes['for'] + ' · 反对 ' + p.votes.against + ' · 弃权 ' + p.votes.abstain + '</p></section>';
    } else if (p.phase === 'discuss') {
      votePanel = '<section class="card block"><h2 class="block-title">讨论阶段</h2><p class="muted">普通提案至少公开讨论 7 个自然日，涉及社区规则至少 14 天；讨论结束后由维护者确认是否进入表决。</p>' +
        blockNotice +
        (needsMetric(p) && !p.metric ? '<div class="objection-block">缺少可证伪指标与复算方式：只能继续讨论，不进入表决。</div>' : '') +
        (needsScope(p) && !p.scope ? '<div class="objection-block">缺少受影响范围与替代选项：须补充后再进入表决。</div>' : '') +
        '<button class="btn btn-ghost btn-sm" data-action="start-vote" data-id="' + p.id + '">' + (isOnline() ? '' : '演示：') + '模拟维护者初审通过 → 进入表决</button></section>';
    } else {
      var wf = Math.round(p.votes['for'] / Math.max(t.total, 1) * 100);
      var wa = Math.round(p.votes.against / Math.max(t.total, 1) * 100);
      var outcomeMsg = st === 'passed' ? '试运行结论仅作社区记录，不构成法定表决。'
        : (st === 'review' ? '试点到期，自动转入复核；继续须重新确认，不达标则回滚。' : '试运行结论仅作社区记录，不构成法定表决。');
      votePanel = '<section class="card block"><h2 class="block-title">' + (p.phase === 'vote' ? '表决中' : '表决结果') + '</h2>' +
        '<p class="muted">' + (p.category === 'rule' ? '社区规则：有效票 2/3 赞成，且赞成不少于 7 票。' : '普通决议：有效票简单多数，且赞成不少于 5 票。') +
        ' 参与人数须不少于近 30 日实质参与者的 20%（当前 ' + t.minVoters + ' 人）。一人一票，可改票，弃权不计入赞成或反对。</p>' +
        blockNotice +
        (p.phase === 'vote' ? '<div class="vote-row">' + voteButtons(p, myVote, blocked) + '</div>' : '') +
        '<div class="bar"><i class="bar-for" style="width:' + wf + '%"></i><i class="bar-against" style="width:' + wa + '%"></i></div>' +
        '<div class="bar-legend"><span>赞成 ' + p.votes['for'] + '</span><span>反对 ' + p.votes.against + '</span><span>弃权 ' + p.votes.abstain + '</span></div>' +
        '<div class="progress">' +
          progRow('赞成票', p.votes['for'] + ' / 至少 ' + t.minFor, t.forOk) +
          progRow('参与人数', t.total + ' / 至少 ' + t.minVoters, t.votersOk) +
          progRow('赞成率（有效票）', Math.round(t.ratio * 100) + '% / 需要 ' + Math.round(t.ratioNeeded * 100) + '%', t.ratioOk) +
        '</div>' +
        (p.phase === 'vote' ? '<button class="btn btn-ghost btn-sm' + (blocked ? ' is-disabled' : '') + '"' + (blocked ? ' disabled' : '') + ' data-action="close-proposal" data-id="' + p.id + '">' + (isOnline() ? '' : '演示：') + '模拟截止计票</button>' : '') +
        (p.phase === 'closed' ? '<div class="outcome outcome-' + meta.cls + '"><strong>' + esc(meta.label) + '</strong><p>' + esc(outcomeMsg) + '</p></div>' : '') +
        '</section>';
    }

    var metricHint = needsMetric(p) ? '（本轨道必填）' : '';
    var scopeHint = needsScope(p) ? '（本轨道必填）' : '';

    return '<main class="page detail">' +
      '<button class="back-btn" data-action="nav" data-page="council">← 议事</button>' +
      '<div class="card detail-card">' +
        '<div class="card-top"><span class="pill pill-' + meta.cls + '">' + esc(meta.label) + '</span><span class="cat-tag">' + esc(cat.label) + '</span><span class="deadline">' + esc(deadlineText(p)) + '</span></div>' +
        '<div class="tag-row"><span class="track-tag track-' + kind + '">' + esc(TRACKS[kind].label) + '</span>' +
          '<span class="track-note">' + esc(TRACKS[kind].note) + '</span>' + trialBadge(p) + '</div>' +
        '<h1>' + esc(p.title) + '</h1><p class="byline">提案人 ' + esc(p.author) + ' · ' + esc(kit.fmtDate(p.createdAt)) + '</p>' +
        '<p class="cat-desc">' + esc(TRACKS[kind].desc) + '</p>' +
        field('要解决的问题', p.problem) + field('目标与方案', p.solution) + field('影响、风险与对策', p.risk) + field('如何判断效果、何时复盘', p.review) +
        fieldBox('可证伪指标与复算方式' + metricHint, p.metric, needsMetric(p) ? '未填写：只能作为讨论，不进入表决。' : '未填写（可选）。') +
        (needsScope(p) || p.scope ? fieldBox('受影响范围与替代选项' + scopeHint, p.scope, '未填写：求同轨须说明谁受影响、有哪些替代选项。') : '') +
        fieldBox('回滚触发条件', p.rollback, '未填写：默认按「复核不达标即回滚并重新公开讨论」。') +
        pilotHtml(p) +
      '</div>' + votePanel +
      renderObjections(p) + renderForecasts(p) +
      '<section class="card block"><h2 class="block-title">讨论（' + comments.length + '）</h2><div class="comments">' + commentHtml + '</div>' +
        '<div class="comment-form"><textarea id="comment-input" rows="2" maxlength="240" placeholder="说说你的理由：支持、反对，或者一个被忽略的风险"></textarea>' +
        '<button class="btn btn-primary btn-sm" data-action="comment-proposal" data-id="' + p.id + '">发表（贡献 +1 预演）</button></div></section>' +
      '</main>';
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
        ? '<button class="btn btn-ghost btn-xs" data-action="endorse-objection" data-id="' + p.id + '" data-oid="' + o.id + '">附议</button>' : '';
      var respForm = (met && !answered && p.phase !== 'closed')
        ? '<div class="objection-resp-form"><textarea id="resp-' + o.id + '" rows="2" maxlength="200" placeholder="逐条回应：接受哪部分、为什么不接受、依据是什么"></textarea>' +
          '<button class="btn btn-primary btn-xs" data-action="respond-objection" data-id="' + p.id + '" data-oid="' + o.id + '">提案人回应（贡献 +1 预演）</button></div>' : '';
      return '<div class="objection-row' + (met && !answered ? ' is-pending' : '') + '">' +
        '<div class="objection-head"><b>' + esc(o.author) + '</b>' + stateTag +
          '<span class="obj-endorse">附议 ' + endorses.length + ' / 门槛 ' + th + '</span>' + endorseBtn + '</div>' +
        '<p>' + esc(o.text) + '</p>' + respHtml + respForm + '</div>';
    }).join('') || '<p class="empty">还没有人提出异议。少数派意见与回应会一并留档，不因表决结果删除。</p>';
    var form = p.phase === 'closed'
      ? '<p class="muted small">提案已截止，异议与回应继续留档可查。</p>'
      : '<div class="comment-form"><textarea id="objection-input" rows="2" maxlength="200" placeholder="提出实质性异议：具体理由与依据（达到门槛且未回应前，不得表决）"></textarea>' +
        '<button class="btn btn-ghost btn-sm" data-action="add-objection" data-id="' + p.id + '">提出异议（贡献 +1 预演）</button></div>';
    return '<section class="card block"><h2 class="block-title">少数派意见与回应（' + (p.minorityOpinions || []).length + '）</h2>' +
      '<p class="muted small">实质性异议门槛：有效参与者 5%（当前 ' + state.council.activeParticipants + ' 人 → 至少 ' + th + ' 人附议）。达到门槛的异议，提案人须逐条回应；未回应前不得进入或继续表决。异议不因结果被删除，也不因提出异议被处罚。</p>' +
      '<div class="objection-list">' + list + '</div>' + form + '</section>';
  }

  function renderForecasts(p) {
    var list = (p.forecasts || []).map(function (f) {
      return '<li><b>' + esc(f.actor) + '</b><span>' + esc(f.claim) + '</span><em>' + esc(kit.fmtDate(f.at)) + '</em></li>';
    }).join('') || '<li class="muted">还没有人事前登记判断。</li>';
    var form = p.phase === 'closed' ? '' :
      '<div class="comment-form"><textarea id="forecast-input" rows="2" maxlength="120" placeholder="事前写下可证伪的判断，例如：试点 30 天内 X 指标低于 Y"></textarea>' +
      '<button class="btn btn-ghost btn-sm" data-action="add-forecast" data-id="' + p.id + '">登记判断（贡献 +1 预演）</button></div>';
    return '<section class="card block"><h2 class="block-title">事前判断登记（记分定发言权，不加票）</h2>' +
      '<p class="muted small">到期按公开指标校准，命中率与校准度只兑换「被咨询、优先发言、复核候选」的机会，绝不增加表决票；不参与记分也不影响分账资格。</p>' +
      '<ul class="forecast-list">' + list + '</ul>' + form + '</section>';
  }

  function voteButtons(p, myVote, disabled) {
    return [{ key: 'for', label: '赞成' }, { key: 'against', label: '反对' }, { key: 'abstain', label: '弃权' }].map(function (o) {
      var on = myVote === o.key ? ' on on-' + o.key : '';
      return '<button class="vote-btn' + on + (disabled ? ' is-disabled' : '') + '"' + (disabled ? ' disabled' : '') + ' data-action="vote" data-id="' + p.id + '" data-vote="' + o.key + '">' + o.label + (myVote === o.key ? ' ✓' : '') + '</button>';
    }).join('');
  }
  function progRow(label, value, ok) {
    return '<div class="prog-row"><span>' + esc(label) + '</span><b class="' + (ok ? 'ok' : '') + '">' + esc(value) + ' ' + (ok ? '✓' : '') + '</b></div>';
  }
  function field(title, text) { return '<div class="field"><h4>' + esc(title) + '</h4><p>' + esc(text) + '</p></div>'; }

  function renderProposalNew() {
    var opts = Object.keys(CATS).map(function (k) {
      return '<option value="' + k + '">' + esc(CATS[k].label) + ' — ' + esc(CATS[k].desc) + '</option>';
    }).join('');
    return '<main class="page"><button class="back-btn" data-action="nav" data-page="council">← 议事</button>' +
      '<div class="page-head"><h1>发起提案</h1><p>提案应包含：问题与现状、目标与方案、影响与风险、如何复盘，以及本轨道必填的分轨字段。发起后进入讨论阶段（贡献 +3 预演）。</p></div>' +
      '<section class="card block form">' +
        '<label>标题<input id="f-title" maxlength="60" placeholder="一句话说清要解决什么"></label>' +
        '<label>类别（决定轨道）<select id="f-cat">' + opts + '</select></label>' +
        '<p class="muted small">轨道：产品方向 = 先求真再求同；社区规则 / 分配参数 = 求同轨（投票定取舍）；技术实现 = 求真轨（证据定事实）。</p>' +
        '<label>要解决的问题<textarea id="f-problem" rows="3" maxlength="400" placeholder="现状是什么、证据是什么"></textarea></label>' +
        '<label>目标与方案<textarea id="f-solution" rows="3" maxlength="400" placeholder="想达到什么、怎么做"></textarea></label>' +
        '<label>影响、风险与对策<textarea id="f-risk" rows="2" maxlength="300" placeholder="谁受影响、可能出什么问题、怎么兜底"></textarea></label>' +
        '<label>如何判断效果、何时复盘<textarea id="f-review" rows="2" maxlength="300" placeholder="看哪几个数、多久复盘一次"></textarea></label>' +
        '<label>可证伪指标与复算方式（事实类 / 混合类必填）<textarea id="f-metric" rows="2" maxlength="300" placeholder="例如：试点 30 天内 Y 指标低于 X，数据从哪来、怎么复算"></textarea></label>' +
        '<label>受影响范围与替代选项（价值类必填）<textarea id="f-scope" rows="2" maxlength="300" placeholder="谁会受影响、有哪些替代选项、是否触及权利底线"></textarea></label>' +
        '<label>试点天数（通过后到期自动失效；留空默认 30 天，规则类 60 天）<input id="f-trial" type="number" min="1" max="365" placeholder="30"></label>' +
        '<label>回滚触发条件<textarea id="f-rollback" rows="2" maxlength="200" placeholder="什么情况下自动回滚或转入复核"></textarea></label>' +
        '<button class="btn btn-primary" data-action="submit-proposal">提交提案</button>' +
        '<p class="muted small">提案不越过项目红线：不发币、不搞多级分销、不设资金池、不碰税务红线；涉及分配参数、成员权利、真实资金的提案只作建议，须经合规评估。事实类 / 混合类缺可证伪指标只能讨论，不进入表决。</p>' +
      '</section></main>';
  }

  /* ---------- 透明账本页 ---------- */

  var TAX_DECL = '<strong>依法纳税声明：</strong>本账本的实际到账口径为<b>税后</b>金额，即已扣除依法代扣代缴的国家税收；代扣税款通过独立 <code>TAX_REMITTANCE</code> 指令全额缴入国家财政，平台不截留、不抵扣、不返还，不做任何税收优惠安排。我们坚持依法纳税，<b>永远支持国家发展</b>与社会建设。';

  function renderLedger() {
    var res = computeLedger();
    var sim = res.sim;
    var gross = sim.gross;
    var devFund = gross * 0.20;
    var ops = gross * 0.15;
    var pool = sim.distributable;
    var fair = res.fairness;

    var presets = [10000, 50000, 100000, 200000].map(function (v) {
      return '<button class="chip' + (state.ledger.gross === v ? ' active' : '') + '" data-action="ledger-preset" data-amount="' + v + '">' + (v / 10000) + ' 万</button>';
    }).join('');

    var water = [
      { label: '发展基金 20%', amount: devFund, note: '其中永续共创基金 10%；开发与参与共建者的报酬从这里列支，不占参与者分账池。', cls: 'wf-dev' },
      { label: '运营成本 15%', amount: ops, note: '基础设施、合规与人力。', cls: 'wf-ops' },
      { label: '参与者分账池 65%', amount: pool, note: '参与者 = 使用平台的用户（消费者、分享者、验证者等），不是开发者或共建团队；池内按「保底 30% + 贡献 70%」分配。', cls: 'wf-pool' }
    ].map(function (r) {
      return '<div class="water-row"><div class="water-head"><span>' + esc(r.label) + '</span><b>' + money(r.amount) + '</b></div>' +
        '<div class="water-bar"><i class="' + r.cls + '" style="width:' + (gross > 0 ? Math.round(r.amount / gross * 100) : 0) + '%"></i></div>' +
        '<p class="water-note">' + esc(r.note) + '</p></div>';
    }).join('');

    var rows = res.rows.slice(0, 8).map(function (r, i) {
      return '<div class="payout-row"><div class="payout-main"><div class="payout-name"><b>' + (i + 1) + '. ' + esc(r.name) + '</b>' +
        (r.capped ? '<span class="cap-badge">封顶 3%</span>' : '') + '</div>' +
        '<span class="payout-role">' + esc(r.role) + ' · 贡献分值 ' + r.score.toFixed(1) + '</span></div>' +
        '<div class="payout-weight"><b>' + pct(r.weight) + '</b><span>保底 ' + pct(r.guarantee) + ' + 贡献 ' + pct(r.merit) + '</span></div>' +
        '<div class="payout-money"><b>' + money(r.amount) + '</b><span>代扣 ' + money(r.withheld) + ' · 税后 ' + money(r.net) + '</span></div></div>';
    }).join('');

    return '<main class="page">' +
      '<button class="back-btn" data-action="nav" data-page="home">← 返回首页</button>' +
      '<div class="page-head"><h1>透明账本</h1><p>每一笔分账，都能自己算一遍：毛收入拆分、保底 30% + 贡献 70% + 单人 3% 封顶。所有金额为预演（税前），不代表任何收益承诺。</p></div>' +
      '<section class="tax-decl">' + TAX_DECL + '</section>' +
      '<section class="card block ledger-control">' +
        '<label class="small muted">当期毛收入（元）</label>' +
        '<div class="gross-row"><input id="f-gross" type="number" min="1" step="1000" value="' + state.ledger.gross + '" inputmode="numeric">' +
          '<button class="btn btn-primary btn-sm" data-action="set-gross">重算</button></div>' +
        '<div class="chip-row">' + presets + '</div>' +
        '<div class="seg-row">' +
          '<button class="seg' + (state.ledger.scenario === 'normal' ? ' active' : '') + '" data-action="ledger-scenario" data-scenario="normal">正常情景</button>' +
          '<button class="seg' + (state.ledger.scenario === 'super' ? ' active' : '') + '" data-action="ledger-scenario" data-scenario="super">超级贡献者（第一名 ×10）</button>' +
        '</div>' +
      '</section>' +
      '<section class="card block"><h2 class="block-title">毛收入去向（模拟）</h2>' + water + '</section>' +
      '<section class="card block"><h2 class="block-title">公平性预览</h2><div class="stat-grid">' +
        stat(fair.participants || 0, '有效参与人数') + stat(fair.cappedCount || 0, '触顶（3%）人数') +
        stat(pct(fair.maxWeight || 0), '最高权重') + stat(pct(fair.minWeight || 0), '最低权重') +
        stat((fair.spread ? Number(fair.spread).toFixed(2) : '—') + ' 倍', '最大/最小差距') +
        stat(pct(fair.poolUtilization || 0), '权重合计') +
      '</div><p class="muted small">当前为模拟模式（未配置真实税率，代扣显示 0），但税务义务不为零；真实运行时按法域税率由持牌通道代扣代缴。</p></section>' +
      '<section class="card block"><h2 class="block-title">分账明细（前 8 名 · 共 ' + res.rows.length + ' 人）</h2>' + rows +
        '<p class="muted small">代扣国家税收合计 ' + money(res.totalWithheld) + ' · 税后合计（已扣国家税收）' + money(res.totalNet) + '</p></section>' +
      '</main>';
  }
  function stat(v, label) { return '<div class="stat"><b>' + esc(v) + '</b><span>' + esc(label) + '</span></div>'; }

  /* ---------- 共盈集市（P2：商家 / 商品 / 订单 / 支付） ---------- */

  var ORDER_STATUS = { pending_payment: '待支付', paid: '已支付 · 待发货', shipped: '已发货 · 待收货', completed: '已完成', cancelled: '已取消', refunded: '已退款' };
  var MERCHANT_STATUS = { pending: '审核中', approved: '已通过', rejected: '未通过' };
  var MERCHANT_CATS = ['小店零售', '餐饮生鲜', '手作文创', '生活服务', '其他'];

  function isBlockedPeer(userId) {
    return (state.market.blocks || []).some(function (b) { return b.userId === userId; });
  }

  function onlineOnlyPage(title, hint) {
    return '<main class="page"><button class="back-btn" data-action="nav" data-page="life">← 返回</button>' +
      '<div class="page-head"><h1>' + esc(title) + '</h1></div>' +
      '<section class="card block"><p class="muted small">' + esc(hint || '共盈集市（商家入驻、商品、订单、支付）需要连接在线服务：所有交易记录都由服务端保存并受审核后台监督。离线演示模式下不能下单。') + '</p>' +
      '<div class="btn-row"><button class="btn btn-primary btn-sm" data-action="nav" data-page="me">去「我的 → 在线服务」连接</button></div></section></main>';
  }

  function renderMarket() {
    if (!isOnline()) return onlineOnlyPage('共盈集市');
    var mk = state.market || defaultMarket();
    var payInfo = mk.paymentInfo;
    var payNote = payInfo && payInfo.mock
      ? '<div class="notice">当前为<b>模拟支付测试通道</b>：下单、支付、发货、收货、退款流程完整，但<b>不产生任何真实扣款</b>。正式收款需接入持牌支付机构的网关（webhook 通道）。</div>'
      : '<div class="notice">支付通道：' + esc((payInfo && payInfo.label) || '持牌支付网关') + '（由持牌机构完成收单与清算）。</div>';
    var cards = (mk.products || []).map(function (p) {
      return '<article class="card exp-card" data-action="open-product" data-id="' + esc(p.productId) + '">' +
        '<div class="exp-head"><b>' + esc(p.name) + '</b><span class="shop-tag">' + esc(p.merchantName) + '</span><time>' + esc(yuanFmt(p.priceCents)) + '</time></div>' +
        '<p class="exp-text">' + esc(p.description || '（商家未填写介绍）') + '</p>' +
        '<div class="exp-foot"><div class="tag-row"><span class="mini-tag">库存 ' + p.stock + ' ' + esc(p.unit || '件') + '</span><span class="mini-tag">' + esc(p.category || '其他') + '</span></div>' +
        '<span class="muted small">查看并下单 →</span></div></article>';
    }).join('') || '<p class="empty">还没有商家上架商品。成为第一个入驻的商家吧。</p>';
    return '<main class="page"><button class="back-btn" data-action="nav" data-page="life">← 返回生活</button>' +
      '<div class="page-head"><h1>共盈集市</h1><p>社区小店的商品在这里上架与下单：商家入驻需管理员人工审核，商品与订单全程留痕，支持举报与拉黑。</p></div>' +
      payNote +
      '<div class="btn-row"><button class="btn btn-ghost btn-sm" data-action="nav" data-page="orders">我的订单（' + (mk.orders || []).length + '）</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="nav" data-page="merchant">商家中心</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="nav" data-page="safety">安全中心</button></div>' +
      '<div class="list">' + cards + '</div></main>';
  }

  function renderProduct() {
    if (!isOnline()) return onlineOnlyPage('商品');
    var mk = state.market || defaultMarket();
    var p = (mk.products || []).filter(function (x) { return x.productId === ui.id; })[0];
    if (!p) return '<main class="page"><button class="back-btn" data-action="nav" data-page="market">← 集市</button><p class="empty">商品不存在或已下架。</p></main>';
    var soldOut = !(p.stock > 0);
    return '<main class="page"><button class="back-btn" data-action="nav" data-page="market">← 集市</button>' +
      '<section class="card block"><div class="card-top"><span class="pill">' + esc(p.merchantName) + '</span><span class="cat-tag">' + esc(p.category || '其他') + '</span></div>' +
      '<h1>' + esc(p.name) + '</h1><p><b>' + esc(yuanFmt(p.priceCents)) + '</b> / ' + esc(p.unit || '件') + ' · 库存 ' + p.stock + '</p>' +
      '<p class="muted">' + esc(p.description || '（商家未填写介绍）') + '</p>' +
      '<div class="btn-row"><button class="btn btn-ghost btn-sm" data-action="report-product" data-id="' + esc(p.productId) + '">举报商品</button></div></section>' +
      (soldOut ? '<section class="card block"><p class="empty">已售罄，看看别的商品吧。</p></section>' :
      '<section class="card block"><h2 class="block-title">下单</h2><div class="form">' +
        '<label>数量<input id="order-qty" inputmode="numeric" maxlength="2" value="1" placeholder="1-99"></label>' +
        '<label>收货人<input id="order-name" maxlength="20" placeholder="收货人姓名" autocomplete="name"></label>' +
        '<label>手机号<input id="order-phone" inputmode="numeric" maxlength="11" placeholder="11 位手机号" autocomplete="tel"></label>' +
        '<label>收货地址<input id="order-address" maxlength="120" placeholder="省市区 + 街道门牌（不少于 5 个字）" autocomplete="street-address"></label>' +
        '<label>备注（可选）<input id="order-note" maxlength="100" placeholder="例如：周末送货"></label>' +
        '<button class="btn btn-primary" data-action="place-order" data-id="' + esc(p.productId) + '">提交订单（' + esc(yuanFmt(p.priceCents)) + ' × 数量）</button>' +
        '<p class="muted small">下单后可在「我的订单」里支付；支付为 mock 测试通道时不产生真实扣款。收货信息仅用于本单履约，由商家与平台管理员可见。</p>' +
      '</div></section>') + '</main>';
  }

  function orderCard(o, asMerchant) {
    var status = ORDER_STATUS[o.status] || o.status;
    var items = (o.items || []).map(function (it) { return esc(it.name) + ' × ' + it.qty + '（' + esc(yuanFmt(it.subtotalCents)) + '）'; }).join('；');
    var pay = state.market.payments[o.orderId];
    var btns = '';
    if (!asMerchant) {
      if (o.status === 'pending_payment') {
        btns += '<button class="btn btn-primary btn-sm" data-action="pay-order" data-id="' + esc(o.orderId) + '">去支付</button>';
        if (pay && pay.mode === 'mock') btns += '<button class="btn btn-primary btn-sm" data-action="mock-confirm" data-id="' + esc(o.orderId) + '">确认模拟支付（测试通道）</button>';
        btns += '<button class="btn btn-ghost btn-sm" data-action="cancel-order" data-id="' + esc(o.orderId) + '">取消订单</button>';
      }
      if (o.status === 'shipped') btns += '<button class="btn btn-primary btn-sm" data-action="confirm-order" data-id="' + esc(o.orderId) + '">确认收货</button>';
    } else {
      if (o.status === 'paid') {
        btns += '<input id="ship-tracking-' + esc(o.orderId) + '" maxlength="60" placeholder="物流单号（可选）" class="inline-input">' +
          '<button class="btn btn-primary btn-sm" data-action="ship-order" data-id="' + esc(o.orderId) + '">发货</button>';
      }
      if (o.status === 'paid' || o.status === 'shipped') btns += '<button class="btn btn-ghost btn-sm" data-action="refund-order" data-id="' + esc(o.orderId) + '">退款（测试通道原路退回）</button>';
    }
    return '<article class="card block"><div class="card-top"><span class="pill">' + esc(status) + '</span><span class="deadline">#' + esc(o.orderId) + '</span></div>' +
      '<p><b>' + esc(yuanFmt(o.totalCents)) + '</b> · ' + (asMerchant ? '买家 ' + esc(o.buyerName) : '商家 ' + esc(o.merchantName)) + '</p>' +
      '<p class="exp-text">' + items + '</p>' +
      '<p class="muted small">收货：' + esc(o.contact.name) + ' · ' + esc(o.contact.phone) + ' · ' + esc(o.contact.address) + (o.note ? ' · 备注：' + esc(o.note) : '') + '</p>' +
      (o.payment ? '<p class="muted small">支付：' + esc(o.payment.provider === 'mock' ? '模拟支付（测试通道）' : o.payment.provider) + ' · ' + esc(o.payment.status === 'paid' ? '已支付' : '待支付') + (o.payment.transactionId ? ' · 交易号 ' + esc(o.payment.transactionId) : '') + '</p>' : '') +
      (o.tracking ? '<p class="muted small">物流单号：' + esc(o.tracking) + '</p>' : '') +
      (btns ? '<div class="btn-row">' + btns + '</div>' : '') + '</article>';
  }

  function renderOrders() {
    if (!isOnline()) return onlineOnlyPage('我的订单');
    var mk = state.market || defaultMarket();
    var list = (mk.orders || []).map(function (o) { return orderCard(o, false); }).join('') || '<p class="empty">还没有订单。去集市看看有什么吧。</p>';
    return '<main class="page"><button class="back-btn" data-action="nav" data-page="market">← 集市</button>' +
      '<div class="page-head"><h1>我的订单</h1><p>待支付 → 已支付 → 已发货 → 已完成；待支付可取消，已支付可由商家退款。支付走当前配置的支付通道。</p></div>' +
      '<div class="list">' + list + '</div></main>';
  }

  function renderMerchant() {
    if (!isOnline()) return onlineOnlyPage('商家中心');
    var mk = state.market || defaultMarket();
    var m = mk.myMerchant;
    var applyForm = '<section class="card block"><h2 class="block-title">' + (m && m.status === 'rejected' ? '重新提交入驻申请' : '申请成为商家') + '</h2>' +
      (m && m.status === 'rejected' && m.reason ? '<p class="muted small">上次未通过原因：' + esc(m.reason) + '</p>' : '<p class="muted small">提交后由管理员在审核后台人工查看并决定是否通过；通过后才能发布商品。营业执照编号仅登记，不做联网核验。</p>') +
      '<div class="form">' +
      '<label>商家名称<input id="m-name" maxlength="30" placeholder="例如：禾木杂货铺" value="' + esc(m && m.name || '') + '"></label>' +
      '<label>分类<select id="m-category">' + MERCHANT_CATS.map(function (c) { return '<option value="' + c + '"' + (m && m.category === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>' +
      '<label>联系方式（手机或微信号）<input id="m-contact" maxlength="40" placeholder="用于订单履约与管理员联系" value="' + esc(m && m.contact || '') + '"></label>' +
      '<label>简介（可选）<textarea id="m-desc" rows="2" maxlength="300" placeholder="卖什么、在哪里、怎么配送">' + esc(m && m.description || '') + '</textarea></label>' +
      '<label>营业执照编号（可选）<input id="m-license" maxlength="60" placeholder="仅登记，不联网核验" value="' + esc(m && m.license || '') + '"></label>' +
      '<button class="btn btn-primary" data-action="apply-merchant">提交入驻申请</button></div></section>';
    if (!m || m.status === 'rejected') {
      return '<main class="page"><button class="back-btn" data-action="nav" data-page="market">← 集市</button>' +
        '<div class="page-head"><h1>商家中心</h1><p>商家入驻采用人工审核 + 全程留痕：管理员通过后才能上架商品。</p></div>' + applyForm + '</main>';
    }
    if (m.status === 'pending') {
      return '<main class="page"><button class="back-btn" data-action="nav" data-page="market">← 集市</button>' +
        '<div class="page-head"><h1>商家中心</h1></div>' +
        '<section class="card block"><h2 class="block-title">入驻审核中</h2><p>' + esc(m.name) + ' · ' + esc(m.category) + '</p>' +
        '<p class="muted small">管理员会在审核后台看到你的申请（联系方式 ' + esc(m.contact) + '），通过后即可发布商品。</p>' +
        '<button class="btn btn-ghost btn-sm" data-action="cloud-sync">刷新审核状态</button></section></main>';
    }
    var prodForm = '<section class="card block"><h2 class="block-title">发布新商品</h2><div class="form">' +
      '<label>商品名称<input id="p-name" maxlength="40" placeholder="例如：土鸡蛋 30 枚装"></label>' +
      '<label>价格（元）<input id="p-price" inputmode="decimal" maxlength="10" placeholder="例如 15.00"></label>' +
      '<label>库存<input id="p-stock" inputmode="numeric" maxlength="5" placeholder="例如 20"></label>' +
      '<label>单位<input id="p-unit" maxlength="4" placeholder="件 / 盒 / 斤"></label>' +
      '<label>商品介绍（可选）<textarea id="p-desc" rows="2" maxlength="500" placeholder="产地、规格、配送方式"></textarea></label>' +
      '<button class="btn btn-primary" data-action="create-product">上架商品</button></div>' +
      '<p class="muted small">商品名称与介绍会经过敏感词拦截；违规商品可被买家举报并由管理员处理。</p></section>';
    var myProds = (mk.myProducts || []).map(function (p) {
      return '<div class="mini-row"><span>' + esc(p.name) + ' · ' + esc(yuanFmt(p.priceCents)) + ' · 库存 ' + p.stock + ' · ' + (p.status === 'on' ? '在售' : '已下架') + '</span>' +
        '<button class="btn btn-ghost btn-sm" data-action="toggle-product" data-id="' + esc(p.productId) + '">' + (p.status === 'on' ? '下架' : '上架') + '</button></div>';
    }).join('') || '<p class="empty">还没有商品。</p>';
    var sold = (mk.sold || []).map(function (o) { return orderCard(o, true); }).join('') || '<p class="empty">还没有售出订单。</p>';
    return '<main class="page"><button class="back-btn" data-action="nav" data-page="market">← 集市</button>' +
      '<div class="page-head"><h1>商家中心</h1><p>' + esc(m.name) + ' · ' + esc(m.category) + ' · 已通过审核</p></div>' +
      '<div class="btn-row"><button class="btn btn-ghost btn-sm" data-action="nav" data-page="orders">我买到的</button><button class="btn btn-ghost btn-sm" data-action="cloud-sync">刷新</button></div>' +
      prodForm +
      '<section class="card block"><h2 class="block-title">我的商品（' + (mk.myProducts || []).length + '）</h2>' + myProds + '</section>' +
      '<section class="card block"><h2 class="block-title">售出订单（' + (mk.sold || []).length + '）</h2>' + sold + '</section></main>';
  }

  function renderSafety() {
    if (!isOnline()) return onlineOnlyPage('安全中心', '安全中心（拉黑名单、我的举报）与在线账号绑定，连接在线服务并登录后可用。敏感词拦截由服务端统一执行。');
    var mk = state.market || defaultMarket();
    var blocks = (mk.blocks || []).map(function (b) {
      return '<div class="mini-row"><span>已拉黑：' + esc(b.name) + '（ID ' + esc(b.userId) + '）</span>' +
        '<button class="btn btn-ghost btn-sm" data-action="unblock" data-id="' + esc(b.userId) + '">解除</button></div>';
    }).join('') || '<p class="empty">没有拉黑的用户。在私聊页右上角可以拉黑对方：拉黑后双方都不能互发消息。</p>';
    var reps = (mk.reports || []).map(function (r) {
      var label = r.status === 'pending' ? '待处理' : (r.status === 'resolved' ? '已处理' : '已驳回');
      return '<div class="mini-row"><span>' + esc(r.reason) + ' · ' + esc(r.targetType === 'message' ? '消息' : (r.targetType === 'product' ? '商品' : (r.targetType === 'user' ? '用户' : '体验'))) + ' · ' + esc(kit.fmtDate(r.createdAt)) + '</span><em>' + esc(label) + '</em></div>';
    }).join('') || '<p class="empty">你还没有提交过举报。聊天消息和商品页都有「举报」入口。</p>';
    return '<main class="page"><button class="back-btn" data-action="nav" data-page="me">← 返回</button>' +
      '<div class="page-head"><h1>安全中心</h1><p>遇到广告、辱骂、诈骗或违规商品：先拉黑 / 举报，管理员会在审核后台人工查看并处理（可下架消息、封禁账号、驳回或通过商家入驻）。</p></div>' +
      '<section class="card block"><h2 class="block-title">拉黑名单（' + (mk.blocks || []).length + '）</h2>' + blocks + '</section>' +
      '<section class="card block"><h2 class="block-title">我的举报（' + (mk.reports || []).length + '）</h2>' + reps + '</section>' +
      '<section class="card block"><h2 class="block-title">规则说明</h2><ul class="rule-bullets">' +
        '<li>服务端对消息、群公告、商品、商家入驻、订单备注统一做敏感词拦截，命中会直接拒收并提示；</li>' +
        '<li>审核后台由管理员凭口令访问（/admin.html），所有处置写入审计日志；</li>' +
        '<li>本平台仍处于原型阶段：不含实名认证，处置能力为最小可用版本。</li></ul></section></main>';
  }

  /* ---------- 我的 ---------- */

  function renderCloudCard() {
    var html = '<section class="card block"><h2 class="block-title">在线服务（P1 · 真实多人）</h2>';
    if (isOnline()) {
      html += '<p class="muted small">已连接：' + esc(cloud.baseUrl || '同源服务') + ' · 账号：<b>' + esc(cloud.user.name) + '</b>（ID ' + esc(myUserId()) + '）</p>' +
        '<p class="muted small">沟通模块的会话、消息、好友已走服务端同步并实时推送（SSE）；生活体验、广场动态、议事与账本仍为本机演示数据。</p>' +
        '<div class="btn-row"><button class="btn btn-ghost btn-sm" data-action="cloud-sync">立即同步</button>' +
        '<button class="btn btn-danger-ghost btn-sm" data-action="cloud-logout">退出在线账号</button></div>';
    } else if (cloud.status === 'connecting') {
      html += '<p class="muted small">正在连接并同步在线数据…</p>';
    } else if (cloud.status === 'need-login') {
      html += '<p class="muted small">已连上服务：' + esc(cloud.baseUrl || '同源服务') + '。登录后可与真实好友跨设备聊天；不登录则继续离线演示。</p>' +
        '<div class="form">' +
        '<label>手机号（短信验证码登录）<input id="cloud-phone" inputmode="numeric" maxlength="11" placeholder="11 位手机号" autocomplete="tel"></label>' +
        '<label>验证码<input id="cloud-code" inputmode="numeric" maxlength="6" placeholder="6 位验证码" autocomplete="one-time-code"></label>' +
        '<div class="btn-row"><button class="btn btn-ghost btn-sm" data-action="cloud-sms-code">发送验证码</button>' +
        '<button class="btn btn-primary btn-sm" data-action="cloud-sms-login">登录</button></div>' +
        '<button class="btn btn-ghost btn-sm" data-action="cloud-device-login">先用设备匿名登录（内测 / 体验）</button>' +
        '<p class="muted small">手机号仅用于登录验证，验证码 5 分钟内有效、60 秒内不可重发；未接入短信通道时验证码显示在提示里（本地开发模式）。</p>' +
        '<button class="btn btn-ghost btn-sm" data-action="cloud-logout">返回离线演示</button>' +
        '</div>';
    } else {
      html += '<p class="muted small">当前为离线演示：数据只在本机。填写自建服务地址（如 127.0.0.1:8787）可切到真实多人模式；同源部署（页面由 im-gateway 托管）时留空即可。</p>' +
        '<div class="form"><label>服务地址<input id="cloud-url" maxlength="200" placeholder="127.0.0.1:8787（同源部署留空；跨域需 https）" value="' + esc(cloud.baseUrl || '') + '"></label>' +
        '<div class="btn-row"><button class="btn btn-primary btn-sm" data-action="cloud-connect">检测并连接</button></div>' +
        (cloud.error ? '<p class="muted small">上次连接失败：' + esc(cloud.error) + '</p>' : '') + '</div>';
    }
    return html + '</section>';
  }

  function renderMe() {
    var a = currentActor();
    var myName = nameOf(a);
    var myExps = state.life.experiences.filter(function (e) { return e.author === myName; });
    var myPosts = state.chat.moments.filter(function (m) { return m.author === myName; });
    var myVotesMap = actorVotes(a);
    var myVotes = Object.keys(myVotesMap).map(function (id) {
      var p = findProposal(id);
      if (!p) return '';
      var label = { 'for': '赞成', against: '反对', abstain: '弃权' }[myVotesMap[id]];
      return '<div class="mini-row"><span>' + esc(p.title) + '</span><em>' + esc(label) + '</em></div>';
    }).join('') || '<p class="empty">还没有参与过表决。</p>';
    var contribHtml = state.contrib.slice(0, 12).map(function (c) {
      return '<div class="mini-row"><span>' + esc(c.text) + '</span><em>+' + c.delta + ' · ' + esc(kit.fmtDate(c.at)) + '</em></div>';
    }).join('') || '<p class="empty">参与生活、沟通、议事或查看账本后会在这里留下记录。</p>';

    return '<main class="page">' +
      '<div class="page-head"><h1>我</h1><p>贡献分是参与记录，不是金额、不可交易、不承诺收益。</p></div>' +
      '<section class="card block profile-card">' + avatar(myName, 'lg') +
        '<h1>' + esc(myName) + '</h1><p class="muted small">' + (a === 'me'
          ? (isOnline()
            ? '在线成员 · 编号 ' + esc(cloud.member ? cloud.member.memberNo : state.memberNo) + (cloud.user.phoneMasked ? ' · 手机 ' + esc(cloud.user.phoneMasked) : '') + ' · 实名认证待接入'
            : '等额成员资格（离线演示编号） · ' + esc(state.memberNo) + ' · 加入于 ' + esc(kit.fmtDate(state.joinedAt)))
          : '演示身份（虚构） · 仅用于本机多身份体验，不代表真实账号') + '</p>' +
        '<div class="profile-actions">' + (a === 'me' ? '<button class="btn btn-ghost btn-sm" data-action="edit-nick">修改昵称</button>' : '') + '</div>' +
        '<div class="stats"><div><b>' + state.score + '</b><span>贡献分（预演）</span></div>' +
          '<div><b>' + myExps.length + '</b><span>我的体验</span></div>' +
          '<div><b>' + myPosts.length + '</b><span>我的动态</span></div></div>' +
      '</section>' +
      renderCloudCard() +
      '<section class="card block"><h2 class="block-title">身份切换（本机多身份模拟）</h2>' +
        (isOnline()
          ? '<p class="muted small">当前使用在线账号，不支持切换演示身份。如需体验本机多身份模拟，请先在「在线服务」里退出在线账号。</p>'
          : '<p class="muted small">同一台设备上模拟多位共建者：切换后，你发的消息以该身份署名，沟通视角与表决记录也随之切换（表决按身份分别记账，每人一票）。再开一个标签页选择另一位身份，两边消息通过 BroadcastChannel / storage 事件实时同步。正式多账号请连接在线服务。</p>' +
            '<div class="identity-list">' + identities().map(function (it) {
              var cur = it.id === a;
              return '<button class="identity-row' + (cur ? ' current' : '') + '" data-action="switch-actor" data-id="' + esc(it.id) + '">' +
                avatar(it.name, 'sm') + '<span class="identity-main"><b>' + esc(it.name) + '</b><span>' + esc(it.note) + '</span></span>' +
                (cur ? '<em class="current-tag">当前</em>' : '<span class="chevron">›</span>') + '</button>';
            }).join('') + '</div>') + '</section>' +
      '<section class="card block"><h2 class="block-title">使用者即所有者</h2>' +
        '<p class="muted small">平台由使用它的人共同拥有：每位实名使用者与参与共建者各获一份等额成员资格（在线登录即自动建档发放成员编号；实名认证待接入），不可转让、不可交易、不承诺收益；一人一票参与治理（在线议事由服务端按账号唯一计票），贡献记录决定贡献分账资格（可能为零）。</p></section>' +
      '<section class="card block"><h2 class="block-title">我的表决</h2>' + myVotes + '</section>' +
      '<section class="card block"><h2 class="block-title">贡献记录</h2>' + contribHtml + '</section>' +
      '<div class="btn-stack">' +
        '<button class="btn btn-ghost" data-action="nav" data-page="market">共盈集市（商品 / 下单）</button>' +
        '<button class="btn btn-ghost" data-action="nav" data-page="orders">我的订单</button>' +
        '<button class="btn btn-ghost" data-action="nav" data-page="merchant">商家中心（入驻 / 商品 / 发货）</button>' +
        '<button class="btn btn-ghost" data-action="nav" data-page="safety">安全中心（拉黑 / 举报）</button>' +
        '<button class="btn btn-ghost" data-action="open-ledger">透明账本</button>' +
        '<button class="btn btn-ghost" data-action="nav" data-page="rules">边界与规则</button>' +
        '<button class="btn btn-ghost" data-action="export-backup">导出备份（JSON）</button>' +
        '<button class="btn btn-ghost" data-action="import-backup">导入备份</button>' +
        '<input type="file" id="backup-file" accept="application/json,.json" class="hidden-file">' +
        '<button class="btn btn-danger-ghost" data-action="reset">重置演示数据</button>' +
      '</div>' +
      '</main>';
  }

  function renderRules() {
    return '<main class="page"><button class="back-btn" data-action="nav" data-page="me">← 返回</button>' +
      '<div class="page-head"><h1>边界与规则</h1><p>共盈计划是一个开源工程原型：先做大生产价值与用户体验，分配合理化是结果，不是出发点。</p></div>' +
      '<section class="card block"><h2 class="block-title">一个 APP、两大生态</h2>' +
        '<ul class="rule-bullets">' +
          '<li>电商生态（生活）直接创造生产价值，是当前优先模块；</li>' +
          '<li>信息生态（沟通）负责连接与商量，加上协同治理（议事）与信任基础设施（透明账本）；</li>' +
          '<li>四个场景原型继续作为单点验证场，统一 APP 只做聚合。</li>' +
        '</ul></section>' +
      '<section class="card block"><h2 class="block-title">平台归谁：使用者即所有者</h2>' +
        '<ul class="rule-bullets">' +
          '<li>平台由使用它的人共同拥有，不是由少数出资者拥有；</li>' +
          '<li>每位实名使用者与参与共建者各获一份等额成员资格（在线登录即建档发放编号，实名认证待接入），一人一票，不按出资或贡献加权票数；</li>' +
          '<li>成员资格不可转让、不可交易、不承诺收益，不构成证券或出资凭证；</li>' +
          '<li>贡献记录决定贡献分账资格：来自当期真实收入、按贡献计算，可能为零。</li>' +
        '</ul></section>' +
      '<section class="card block"><h2 class="block-title">决策分轨：投票定取舍，证据定事实，记分定发言权</h2>' +
        '<ul class="rule-bullets">' +
          '<li>求真轨（事实 / 技术）：不按票数定对错，先给可证伪指标与复算方式，靠数据与复现检验；缺指标只能讨论，不进入表决；</li>' +
          '<li>求同轨（价值 / 分配 / 规则）：一人一票决定要不要做，须写清受影响范围与替代选项；</li>' +
          '<li>先求真再求同（混合提案）：先确定事实、代价与选项集，再投票选方向；不允许用投票宣称某个事实成立；</li>' +
          '<li>判断记分：事前登记、事后校准，只兑换被咨询、优先发言与复核候选，绝不增加表决票；</li>' +
          '<li>少数派意见与可逆试点：达到门槛的异议未回应前不得表决；通过的提案先试点，到期自动失效，到期未延续自动转入「试点复核」，不达标回滚。</li>' +
        '</ul></section>' +
      '<section class="card block"><h2 class="block-title">红线</h2>' +
        '<ul class="rule-bullets">' +
          '<li>不发币、不搞多级分销、不设资金池、不碰税务红线；</li>' +
          '<li>不承诺任何收益，所有金额均为预演（税前）；</li>' +
          '<li>不替代任何现有通讯或电商工具，不做对抗性比较；</li>' +
          '<li>离线演示不收集任何账号信息；在线模式的手机号仅用于登录验证、保存在自建服务端，不写入本机，不读取通讯录；不设广告竞价，不涉及支付、红包或转账。</li>' +
        '</ul></section>' +
      '<section class="card block"><h2 class="block-title">三种运行模式</h2>' +
        '<ul class="rule-bullets">' +
          '<li>离线演示（默认）：纯前端，数据只在本机浏览器，消息不会真正送达；</li>' +
          '<li>在线服务（P1）：在「我的 → 在线服务」连接自建的 im-gateway 后，账号、好友、会话与消息走服务端并实时同步；生活体验、广场动态、议事与账本仍为本机演示；</li>' +
          '<li>原生壳（Android / iOS）：打包同一套页面，离线可用；接入在线服务需要重新打包并开放网络权限。</li>' +
        '</ul>' +
        '<p class="muted">当前仍不含：实名认证、内容审核后台、消息推送、交易与支付。提案表决不构成法定效力；分账仅为模拟预演，不涉及任何真实资金。</p></section>' +
      '</main>';
  }

  /* ---------- 交互 ---------- */

  function handleAction(action, el) {
    var id = el.getAttribute('data-id');

    if (action === 'cloud-connect') { cloudProbe(val('cloud-url'), true); return; }
    if (action === 'cloud-device-login') { cloudDeviceLogin(); return; }
    if (action === 'cloud-sms-code') { cloudSmsCode(); return; }
    if (action === 'cloud-sms-login') { cloudSmsLogin(); return; }
    if (action === 'cloud-logout') { cloudLogout(); return; }
    if (action === 'cloud-sync') {
      if (!isOnline()) { kit.toast('当前不在线'); return; }
      cloudPullAll();
      kit.toast('正在同步…');
      return;
    }
    if (action === 'cloud-add-friend') { cloudAddFriend(); return; }
    if (action === 'cloud-create-group') { cloudCreateGroup(); return; }
    if (action === 'report-msg') { reportMessage(id); return; }
    if (action === 'report-product') { reportProduct(id); return; }
    if (action === 'block-peer') { cloudBlock(id); return; }
    if (action === 'unblock') { cloudUnblock(id); return; }
    if (action === 'open-product') {
      ui.page = 'product'; ui.id = id; render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'place-order') { cloudPlaceOrder(id); return; }
    if (action === 'pay-order') { cloudPayOrder(id); return; }
    if (action === 'mock-confirm') { cloudMockConfirm(id); return; }
    if (action === 'cancel-order') { cloudOrderAction('cancelOrder', id, '已取消订单'); return; }
    if (action === 'confirm-order') { cloudOrderAction('confirmOrder', id, '已确认收货'); return; }
    if (action === 'refund-order') { cloudOrderAction('refundOrder', id, '已退款（测试通道，不产生真实扣款）'); return; }
    if (action === 'ship-order') { cloudShipOrder(id); return; }
    if (action === 'apply-merchant') { cloudApplyMerchant(); return; }
    if (action === 'create-product') { cloudCreateProduct(); return; }
    if (action === 'toggle-product') { cloudToggleProduct(id); return; }
    if (action === 'export-backup') { exportBackup(); return; }
    if (action === 'import-backup') {
      var backupInput = document.getElementById('backup-file');
      if (backupInput && typeof backupInput.click === 'function') backupInput.click();
      else kit.toast('当前环境不支持选择文件');
      return;
    }

    if (action === 'nav') {
      ui.page = el.getAttribute('data-page');
      ui.id = null;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'open-ledger') {
      ui.page = 'ledger';
      ui.id = null;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'useful') { toggleUseful(id); return; }
    if (action === 'life-filter') { ui.lifeFilter = el.getAttribute('data-filter'); render(); return; }
    if (action === 'life-sort') { ui.lifeSort = el.getAttribute('data-sort'); render(); return; }
    if (action === 'submit-exp') { submitExp(); return; }
    if (action === 'chat-tab') {
      ui.page = 'chat';
      ui.chatTab = el.getAttribute('data-tab');
      ui.id = null;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'open-chat') {
      var c = findChat(id);
      if (!c) return;
      markRead(c);
      save();
      ui.page = 'chatroom';
      ui.id = id;
      ui.replyTo = null;
      ui.panel = null;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'send') { sendMessage(id); return; }
    if (action === 'reply') { ui.replyTo = id; render(); return; }
    if (action === 'cancel-reply') { ui.replyTo = null; render(); return; }
    if (action === 'recall') { recallMessage(id); return; }
    if (action === 'mention') { insertMention(id); return; }
    if (action === 'pick-image') {
      var imgInp = document.getElementById('img-file');
      if (imgInp && typeof imgInp.click === 'function') imgInp.click();
      return;
    }
    if (action === 'panel') { ui.panel = el.getAttribute('data-panel') || null; render(); return; }
    if (action === 'submit-chain') { submitChain(id); return; }
    if (action === 'join-chain') { joinChain(id); return; }
    if (action === 'submit-poll') { submitPoll(id); return; }
    if (action === 'vote-poll') { votePoll(id, el.getAttribute('data-opt')); return; }
    if (action === 'submit-notice') { submitNotice(id); return; }
    if (action === 'switch-actor') { switchActor(id); return; }
    if (action === 'open-friend') {
      ui.page = 'friend';
      ui.id = id;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'start-chat') { startDirectChat(id); return; }
    if (action === 'accept') { acceptPending(id); return; }
    if (action === 'add-friend') { addFriend(id); return; }
    if (action === 'like') { toggleLike(id); return; }
    if (action === 'comment-moment') { commentMoment(id); return; }
    if (action === 'post-moment') { postMoment(); return; }
    if (action === 'council-filter') { ui.councilFilter = el.getAttribute('data-filter'); render(); return; }
    if (action === 'open-proposal') {
      ui.page = 'proposal';
      ui.id = id;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'vote') { castVote(id, el.getAttribute('data-vote')); return; }
    if (action === 'comment-proposal') { commentProposal(id); return; }
    if (action === 'close-proposal') { closeProposal(id); return; }
    if (action === 'start-vote') { startProposalVote(id); return; }
    if (action === 'add-objection') { addObjection(id); return; }
    if (action === 'endorse-objection') { endorseObjection(id, el.getAttribute('data-oid')); return; }
    if (action === 'respond-objection') { respondObjection(id, el.getAttribute('data-oid')); return; }
    if (action === 'add-forecast') { addForecast(id); return; }
    if (action === 'submit-proposal') { submitProposal(); return; }
    if (action === 'ledger-preset') {
      state.ledger.gross = Number(el.getAttribute('data-amount')) || 50000;
      save();
      render();
      return;
    }
    if (action === 'set-gross') {
      var raw = val('f-gross');
      var num = Number(raw);
      if (!raw || isNaN(num) || num <= 0) { kit.toast('请输入大于 0 的毛收入'); return; }
      state.ledger.gross = Math.round(num);
      save();
      kit.toast('已按新的毛收入重算（预演）');
      render();
      return;
    }
    if (action === 'ledger-scenario') {
      state.ledger.scenario = el.getAttribute('data-scenario') === 'super' ? 'super' : 'normal';
      save();
      render();
      return;
    }
    if (action === 'edit-nick') {
      var name = window.prompt ? window.prompt('修改昵称（不要求真实姓名）', state.nickname) : null;
      if (name && name.trim()) {
        var old = state.nickname;
        var next = name.trim().slice(0, 16);
        state.nickname = next;
        state.life.experiences.forEach(function (e) { if (e.author === old) e.author = next; });
        state.chat.moments.forEach(function (m) {
          if (m.author === old) m.author = next;
          m.likes = m.likes.map(function (l) { return l === old ? next : l; });
        });
        save();
        render();
        if (isOnline() && cloud.client) {
          cloud.client.rename(next).then(function (r) { cloud.user = r.user; cloudSave(); }, function (e) { kit.toast('昵称已在本机修改，但未同步到服务器：' + cloudErrText(e)); });
        }
      }
      return;
    }
    if (action === 'reset') {
      if (window.confirm && !window.confirm(isOnline()
        ? '重置后本机缓存（体验、消息缓存、提案表决、贡献记录）将恢复为演示数据；在线账号与服务端消息不受影响。确定吗？'
        : '重置后本机所有体验、消息、提案表决、贡献记录将恢复为演示数据，确定吗？')) return;
      state = buildInitial();
      save();
      setActor('me');
      ui.page = 'home'; ui.id = null; ui.chatTab = 'chats'; ui.lifeFilter = '全部'; ui.lifeSort = 'latest'; ui.councilFilter = 'all'; ui.replyTo = null; ui.panel = null;
      kit.toast('已重置本机数据');
      render();
      if (isOnline()) cloudPullAll();
    }
  }

  /* ---------- 生活交互 ---------- */

  function toggleUseful(id) {
    var e = expById(id);
    if (!e) return;
    var idx = state.life.useful.indexOf(id);
    if (idx >= 0) {
      state.life.useful.splice(idx, 1);
      kit.toast('已取消标记');
    } else {
      state.life.useful.push(id);
      addContrib('验证一条真实体验有用', 1, 'life');
      kit.toast('已标记有用（贡献 +1 预演）');
    }
    save();
    render();
  }

  function submitExp() {
    var shopId = val('f-shop') || (LIFE_SEED.shops[0] && LIFE_SEED.shops[0].id);
    var text = val('f-exp-text');
    if (text.length < 10) { kit.toast('请至少写 10 个字，说清具体细节'); return; }
    state.life.experiences.unshift({
      id: 'u-e' + Date.now(), shopId: shopId, author: state.nickname, text: text.slice(0, 240),
      tags: ['真实到店'], verified: true, baseUseful: 0, ts: Date.now()
    });
    addContrib('发布真实体验：' + (shopById(shopId) || {}).name, 5, 'life');
    save();
    ui.page = 'life';
    kit.toast('体验已发布（贡献 +5 预演）');
    render();
  }

  /* ---------- 沟通交互 ---------- */

  function sendMessage(chatId) {
    var c = findChat(chatId);
    if (!c) return;
    var text = val('msg-input');
    if (!text) { kit.toast('写点什么再发送'); return; }
    var target = ui.replyTo ? findMsgIn(c, ui.replyTo) : null;
    if (c.cloud) {
      if (!isOnline() || !cloud.client) { kit.toast('当前离线：这条消息未发出，请先连接在线服务'); return; }
      var payload = { chatId: c.id, clientMsgId: newClientMsgId(), type: 'text', text: text.slice(0, 200) };
      if (target && !target.recalled) payload.replyTo = target.clientMsgId || target.id;
      ui.replyTo = null;
      cloud.client.send(payload).then(function (r) {
        cloudMergeMessage(c, r.message);
        addContrib('在「' + chatTitle(c) + '」发言', 1, 'chat');
        save();
        kit.toast('已发送（在线）');
        render();
      }, function (e) { kit.toast('发送失败：' + cloudErrText(e) + '（消息未发出，请重试）'); });
      return;
    }
    var a = currentActor();
    var now = Date.now();
    var m = { id: c.id + '-u' + now, from: a, text: text.slice(0, 200), type: 'text', at: now, readBy: [a] };
    if (target && !target.recalled) { m.reply = { id: target.id, from: target.from, text: snippet(target) }; ui.replyTo = null; }
    c.messages.push(m);
    c.updatedAt = now;
    addContrib('在「' + chatTitle(c) + '」发言', 1, 'chat');
    save();
    kit.toast('已发送（仅本机演示，贡献 +1 预演）');
    render();
  }

  function recallMessage(msgId) {
    var found = findMsgById(msgId);
    if (!found) return;
    var m = found.msg;
    if (m.from !== currentActor()) { kit.toast('只能撤回自己发的消息'); return; }
    if (Date.now() - m.at > RECALL_MS) { kit.toast('超过 2 分钟，不能撤回'); return; }
    if (found.chat.cloud) {
      if (!isOnline() || !cloud.client) { kit.toast('当前离线，撤回未生效'); return; }
      cloud.client.recall(found.chat.id, m.clientMsgId).then(function (r) {
        cloudMergeMessage(found.chat, r.message);
        save();
        kit.toast('已撤回');
        render();
      }, function (e) { kit.toast('撤回失败：' + cloudErrText(e)); });
      return;
    }
    m.recalled = true;
    m.text = '';
    delete m.image;
    delete m.reply;
    found.chat.updatedAt = Date.now();
    save();
    kit.toast('已撤回');
    render();
  }

  function insertMention(id) {
    var input = document.getElementById('msg-input');
    if (!input) return;
    var name = nameOf(id);
    input.value = String(input.value || '') + '@' + name + ' ';
    kit.toast('已插入 @' + name);
  }

  function pushLocalImage(c, a, extra) {
    var now = Date.now();
    var msg = { id: c.id + '-img' + now + '-' + Math.random().toString(36).slice(2, 5), from: a, text: '', type: 'image', at: now, readBy: [a] };
    if (extra.mediaId) msg.mediaId = extra.mediaId;
    if (extra.image) msg.image = extra.image;
    c.messages.push(msg);
    c.updatedAt = now;
    addContrib('在「' + chatTitle(c) + '」发送图片', 1, 'chat');
    save();
    kit.toast('图片已发送（仅本机演示，贡献 +1 预演）');
    render();
  }

  function handleImageFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) { kit.toast('只能发送图片文件'); return; }
    if (file.size > IMG_MAX) { kit.toast('图片请小于 1.5MB'); return; }
    if (typeof FileReader === 'undefined') { kit.toast('当前环境不支持读取图片'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var c = findChat(ui.id);
      if (!c) return;
      var dataUrl = String(reader.result || '');
      if (c.cloud) {
        if (!isOnline() || !cloud.client) { kit.toast('当前离线：图片未发出，请先连接在线服务'); return; }
        cloud.client.send({ chatId: c.id, clientMsgId: newClientMsgId(), type: 'image', image: dataUrl }).then(function (r) {
          cloudMergeMessage(c, r.message);
          addContrib('在「' + chatTitle(c) + '」发送图片', 1, 'chat');
          save();
          kit.toast('图片已发送（在线）');
          render();
        }, function (e) { kit.toast('发送失败：' + cloudErrText(e)); });
        return;
      }
      var a = currentActor();
      if (media && media.available && media.available() && media.put) {
        /* 图片放 IndexedDB，localStorage 只留 mediaId，避免配额被图片撑爆 */
        var mid = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        media.put(mid, dataUrl).then(function (ok) {
          pushLocalImage(c, a, ok ? { mediaId: mid } : { image: dataUrl });
        }, function () { pushLocalImage(c, a, { image: dataUrl }); });
      } else {
        pushLocalImage(c, a, { image: dataUrl });
      }
    };
    reader.readAsDataURL(file);
  }

  function switchActor(id) {
    if (isOnline()) { kit.toast('在线模式使用真实账号，不支持切换演示身份；请先在「在线服务」退出在线账号'); return; }
    if (id !== 'me' && !findContact(id)) return;
    if (id === currentActor()) { kit.toast('已经是当前身份'); return; }
    setActor(id);
    ui.id = null;
    ui.replyTo = null;
    ui.panel = null;
    if (ui.page === 'chatroom') ui.page = 'chat';
    kit.toast('已切换身份：' + nameOf(id) + '（可再开一个标签页用另一身份实时对话）');
    render();
  }

  function submitChain(chatId) {
    var c = findChat(chatId);
    if (!c || c.type !== 'group') return;
    var title = val('chain-title');
    var note = val('chain-first');
    if (title.length < 2) { kit.toast('接龙主题至少写 2 个字'); return; }
    if (c.cloud) {
      if (!isOnline() || !cloud.client) { kit.toast('当前离线，无法发起接龙'); return; }
      cloud.client.send({ chatId: c.id, clientMsgId: newClientMsgId(), type: 'chain', title: title.slice(0, 40), note: note.slice(0, 40) }).then(function (r) {
        cloudMergeMessage(c, r.message);
        ui.panel = null;
        addContrib('发起群接龙：' + title.slice(0, 12), 1, 'chat');
        save();
        kit.toast('接龙已发起（在线）');
        render();
      }, function (e) { kit.toast('发起失败：' + cloudErrText(e)); });
      return;
    }
    var a = currentActor();
    var now = Date.now();
    c.messages.push({
      id: c.id + '-ch' + now, from: a, text: '', type: 'chain', title: title.slice(0, 40), at: now, readBy: [a],
      items: [{ actor: a, name: nameOf(a), note: note.slice(0, 40) }]
    });
    c.updatedAt = now;
    ui.panel = null;
    addContrib('发起群接龙：' + title.slice(0, 12), 1, 'chat');
    save();
    kit.toast('接龙已发起（贡献 +1 预演）');
    render();
  }

  function joinChain(msgId) {
    var found = findMsgById(msgId);
    if (!found || found.msg.type !== 'chain') return;
    var m = found.msg;
    if (found.chat.cloud) {
      if (!isOnline() || !cloud.client) { kit.toast('当前离线，无法接龙'); return; }
      cloud.client.update({ chatId: found.chat.id, clientMsgId: m.clientMsgId, action: 'chain-join' }).then(function (r) {
        cloudMergeMessage(found.chat, r.message);
        addContrib('参与群接龙：' + String(m.title).slice(0, 12), 1, 'chat');
        save();
        kit.toast('已接龙（在线）');
        render();
      }, function (e) { kit.toast(cloudErrText(e)); });
      return;
    }
    var a = currentActor();
    for (var i = 0; i < m.items.length; i++) if (m.items[i].actor === a) { kit.toast('你已经接龙过了'); return; }
    m.items.push({ actor: a, name: nameOf(a), note: '' });
    found.chat.updatedAt = Date.now();
    addContrib('参与群接龙：' + String(m.title).slice(0, 12), 1, 'chat');
    save();
    kit.toast('已接龙（贡献 +1 预演）');
    render();
  }

  function submitPoll(chatId) {
    var c = findChat(chatId);
    if (!c || c.type !== 'group') return;
    var q = val('poll-question');
    var rawEl = document.getElementById('poll-options');
    var raw = rawEl ? String(rawEl.value || '') : '';
    if (q.length < 2) { kit.toast('投票问题至少写 2 个字'); return; }
    var parts = raw.split(/[\/／|｜\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (parts.length < 2 || parts.length > 6) { kit.toast('请写 2-6 个选项，用 / 分隔'); return; }
    if (c.cloud) {
      if (!isOnline() || !cloud.client) { kit.toast('当前离线，无法发起投票'); return; }
      cloud.client.send({ chatId: c.id, clientMsgId: newClientMsgId(), type: 'poll', question: q.slice(0, 60), options: parts.map(function (t) { return t.slice(0, 20); }) }).then(function (r) {
        cloudMergeMessage(c, r.message);
        ui.panel = null;
        addContrib('发起群投票：' + q.slice(0, 12), 1, 'chat');
        save();
        kit.toast('投票已发起（在线）');
        render();
      }, function (e) { kit.toast('发起失败：' + cloudErrText(e)); });
      return;
    }
    var a = currentActor();
    var now = Date.now();
    var options = parts.map(function (t, i) { return { id: 'o' + (i + 1), text: t.slice(0, 20), votes: [] }; });
    c.messages.push({ id: c.id + '-pl' + now, from: a, text: '', type: 'poll', question: q.slice(0, 60), options: options, at: now, readBy: [a] });
    c.updatedAt = now;
    ui.panel = null;
    addContrib('发起群投票：' + q.slice(0, 12), 1, 'chat');
    save();
    kit.toast('投票已发起（贡献 +1 预演）');
    render();
  }

  function votePoll(msgId, optId) {
    var found = findMsgById(msgId);
    if (!found || found.msg.type !== 'poll') return;
    var m = found.msg;
    if (found.chat.cloud) {
      if (!isOnline() || !cloud.client) { kit.toast('当前离线，无法投票'); return; }
      cloud.client.update({ chatId: found.chat.id, clientMsgId: m.clientMsgId, action: 'poll-vote', optId: optId }).then(function (r) {
        cloudMergeMessage(found.chat, r.message);
        addContrib('参与群投票：' + String(m.question).slice(0, 12), 1, 'chat');
        save();
        kit.toast('已投票（在线，可改票）');
        render();
      }, function (e) { kit.toast(cloudErrText(e)); });
      return;
    }
    var a = currentActor();
    var opt = null;
    var hadVoted = false;
    m.options.forEach(function (o) {
      if (o.id === optId) opt = o;
      var idx = o.votes.indexOf(a);
      if (idx >= 0) { hadVoted = true; if (o.id !== optId) o.votes.splice(idx, 1); }
    });
    if (!opt) return;
    if (opt.votes.indexOf(a) >= 0) { kit.toast('你已经投给这个选项了'); return; }
    opt.votes.push(a);
    found.chat.updatedAt = Date.now();
    if (!hadVoted) addContrib('参与群投票：' + String(m.question).slice(0, 12), 1, 'chat');
    save();
    kit.toast('已投票：' + opt.text + '（可改票）');
    render();
  }

  function submitNotice(chatId) {
    var c = findChat(chatId);
    if (!c || c.type !== 'group') return;
    var text = val('notice-input');
    if (text.length < 4) { kit.toast('群公告至少写 4 个字'); return; }
    if (c.cloud) {
      if (!isOnline() || !cloud.client) { kit.toast('当前离线，无法修改群公告'); return; }
      cloud.client.setNotice(c.id, text.slice(0, 200)).then(function (r) {
        c.notice = (r.chat && r.chat.notice) || text.slice(0, 200);
        ui.panel = null;
        addContrib('更新群公告', 1, 'chat');
        save();
        kit.toast('群公告已更新（在线）');
        render();
      }, function (e) { kit.toast('更新失败：' + cloudErrText(e)); });
      return;
    }
    c.notice = text.slice(0, 200);
    ui.panel = null;
    addContrib('更新群公告', 1, 'chat');
    save();
    kit.toast('群公告已更新（贡献 +1 预演）');
    render();
  }

  function startDirectChat(contactId) {
    if (!findContact(contactId)) return;
    if (isOnline()) {
      if (!cloud.client) return;
      cloud.client.createChat({ type: 'direct', peerId: contactId }).then(function (r) {
        var chat = cloudMergeChat(r.chat);
        cloudRebuildNames();
        markRead(chat);
        save();
        ui.page = 'chatroom';
        ui.id = chat.id;
        ui.replyTo = null;
        ui.panel = null;
        render();
      }, function (e) { kit.toast('打开会话失败：' + cloudErrText(e)); });
      return;
    }
    var found = null;
    var list = state.chat.chats;
    for (var i = 0; i < list.length; i++) {
      if (!list[i].cloud && list[i].type === 'direct' && list[i].peer === contactId) { found = list[i]; break; }
    }
    if (!found) {
      found = { id: 'u-' + contactId + '-' + Date.now(), type: 'direct', peer: contactId, name: null, members: [], notice: '', updatedAt: Date.now(), messages: [] };
      state.chat.chats.push(found);
      save();
    }
    markRead(found);
    save();
    ui.page = 'chatroom';
    ui.id = found.id;
    ui.replyTo = null;
    ui.panel = null;
    render();
  }

  function acceptPending(id) {
    var idx = -1;
    for (var i = 0; i < state.chat.pending.length; i++) if (state.chat.pending[i].id === id) { idx = i; break; }
    if (idx < 0) return;
    var p = state.chat.pending.splice(idx, 1)[0];
    if (!findContact(p.id)) {
      var s = null;
      for (var j = 0; j < state.chat.suggested.length; j++) if (state.chat.suggested[j].id === p.id) { s = state.chat.suggested[j]; break; }
      state.chat.contacts.push({ id: p.id, name: p.name, note: s ? s.note : '新朋友', tag: s ? s.tag : '朋友' });
    }
    addContrib('通过好友申请：' + p.name, 1, 'chat');
    save();
    kit.toast('已添加 ' + p.name + ' 为好友（贡献 +1 预演）');
    render();
  }

  function addFriend(id) {
    if (isOnline()) { cloudAddFriendById(id); return; }
    if (findContact(id)) { kit.toast('已经是好友了'); return; }
    var s = null;
    for (var i = 0; i < state.chat.suggested.length; i++) if (state.chat.suggested[i].id === id) { s = state.chat.suggested[i]; break; }
    if (!s) return;
    state.chat.contacts.push({ id: s.id, name: s.name, note: s.note, tag: s.tag });
    addContrib('添加好友：' + s.name, 1, 'chat');
    save();
    kit.toast('已添加 ' + s.name + '（贡献 +1 预演）');
    render();
  }

  function toggleLike(momentId) {
    var m = findMoment(momentId);
    if (!m) return;
    var idx = m.likes.indexOf(state.nickname);
    if (idx >= 0) { m.likes.splice(idx, 1); kit.toast('已取消点赞'); }
    else { m.likes.push(state.nickname); kit.toast('已点赞'); }
    save();
    render();
  }

  function commentMoment(momentId) {
    var m = findMoment(momentId);
    if (!m) return;
    var text = val('cmt-' + momentId);
    if (text.length < 2) { kit.toast('评论至少写 2 个字'); return; }
    m.comments.push({ id: m.id + '-c' + Date.now(), author: state.nickname, text: text.slice(0, 120), at: Date.now() });
    addContrib('评论了一条动态', 1, 'chat');
    save();
    kit.toast('已评论（贡献 +1 预演）');
    render();
  }

  function postMoment() {
    var text = val('moment-input');
    if (text.length < 4) { kit.toast('动态至少写 4 个字'); return; }
    state.chat.moments.unshift({ id: 'u-m' + Date.now(), author: state.nickname, text: text.slice(0, 300), at: Date.now(), likes: [], comments: [] });
    addContrib('发布了一条动态', 1, 'chat');
    save();
    kit.toast('已发布（贡献 +1 预演）');
    render();
  }

  /* ---------- 议事交互 ---------- */

  function castVote(id, vote) {
    var p = findProposal(id);
    if (!p || p.phase !== 'vote') return;
    if (voteBlocked(p)) { kit.toast('存在未回应的门槛异议，须先回应后才能继续表决'); return; }
    if (isOnline() && cloud.client) {
      cloud.client.voteProposal(id, vote).then(function (r) {
        var np = mapCloudProposal(r.proposal);
        for (var i = 0; i < state.council.proposals.length; i++) if (state.council.proposals[i].id === id) state.council.proposals[i] = np;
        state.council.myVotes.me = state.council.myVotes.me || {};
        state.council.myVotes.me[id] = vote;
        save();
        kit.toast(r.duplicate ? '你已经投过这一票' : ('已记录：' + ({ 'for': '赞成', against: '反对', abstain: '弃权' }[vote]) + '（一人一票，可改票；服务端按账号唯一计票）'));
        render();
      }).catch(function (e) { kit.toast(cloudErrText(e)); });
      return;
    }
    var actorId = currentActor();
    var votes = actorVotes(actorId);
    var prev = votes[id];
    if (prev === vote) { kit.toast('你已经投过这一票'); return; }
    if (prev) p.votes[prev] -= 1;
    p.votes[vote] += 1;
    votes[id] = vote;
    addContrib('参与表决：' + p.title.slice(0, 14) + (p.title.length > 14 ? '…' : ''), 1, 'council');
    save();
    kit.toast('已记录：' + ({ 'for': '赞成', against: '反对', abstain: '弃权' }[vote]) + '（' + nameOf(actorId) + ' 一人一票，可改票）');
    render();
  }

  function commentProposal(id) {
    var p = findProposal(id);
    if (!p) return;
    var text = val('comment-input');
    if (text.length < 2) { kit.toast('请至少写 2 个字'); return; }
    if (isOnline() && cloud.client) {
      cloud.client.commentProposal(id, text.slice(0, 240)).then(function () {
        kit.toast('已发表（服务端记录）');
        cloudLoadProposal(id);
      }).catch(function (e) { kit.toast(cloudErrText(e)); });
      return;
    }
    if (!state.council.comments[id]) state.council.comments[id] = [];
    state.council.comments[id].push({ author: state.nickname, text: text.slice(0, 240), at: Date.now() });
    addContrib('在提案下发表讨论', 1, 'council');
    save();
    kit.toast('已发表，贡献 +1（预演）');
    render();
  }

  function closeProposal(id) {
    var p = findProposal(id);
    if (!p || p.phase !== 'vote') return;
    if (voteBlocked(p)) { kit.toast('存在未回应的门槛异议，须先回应后才能计票'); return; }
    if (isOnline() && cloud.client) {
      cloud.client.advanceProposal(id, 'close').then(function (r) {
        var np = mapCloudProposal(r.proposal);
        for (var i = 0; i < state.council.proposals.length; i++) if (state.council.proposals[i].id === id) state.council.proposals[i] = np;
        save();
        kit.toast('已截止计票（服务端记录）');
        cloudPullCouncil();
        render();
      }).catch(function (e) { kit.toast(cloudErrText(e)); });
      return;
    }
    p.phase = 'closed';
    if (p.category === 'params') p.outcome = 'opinion';
    else {
      var t = tally(p);
      if (!t.votersOk) p.outcome = 'opinion';
      else p.outcome = t.met ? 'passed' : 'not_passed';
      if (p.outcome === 'passed') startPilot(p);
    }
    save();
    kit.toast('已模拟截止并计票');
    render();
  }

  function startProposalVote(id) {
    var p = findProposal(id);
    if (!p || p.phase !== 'discuss') return;
    if (voteBlocked(p)) { kit.toast('存在未回应的门槛异议，须先逐条回应后才能进入表决'); return; }
    if (needsMetric(p) && !p.metric) { kit.toast('缺少可证伪指标与复算方式，只能继续讨论'); return; }
    if (needsScope(p) && !p.scope) { kit.toast('缺少受影响范围与替代选项，须补充后再进入表决'); return; }
    if (isOnline() && cloud.client) {
      cloud.client.advanceProposal(id, 'start-vote').then(function (r) {
        var np = mapCloudProposal(r.proposal);
        for (var i = 0; i < state.council.proposals.length; i++) if (state.council.proposals[i].id === id) state.council.proposals[i] = np;
        save();
        kit.toast('已进入表决阶段（服务端记录）');
        render();
      }).catch(function (e) { kit.toast(cloudErrText(e)); });
      return;
    }
    p.phase = 'vote';
    p.deadline = Date.now() + 7 * DAY;
    save();
    kit.toast('已进入表决阶段（演示）');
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
    addContrib('提出实质性异议：' + p.title.slice(0, 12), 1, 'council');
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
    if (hasResponse(p, oid)) { kit.toast('这条异议已回应，无需再附议'); return; }
    o.endorses.push(state.nickname);
    addContrib('附议实质性异议', 1, 'council');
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
    addContrib('回应门槛异议', 1, 'council');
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
    addContrib('登记事前判断', 1, 'council');
    save();
    kit.toast('判断已登记：只用于事后校准，不加票（贡献 +1 预演）');
    render();
  }

  function submitProposal() {
    var title = val('f-title'), cat = val('f-cat') || 'product';
    var problem = val('f-problem'), solution = val('f-solution');
    var risk = val('f-risk'), review = val('f-review');
    if (!title || !problem || !solution || !risk || !review) { kit.toast('请把五栏都填写完整'); return; }
    var metric = val('f-metric'), scope = val('f-scope'), rollback = val('f-rollback'), trialRaw = val('f-trial');
    var kind = KIND_BY_CAT[cat] || 'value';
    if ((kind === 'fact' || kind === 'mixed') && !metric) {
      kit.toast('求真轨 / 先求真再求同的提案须先填可证伪指标与复算方式，缺失只能讨论、不得发布');
      return;
    }
    if (kind === 'value' && !scope) { kit.toast('求同轨提案须填写受影响范围与替代选项'); return; }
    var trialDays = defaultTrialDays(cat);
    if (trialRaw) {
      trialDays = parseInt(trialRaw, 10);
      if (isNaN(trialDays) || trialDays < 1 || trialDays > 365) { kit.toast('试点天数请填 1–365 之间的整数'); return; }
    }
    if (isOnline() && cloud.client) {
      cloud.client.createProposal({
        title: title.slice(0, 60), category: cat, problem: problem.slice(0, 400), solution: solution.slice(0, 400),
        risk: risk.slice(0, 300), review: review.slice(0, 300), metric: metric.slice(0, 300), scope: scope.slice(0, 300),
        rollback: rollback.slice(0, 200), trialDays: trialDays
      }).then(function (r) {
        var np = mapCloudProposal(r.proposal);
        state.council.proposals.unshift(np);
        state.council.comments[np.id] = [];
        state.council.opened = state.council.opened || {};
        state.council.opened[np.id] = true;
        addContrib('发起提案：' + np.title.slice(0, 14) + (np.title.length > 14 ? '…' : ''), 3, 'council');
        save();
        ui.page = 'proposal'; ui.id = np.id;
        kit.toast('提案已发起并写入服务端，进入讨论阶段');
        render();
      }).catch(function (e) { kit.toast(cloudErrText(e)); });
      return;
    }
    var now = Date.now();
    var p = {
      id: 'u' + now, title: title.slice(0, 60), category: cat, author: state.nickname,
      phase: 'discuss', outcome: null, votes: { 'for': 0, against: 0, abstain: 0 },
      problem: problem.slice(0, 400), solution: solution.slice(0, 400), risk: risk.slice(0, 300), review: review.slice(0, 300),
      kind: kind, metric: metric.slice(0, 300), scope: scope.slice(0, 300), rollback: rollback.slice(0, 200),
      trialDays: trialDays, trialEndsAt: null, sunset: false,
      minorityOpinions: [], responses: [], forecasts: [],
      createdAt: now, deadline: now + (cat === 'rule' ? 14 : 7) * DAY
    };
    state.council.proposals.unshift(p);
    state.council.comments[p.id] = [];
    addContrib('发起提案：' + p.title.slice(0, 14) + (p.title.length > 14 ? '…' : ''), 3, 'council');
    save();
    ui.page = 'proposal';
    ui.id = p.id;
    kit.toast('提案已发起，进入讨论阶段（贡献 +3 预演）');
    render();
  }

  /* ---------- 原生外壳返回键桥接（浏览器内无副作用） ---------- */

  function nativeBack() {
    var parentPage = {
      life: 'home', publish: 'life', chat: 'home', chatroom: 'chat', friend: 'chat',
      council: 'home', proposal: 'council', 'proposal-new': 'council', ledger: 'home', me: 'home', rules: 'me'
    };
    var target = parentPage[ui.page];
    if (!target) return false;
    ui.page = target;
    ui.id = null;
    ui.replyTo = null;
    ui.panel = null;
    render();
    if (window.scrollTo && target !== 'home' && target !== 'chat') window.scrollTo(0, 0);
    return true;
  }
  if (typeof window !== 'undefined') window.__cgBack = nativeBack;

  /* ---------- 启动 ---------- */

  function init() {
    state = load();
    initSync();
    var root = document.getElementById('app');
    root.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!el) return;
      handleAction(el.getAttribute('data-action'), el);
    });
    root.addEventListener('change', function (e) {
      var t = e && e.target;
      if (t && t.id === 'img-file') {
        var file = t.files && t.files[0];
        if (file) handleImageFile(file);
      }
      if (t && t.id === 'backup-file') {
        var bfile = t.files && t.files[0];
        if (bfile) handleBackupFile(bfile);
      }
    });
    render();
    initServiceWorker();
    initCloud();
  }

  if (typeof document !== 'undefined') init();
})();
